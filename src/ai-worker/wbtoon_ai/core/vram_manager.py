"""VRAM budget management and GPU lock serialization for 4 GB VRAM GPUs."""

from __future__ import annotations

import gc
import subprocess
import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Any, TypeVar

T = TypeVar("T")


def get_vram_used_mb(timeout_sec: float = 2.0) -> float:
    """Query current GPU VRAM usage in MiB via ``nvidia-smi``.

    Returns ``0.0`` safely when no NVIDIA GPU or ``nvidia-smi`` is available.
    """
    try:
        proc = subprocess.run(
            [
                "nvidia-smi",
                "--query-gpu=memory.used",
                "--format=csv,noheader,nounits",
            ],
            capture_output=True,
            text=True,
            timeout=timeout_sec,
            check=False,
        )
        if proc.returncode != 0:
            return 0.0
        first_line = proc.stdout.strip().splitlines()[0]
        return float(first_line.strip())
    except (OSError, IndexError, ValueError, subprocess.SubprocessError):
        return 0.0


class VramBudgetManager:
    """Serializes GPU stage execution and sequentially unloads models in low-VRAM mode."""

    def __init__(self, low_vram_mode: bool = True) -> None:
        """Initialize the VRAM budget manager.

        Args:
            low_vram_mode: When ``True``, switching to a new stage automatically
                unloads the previous stage and triggers ``gc.collect()``.
        """
        self.low_vram_mode: bool = low_vram_mode
        self.gpu_lock: threading.Lock = threading.Lock()
        self.active_stage: str | None = None
        self._loaded_models: dict[str, Any] = {}
        self._cleanup_hooks: dict[str, Callable[[Any], None]] = {}
        self._unload_history: list[str] = []

    @property
    def loaded_stages(self) -> list[str]:
        """Return currently cached stage names."""
        return list(self._loaded_models.keys())

    @property
    def unload_history(self) -> list[str]:
        """Return chronological list of stage names unloaded via ``release_stage``."""
        return list(self._unload_history)

    def release_stage(self, stage_name: str | None = None) -> bool:
        """Release a loaded stage session and trigger garbage collection.

        Args:
            stage_name: Stage to unload. Defaults to ``self.active_stage``.

        Returns:
            ``True`` if a stage was unloaded, ``False`` otherwise.
        """
        target = stage_name or self.active_stage
        if not target:
            return False

        model = self._loaded_models.pop(target, None)
        cleanup = self._cleanup_hooks.pop(target, None)
        if self.active_stage == target:
            self.active_stage = None

        if model is None and cleanup is None:
            return False

        try:
            if cleanup is not None and model is not None:
                cleanup(model)
            elif model is not None:
                for method_name in ("close", "release", "unload"):
                    fn = getattr(model, method_name, None)
                    if callable(fn):
                        fn()
                        break
        finally:
            del model
            self._unload_history.append(target)
            gc.collect()
        return True

    def release_all(self) -> int:
        """Unload all cached stage models and trigger garbage collection."""
        count = 0
        for name in list(self._loaded_models.keys()):
            if self.release_stage(name):
                count += 1
        self.active_stage = None
        return count

    def activate_stage(
        self,
        stage_name: str,
        loader: Callable[[], T],
        cleanup: Callable[[T], None] | None = None,
    ) -> T:
        """Ensure ``stage_name`` is active and loaded, enforcing ``low_vram_mode``.

        Callers operating across threads should hold ``self.gpu_lock`` (or prefer
        ``stage_session``).
        """
        if self.low_vram_mode:
            for existing in list(self._loaded_models.keys()):
                if existing != stage_name:
                    self.release_stage(existing)

        if stage_name not in self._loaded_models:
            self._loaded_models[stage_name] = loader()
        if cleanup is not None:
            self._cleanup_hooks[stage_name] = cleanup  # type: ignore[assignment]
        self.active_stage = stage_name
        return self._loaded_models[stage_name]  # type: ignore[return-value]

    @contextmanager
    def stage_session(
        self,
        stage_name: str,
        loader: Callable[[], T],
        cleanup: Callable[[T], None] | None = None,
    ) -> Iterator[T]:
        """Acquire ``gpu_lock``, activate ``stage_name``, and yield its model."""
        with self.gpu_lock:
            model = self.activate_stage(stage_name, loader=loader, cleanup=cleanup)
            yield model
