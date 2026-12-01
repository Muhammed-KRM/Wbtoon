"""End-to-end tests for TextDetector and OcrRouter on synthetic webtoon panels."""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from wbtoon_ai.core.tracer import TraceCollector
from wbtoon_ai.core.vram_manager import VramBudgetManager
from wbtoon_ai.pipeline.detector import TextDetector
from wbtoon_ai.pipeline.ocr_router import OcrRouter


def _load_test_font(size: int = 38) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for candidate in (
        Path("C:/Windows/Fonts/arial.ttf"),
        Path("C:/Windows/Fonts/segoeui.ttf"),
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
    ):
        if candidate.is_file():
            return ImageFont.truetype(str(candidate), size)
    return ImageFont.load_default(size=size)


def _make_synthetic_panel() -> np.ndarray:
    """Create an RGB webtoon panel with a solid speech bubble and a textured box."""
    width, height = 800, 700
    canvas = Image.new("RGB", (width, height), (210, 215, 225))
    draw = ImageDraw.Draw(canvas)
    font = _load_test_font(size=38)

    # 1. Top solid white speech bubble with dark outline and black text.
    draw.rounded_rectangle((70, 60, 730, 240), radius=40, fill=(255, 255, 255), outline=(0, 0, 0), width=4)
    draw.text((130, 125), "ENTER THE DUNGEON!", fill=(0, 0, 0), font=font)

    # 2. Bottom gradient + diagonal-textured box with high-contrast text.
    arr = np.array(canvas)
    bx0, by0, bx1, by1 = 120, 390, 680, 560
    yy, xx = np.mgrid[by0:by1, bx0:bx1]
    grad_r = np.clip(((xx - bx0) / (bx1 - bx0)) * 200 + 30, 0, 255)
    grad_g = np.clip(((yy - by0) / (by1 - by0)) * 180 + 20, 0, 255)
    stripes = (((xx + yy) // 8) % 2) * 70
    arr[by0:by1, bx0:bx1, 0] = np.clip(grad_r + stripes, 0, 255).astype(np.uint8)
    arr[by0:by1, bx0:bx1, 1] = np.clip(grad_g, 0, 255).astype(np.uint8)
    arr[by0:by1, bx0:bx1, 2] = np.clip(220 - grad_r * 0.6 + stripes, 0, 255).astype(np.uint8)

    canvas = Image.fromarray(arr)
    draw = ImageDraw.Draw(canvas)
    draw.rectangle((bx0, by0, bx1, by1), outline=(10, 10, 10), width=4)
    draw.text((255, 450), "BOSS ROOM", fill=(255, 255, 255), font=font)
    return np.array(canvas)


def test_detector_and_ocr_distinguish_solid_vs_textured_and_order() -> None:
    """Detect & recognize solid bubble vs textured box, reading order, and VRAM handoff."""
    panel = _make_synthetic_panel()
    vram = VramBudgetManager(low_vram_mode=True)
    trace = TraceCollector()

    detector = TextDetector(vram_manager=vram, use_cuda=False, color_order="RGB")
    ocr_router = OcrRouter(vram_manager=vram, use_cuda=False, color_order="RGB")

    detected = detector.detect(panel, segment_index=0, trace=trace)
    assert len(detected) >= 2
    assert vram.active_stage == "detector"

    recognized = ocr_router.recognize(
        panel,
        detected,
        lang_hint="auto",
        model_id="paddleocr-vl-1.6",
        trace=trace,
    )
    assert vram.active_stage == "ocr"
    assert "detector" in vram.unload_history

    # Reading order must be strictly sequential top-to-bottom.
    assert [b.reading_order for b in recognized] == list(range(len(recognized)))

    top_blocks = [b for b in recognized if b.bbox[1] < 300]
    bottom_blocks = [b for b in recognized if b.bbox[1] >= 300]
    assert top_blocks, f"Expected top speech bubble block, got {recognized}"
    assert bottom_blocks, f"Expected bottom textured box block, got {recognized}"

    bubble_block = top_blocks[0]
    textured_block = bottom_blocks[0]

    assert bubble_block.reading_order < textured_block.reading_order
    assert "ENTER" in bubble_block.text.upper()
    assert "DUNGEON" in bubble_block.text.upper()
    assert bubble_block.lang == "en"
    assert bubble_block.is_solid_bubble is True
    assert bubble_block.bg_variance <= 35.0
    assert all(ch >= 240 for ch in bubble_block.bg_rgb)

    assert "BOSS" in textured_block.text.upper()
    assert textured_block.is_solid_bubble is False
    assert textured_block.bg_variance > 100.0

    # Telemetry should capture both detect and recognize steps.
    assert {s.method_name for s in trace.steps} >= {"detect", "recognize"}


def test_detector_merges_multiline_text_inside_same_speech_bubble() -> None:
    canvas = Image.new("RGB", (600, 320), (20, 20, 30))
    draw = ImageDraw.Draw(canvas)
    draw.ellipse((80, 30, 520, 280), fill=(255, 255, 255), outline=(0, 0, 0), width=5)

    font = _load_test_font(size=28)
    draw.text((135, 95), "IF YOU RETURN WITH,", fill=(10, 10, 10), font=font)
    draw.text((140, 145), "SAY, AN ARM CUT OFF,", fill=(10, 10, 10), font=font)

    panel = np.array(canvas)
    vram = VramBudgetManager(low_vram_mode=False)
    detector = TextDetector(vram_manager=vram, use_cuda=False, color_order="RGB")
    ocr_router = OcrRouter(vram_manager=vram, use_cuda=False, color_order="RGB")

    detected = detector.detect(panel, segment_index=0)
    assert len(detected) == 1, f"Expected 1 merged bubble block, got {len(detected)}: {detected}"

    recognized = ocr_router.recognize(panel, detected, lang_hint="en")
    assert len(recognized) == 1
    assert "RETURN" in recognized[0].text.upper()
    assert "ARM" in recognized[0].text.upper()
