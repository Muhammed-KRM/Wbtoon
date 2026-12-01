"""Structured function-level telemetry collector and @trace_step decorator."""

from __future__ import annotations

import functools
import inspect
import sys
import threading
import time
import uuid
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Any, ParamSpec, TypeVar

from wbtoon_ai.core.vram_manager import get_vram_used_mb
from wbtoon_ai.schemas import FunctionStepTelemetry

P = ParamSpec("P")
R = TypeVar("R")

_SENSITIVE_KEYWORDS = ("api_key", "apikey", "token", "secret", "password", "auth")
_LOCAL_STATE = threading.local()


def _is_sensitive_key(key: str) -> bool:
    lowered = key.lower()
    return any(marker in lowered for marker in _SENSITIVE_KEYWORDS)


def _summarize_value(value: Any, key: str | None = None, max_len: int = 120) -> Any:
    """Create a lightweight, secret-safe summary of a variable for telemetry."""
    if key and _is_sensitive_key(key):
        return "***MASKED***"
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, str):
        return value if len(value) <= max_len else f"{value[:max_len]}...({len(value)} chars)"
    if isinstance(value, (bytes, bytearray)):
        return f"<{type(value).__name__} len={len(value)}>"
    if hasattr(value, "shape") and hasattr(value, "dtype"):
        return f"<{type(value).__name__} shape={tuple(value.shape)} dtype={value.dtype}>"
    if hasattr(value, "size") and hasattr(value, "mode"):
        return f"<{type(value).__name__} size={value.size} mode={value.mode}>"
    if isinstance(value, (list, tuple, set)):
        return f"<{type(value).__name__} len={len(value)}>"
    if isinstance(value, dict):
        return f"<dict keys={list(value.keys())[:8]} len={len(value)}>"
    return f"<{type(value).__name__}>"


def _summarize_dict(data: dict[str, Any]) -> dict[str, Any]:
    return {
        k: _summarize_value(v, key=k)
        for k, v in data.items()
        if k not in {"self", "cls"} and not k.startswith("__")
    }


def _resolve_collector(
    args: tuple[Any, ...],
    kwargs: dict[str, Any],
) -> TraceCollector | None:
    for key in ("trace", "trace_collector"):
        candidate = kwargs.get(key)
        if isinstance(candidate, TraceCollector):
            return candidate
    if args:
        owner = args[0]
        for attr in ("trace_collector", "_trace_collector"):
            candidate = getattr(owner, attr, None)
            if isinstance(candidate, TraceCollector):
                return candidate
    stack: list[TraceCollector] = getattr(_LOCAL_STATE, "collectors", [])
    return stack[-1] if stack else None


def _resolve_class_name(func: Callable[..., Any], args: tuple[Any, ...]) -> str:
    if args and hasattr(args[0], "__class__"):
        first = args[0]
        if not isinstance(first, (str, bytes, int, float, list, dict, tuple)):
            return type(first).__name__
    parts = func.__qualname__.split(".")
    return parts[-2] if len(parts) >= 2 else func.__module__


class TraceCollector:
    """Thread-safe collector for ``FunctionStepTelemetry`` records."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._steps: list[FunctionStepTelemetry] = []

    def record(self, step: FunctionStepTelemetry) -> None:
        """Append a telemetry step record."""
        with self._lock:
            self._steps.append(step)

    @property
    def steps(self) -> list[FunctionStepTelemetry]:
        """Return a snapshot list of recorded telemetry steps."""
        with self._lock:
            return list(self._steps)

    def clear(self) -> None:
        """Clear all recorded telemetry steps."""
        with self._lock:
            self._steps.clear()

    @contextmanager
    def scope(self) -> Iterator[TraceCollector]:
        """Bind this collector as active for the current thread during a block."""
        stack: list[TraceCollector] = getattr(_LOCAL_STATE, "collectors", [])
        if not hasattr(_LOCAL_STATE, "collectors"):
            _LOCAL_STATE.collectors = stack
        stack.append(self)
        try:
            yield self
        finally:
            stack.pop()


def trace_step(service_name: str = "Wbtoon.AiWorker") -> Callable[[Callable[P, R]], Callable[P, R]]:
    """Decorate a function or method to emit ``FunctionStepTelemetry`` events."""

    def decorator(func: Callable[P, R]) -> Callable[P, R]:
        sig = inspect.signature(func)

        def _build_input_summary(args: tuple[Any, ...], kwargs: dict[str, Any]) -> str:
            try:
                bound = sig.bind_partial(*args, **kwargs)
                summarized = _summarize_dict(dict(bound.arguments))
                return ", ".join(f"{k}={v}" for k, v in summarized.items())
            except (TypeError, ValueError):
                return ""

        def _emit(
            collector: TraceCollector | None,
            args: tuple[Any, ...],
            kwargs: dict[str, Any],
            captured_locals: dict[str, Any],
            started_utc: datetime,
            elapsed_ms: float,
            error: BaseException | None,
        ) -> None:
            if collector is None:
                return
            step = FunctionStepTelemetry(
                step_id=uuid.uuid4().hex[:12],
                service_name=service_name,
                class_name=_resolve_class_name(func, args),
                method_name=func.__name__,
                input_summary=_build_input_summary(args, kwargs),
                local_vars=_summarize_dict(captured_locals),
                duration_ms=round(elapsed_ms, 3),
                vram_used_mb=get_vram_used_mb(),
                status="Failed" if error is not None else "Success",
                error_message=f"{type(error).__name__}: {error}" if error else None,
                started_at_utc=started_utc,
            )
            collector.record(step)

        if inspect.iscoroutinefunction(func):

            @functools.wraps(func)
            async def async_wrapper(*args: P.args, **kwargs: P.kwargs) -> Any:
                collector = _resolve_collector(args, kwargs)
                started_utc = datetime.now(UTC)
                t0 = time.perf_counter()
                error: BaseException | None = None
                try:
                    return await func(*args, **kwargs)
                except BaseException as exc:
                    error = exc
                    raise
                finally:
                    elapsed_ms = (time.perf_counter() - t0) * 1000.0
                    _emit(collector, args, kwargs, {}, started_utc, elapsed_ms, error)

            return async_wrapper  # type: ignore[return-value]

        @functools.wraps(func)
        def sync_wrapper(*args: P.args, **kwargs: P.kwargs) -> R:
            collector = _resolve_collector(args, kwargs)
            started_utc = datetime.now(UTC)
            t0 = time.perf_counter()
            captured_locals: dict[str, Any] = {}
            error: BaseException | None = None

            use_frame_trace = collector is not None and sys.gettrace() is None
            target_code = func.__code__

            def _trace_dispatch(frame: Any, event: str, _arg: Any) -> Any:
                if event == "call" and frame.f_code is target_code:
                    frame.f_trace_lines = False

                    def _local_trace(f: Any, ev: str, _a: Any) -> Any:
                        if ev in ("return", "exception"):
                            captured_locals.update(f.f_locals)
                        return _local_trace

                    return _local_trace
                return None

            if use_frame_trace:
                sys.settrace(_trace_dispatch)
            try:
                return func(*args, **kwargs)
            except BaseException as exc:
                error = exc
                raise
            finally:
                if use_frame_trace:
                    sys.settrace(None)
                elapsed_ms = (time.perf_counter() - t0) * 1000.0
                _emit(collector, args, kwargs, captured_locals, started_utc, elapsed_ms, error)

        return sync_wrapper

    return decorator
