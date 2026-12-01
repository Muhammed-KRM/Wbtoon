"""Tests for VramBudgetManager sequential unloading, gpu_lock, and @trace_step."""

from __future__ import annotations

import threading
import time
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

import pytest

from wbtoon_ai.config import WorkerConfig
from wbtoon_ai.core.tracer import TraceCollector, trace_step
from wbtoon_ai.core.vram_manager import VramBudgetManager, get_vram_used_mb


class _DummySession:
    def __init__(self, name: str) -> None:
        self.name = name
        self.closed = False

    def close(self) -> None:
        self.closed = True


def test_low_vram_mode_unloads_previous_stage_on_switch() -> None:
    """Switching GPU stages in low-VRAM mode unloads and closes the prior stage."""
    manager = VramBudgetManager(low_vram_mode=True)
    sessions: dict[str, _DummySession] = {}

    def make_loader(stage: str) -> _DummySession:
        sess = _DummySession(stage)
        sessions[stage] = sess
        return sess

    with manager.stage_session("detector", loader=lambda: make_loader("detector")) as det:
        assert det.name == "detector"
        assert manager.active_stage == "detector"
        assert manager.loaded_stages == ["detector"]
        assert not det.closed

    with manager.stage_session("ocr", loader=lambda: make_loader("ocr")) as ocr:
        assert ocr.name == "ocr"
        assert manager.active_stage == "ocr"
        assert manager.loaded_stages == ["ocr"]
        assert sessions["detector"].closed is True
        assert manager.unload_history == ["detector"]

    with manager.stage_session("inpaint", loader=lambda: make_loader("inpaint")):
        assert manager.loaded_stages == ["inpaint"]
        assert sessions["ocr"].closed is True
        assert manager.unload_history == ["detector", "ocr"]


def test_high_vram_mode_keeps_stages_loaded() -> None:
    """When low_vram_mode=False, stages remain cached across switches."""
    manager = VramBudgetManager(low_vram_mode=False)
    s1 = _DummySession("detector")
    s2 = _DummySession("ocr")

    with manager.stage_session("detector", loader=lambda: s1):
        pass
    with manager.stage_session("ocr", loader=lambda: s2):
        pass

    assert set(manager.loaded_stages) == {"detector", "ocr"}
    assert not s1.closed
    assert not s2.closed


def test_gpu_lock_serializes_concurrent_stage_access() -> None:
    """Concurrent threads acquiring stage_session must execute strictly serially."""
    manager = VramBudgetManager(low_vram_mode=True)
    active_workers = 0
    max_concurrent = 0
    counter_lock = threading.Lock()
    def worker(stage: str) -> None:
        nonlocal active_workers, max_concurrent
        with manager.stage_session(stage, loader=lambda: _DummySession(stage)):
            with counter_lock:
                active_workers += 1
                max_concurrent = max(max_concurrent, active_workers)
            time.sleep(0.03)
            with counter_lock:
                active_workers -= 1

    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = [pool.submit(worker, s) for s in ("detector", "ocr", "inpaint")]
        for fut in futures:
            fut.result()

    assert max_concurrent == 1


def test_get_vram_used_mb_safe_fallback_without_nvidia_smi() -> None:
    """get_vram_used_mb returns 0.0 when nvidia-smi is missing or fails."""
    with patch("wbtoon_ai.core.vram_manager.subprocess.run", side_effect=FileNotFoundError):
        assert get_vram_used_mb() == 0.0


def test_trace_step_masks_secrets_and_records_status() -> None:
    """@trace_step records Success/Failed steps and masks sensitive inputs."""
    collector = TraceCollector()

    class _Service:
        @trace_step(service_name="Wbtoon.AiWorker")
        def run(
            self,
            prompt: str,
            api_key: str,
            fail: bool = False,
            trace: TraceCollector | None = None,
        ) -> str:
            local_secret_token = api_key  # noqa: F841
            local_count = len(prompt)
            if fail:
                raise RuntimeError("boom")
            return f"ok:{local_count}"

    svc = _Service()
    assert svc.run("hello", api_key="sk-12345", trace=collector) == "ok:5"
    with pytest.raises(RuntimeError, match="boom"):
        svc.run("hello", api_key="sk-12345", fail=True, trace=collector)

    assert len(collector.steps) == 2
    ok_step, fail_step = collector.steps
    assert ok_step.status == "Success"
    assert ok_step.class_name == "_Service"
    assert ok_step.method_name == "run"
    assert "***MASKED***" in ok_step.input_summary
    assert "sk-12345" not in ok_step.input_summary
    assert ok_step.local_vars.get("local_secret_token") == "***MASKED***"
    assert fail_step.status == "Failed"
    assert fail_step.error_message == "RuntimeError: boom"


def test_worker_config_defaults() -> None:
    """WorkerConfig defaults match low-VRAM 4 GB GPU settings."""
    cfg = WorkerConfig()
    assert cfg.low_vram_mode is True
    assert cfg.max_segment_height == 3200
    assert cfg.port == 5305
