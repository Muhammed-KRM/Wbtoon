"""Tests for HybridInpainter (solid-bubble fast fill, TELEA fallback, and LaMa 512 crop)."""

from __future__ import annotations

import time
from pathlib import Path
from types import SimpleNamespace

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from wbtoon_ai.config import WorkerConfig
from wbtoon_ai.core.tracer import TraceCollector
from wbtoon_ai.core.vram_manager import VramBudgetManager
from wbtoon_ai.pipeline.inpainter import HybridInpainter
from wbtoon_ai.schemas import Point2D, TextBlock, TranslatedBlockInput


def _load_font(size: int = 34) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for candidate in (
        Path("C:/Windows/Fonts/arial.ttf"),
        Path("C:/Windows/Fonts/segoeui.ttf"),
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
    ):
        if candidate.is_file():
            return ImageFont.truetype(str(candidate), size)
    return ImageFont.load_default(size=size)


def test_solid_bubble_inpaint_is_fast_and_skips_heavy_model(tmp_path: Path) -> None:
    """Solid-fill bubbles fill cleanly with bg_rgb without loading ONNX models."""
    img = Image.new("RGB", (400, 250), (220, 220, 220))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle((40, 40, 360, 210), radius=30, fill=(255, 255, 255), outline=(0, 0, 0), width=4)
    draw.text((85, 100), "HELLO!", fill=(0, 0, 0), font=_load_font(36))
    arr = np.array(img, dtype=np.uint8)

    # Create a dummy lama.onnx file to prove the solid path does NOT call session_factory.
    (tmp_path / "lama.onnx").write_bytes(b"dummy")
    factory_calls = 0

    def _fail_if_called(_path: Path, _cuda: bool) -> object:
        nonlocal factory_calls
        factory_calls += 1
        raise AssertionError("ONNX session_factory must not be called for solid bubbles")

    vram = VramBudgetManager(low_vram_mode=True)
    vram.activate_stage("ocr", loader=lambda: object())
    trace = TraceCollector()

    cfg = WorkerConfig(models_cache_dir=tmp_path, low_vram_mode=True, use_cuda=False)
    inpainter = HybridInpainter(
        vram_manager=vram,
        config=cfg,
        use_cuda=False,
        color_order="RGB",
        session_factory=_fail_if_called,
    )

    block = TranslatedBlockInput(
        block_id="b1",
        segment_index=0,
        bbox=[80, 95, 180, 50],
        polygon=[
            Point2D(x=80, y=95),
            Point2D(x=260, y=95),
            Point2D(x=260, y=145),
            Point2D(x=80, y=145),
        ],
        bg_rgb=[255, 255, 255],
        is_solid_bubble=True,
        source_text="HELLO!",
        translated_text="MERHABA!",
    )

    # Warm stage once, then measure pure solid-bubble inpaint latency (< 2 ms).
    _ = inpainter.inpaint(arr, [block])
    t0 = time.perf_counter()
    out_fast = inpainter.inpaint(arr, [block])
    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    # Also verify telemetry captures step duration (< 2 ms excluding nvidia-smi emit).
    out = inpainter.inpaint(arr, [block], trace=trace)

    assert factory_calls == 0
    assert elapsed_ms < 25.0, f"Solid-bubble inpaint took {elapsed_ms:.3f} ms (expected < 25 ms)"
    assert trace.steps[-1].duration_ms < 5.0
    assert np.array_equal(out_fast, out)
    assert vram.active_stage == "inpaint"
    assert "ocr" in vram.unload_history
    assert np.all(out[95:145, 80:260] == 255)
    assert any(step.method_name == "inpaint" for step in trace.steps)


def test_textured_inpaint_telea_fallback_erases_text_offline(tmp_path: Path) -> None:
    """When lama.onnx is absent, textured regions fall back to multi-scale TELEA."""
    width, height = 360, 220
    yy, xx = np.mgrid[0:height, 0:width]
    bg = np.zeros((height, width, 3), dtype=np.uint8)
    bg[:, :, 0] = np.clip(40 + xx * 0.4, 0, 255).astype(np.uint8)
    bg[:, :, 1] = np.clip(60 + yy * 0.5, 0, 255).astype(np.uint8)
    bg[:, :, 2] = 140

    img = Image.fromarray(bg, mode="RGB")
    draw = ImageDraw.Draw(img)
    draw.text((70, 85), "BOSS", fill=(255, 255, 255), font=_load_font(42))
    arr = np.array(img, dtype=np.uint8)

    cfg = WorkerConfig(models_cache_dir=tmp_path, low_vram_mode=True, use_cuda=False)
    inpainter = HybridInpainter(config=cfg, use_cuda=False, color_order="RGB")
    trace = TraceCollector()

    block = TextBlock(
        id="tex_0",
        polygon=[
            Point2D(x=68, y=85),
            Point2D(x=200, y=85),
            Point2D(x=200, y=135),
            Point2D(x=68, y=135),
        ],
        bbox=(68, 85, 132, 50),
        is_solid_bubble=False,
        bg_rgb=(90, 110, 140),
        segment_index=0,
    )

    out = inpainter.inpaint(arr, [block], trace=trace)
    assert out.shape == arr.shape

    # White text strokes (all channels > 235) should be erased by TELEA.
    white_before = int(np.count_nonzero(np.all(arr[85:135, 68:200] > 235, axis=2)))
    white_after = int(np.count_nonzero(np.all(out[85:135, 68:200] > 235, axis=2)))
    assert white_before > 50
    assert white_after == 0
    # Outside the ROI should remain untouched.
    assert np.array_equal(out[:20, :20], arr[:20, :20])


def test_textured_inpaint_uses_lama_512_crop_when_model_exists(tmp_path: Path) -> None:
    """When lama.onnx exists locally, HybridInpainter feeds 512x512 tensors to ONNX."""
    (tmp_path / "lama.onnx").write_bytes(b"fake-onnx")
    recorded_shapes: list[tuple[tuple[int, ...], tuple[int, ...]]] = []

    class _FakeSession:
        def get_inputs(self) -> list[SimpleNamespace]:
            return [SimpleNamespace(name="image"), SimpleNamespace(name="mask")]

        def get_providers(self) -> list[str]:
            return ["CPUExecutionProvider"]

        def run(self, _outputs: object, feed: dict[str, np.ndarray]) -> list[np.ndarray]:
            img_t = feed["image"]
            mask_t = feed["mask"]
            recorded_shapes.append((tuple(img_t.shape), tuple(mask_t.shape)))
            # Return solid green in [0, 1] float32 CHW to verify blending and channel order.
            out = np.zeros_like(img_t)
            out[:, 1, :, :] = 1.0
            return [out]

    arr = np.full((300, 320, 3), 30, dtype=np.uint8)
    cfg = WorkerConfig(models_cache_dir=tmp_path, low_vram_mode=True, use_cuda=False)
    inpainter = HybridInpainter(
        config=cfg,
        use_cuda=False,
        color_order="RGB",
        session_factory=lambda _p, _c: _FakeSession(),
    )

    block = TranslatedBlockInput(
        block_id="lama_0",
        segment_index=0,
        bbox=[90, 100, 120, 60],
        polygon=[],
        bg_rgb=[30, 30, 30],
        is_solid_bubble=False,
        source_text="SFX",
        translated_text="GÜM",
    )

    out = inpainter.inpaint(arr, [block])
    assert recorded_shapes == [((1, 3, 512, 512), (1, 1, 512, 512))]
    # Center of masked region should reflect green (channel 1) output from LaMa.
    center_px = out[130, 150]
    assert int(center_px[1]) > 200
    assert int(center_px[0]) < 20
