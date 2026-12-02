"""Configuration and NVIDIA CUDA/cuDNN DLL path registration for Wbtoon AI worker."""

from __future__ import annotations

import os
import site
import sys
from pathlib import Path

from pydantic import BaseModel, Field

_REGISTERED_DLL_HANDLES: list[object] = []
_REGISTERED_DLL_DIRS: list[Path] = []


def _parse_bool(value: str | None, default: bool) -> bool:
    """Parse boolean environment strings safely."""
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _candidate_site_roots() -> list[Path]:
    """Collect candidate site-packages directories for the active Python environment."""
    roots: list[Path] = []
    for entry in site.getsitepackages():
        roots.append(Path(entry))
    user_site = site.getusersitepackages()
    if user_site:
        roots.append(Path(user_site))
    roots.append(Path(sys.prefix) / "Lib" / "site-packages")

    seen: set[Path] = set()
    unique: list[Path] = []
    for root in roots:
        resolved = root.resolve() if root.exists() else root
        if resolved not in seen:
            seen.add(resolved)
            unique.append(resolved)
    return unique


def register_nvidia_dll_directories() -> list[Path]:
    """Register NVIDIA CUDA 12 / cuDNN wheel DLL directories on Windows.

    Calls ``os.add_dll_directory`` (when available) and prepends discovered
    ``nvidia/*/bin`` directories to ``PATH`` so ``onnxruntime-gpu`` can locate
    ``CUDAExecutionProvider`` dependencies without system-wide CUDA installs.
    """
    discovered: list[Path] = []
    for root in _candidate_site_roots():
        nvidia_dir = root / "nvidia"
        if not nvidia_dir.is_dir():
            continue
        for bin_dir in sorted(nvidia_dir.glob("*/bin")):
            if bin_dir.is_dir() and bin_dir not in _REGISTERED_DLL_DIRS:
                discovered.append(bin_dir)

    if not discovered:
        return list(_REGISTERED_DLL_DIRS)

    current_path = os.environ.get("PATH", "")
    path_parts = [p for p in current_path.split(os.pathsep) if p]
    new_parts: list[str] = []

    for dll_dir in discovered:
        dll_str = str(dll_dir)
        if hasattr(os, "add_dll_directory"):
            try:
                handle = os.add_dll_directory(dll_str)
                _REGISTERED_DLL_HANDLES.append(handle)
            except OSError:
                pass
        if dll_str not in path_parts and dll_str not in new_parts:
            new_parts.append(dll_str)
        _REGISTERED_DLL_DIRS.append(dll_dir)

    if new_parts:
        os.environ["PATH"] = os.pathsep.join([*new_parts, *path_parts])

    return list(_REGISTERED_DLL_DIRS)


class WorkerConfig(BaseModel):
    """Runtime configuration for the Wbtoon AI Worker."""

    low_vram_mode: bool = Field(
        default=True,
        description="Sequentially load and unload GPU stages for 4 GB VRAM GPUs.",
    )
    max_segment_height: int = Field(
        default=3200,
        ge=256,
        description="Target maximum height (px) for smart-stitched vertical segments.",
    )
    models_cache_dir: Path = Field(
        default_factory=lambda: Path.home() / ".cache" / "wbtoon" / "models",
        description="Local directory for downloaded ONNX/OCR/inpainting weights.",
    )
    port: int = Field(default=5305, ge=1, le=65535, description="HTTP worker port.")
    host: str = Field(default="127.0.0.1", description="HTTP bind address.")
    use_cuda: bool = Field(
        default=True,
        description="Prefer CUDAExecutionProvider when available, falling back to CPU.",
    )
    gutter_std_threshold: float = Field(
        default=4.0,
        ge=0.0,
        description="Row standard deviation threshold defining a uniform horizontal gutter.",
    )
    gutter_search_radius: int = Field(
        default=400,
        ge=32,
        description="Search radius (px) around target height for safe gutter cuts.",
    )

    @classmethod
    def from_env(cls) -> WorkerConfig:
        """Load worker configuration from environment variables with safe defaults."""
        cache_raw = os.environ.get("MODELS_CACHE_DIR") or os.environ.get("WBTOON_MODELS_DIR")
        cache_dir = (
            Path(cache_raw)
            if cache_raw
            else Path.home() / ".cache" / "wbtoon" / "models"
        )
        max_h_raw = os.environ.get("MAX_SEGMENT_HEIGHT")
        port_raw = os.environ.get("WBTOON_AI_PORT") or os.environ.get("PORT")
        low_vram_raw = os.environ.get("WBTOON_LOW_VRAM_MODE")
        if low_vram_raw is None:
            low_vram_raw = os.environ.get("LOW_VRAM_MODE")
        return cls(
            low_vram_mode=_parse_bool(low_vram_raw, True),
            max_segment_height=int(max_h_raw) if max_h_raw else 3200,
            models_cache_dir=cache_dir,
            port=int(port_raw) if port_raw else 5305,
            host=os.environ.get("WBTOON_AI_HOST", "127.0.0.1"),
            use_cuda=_parse_bool(os.environ.get("WBTOON_USE_CUDA"), True),
        )
