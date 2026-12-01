"""Tests for TurkishTypesetter font resolution, binary-search wrapping, and contrast."""

from __future__ import annotations

import numpy as np

from wbtoon_ai.core.tracer import TraceCollector
from wbtoon_ai.pipeline.typesetter import (
    TURKISH_SAMPLE_CHARS,
    TurkishTypesetter,
    resolve_turkish_font_path,
)
from wbtoon_ai.schemas import TranslatedBlockInput


def test_turkish_font_resolution_supports_all_turkish_glyphs() -> None:
    """Resolved font must exist and support every Turkish diacritic character."""
    font_path = resolve_turkish_font_path()
    assert font_path is not None
    assert font_path.is_file()

    typesetter = TurkishTypesetter(font_path=font_path)
    font = typesetter._load_font(20)
    missing = bytes(font.getmask("\ufffe"))
    for ch in TURKISH_SAMPLE_CHARS:
        assert bytes(font.getmask(ch)) != missing


def test_long_turkish_string_wraps_inside_box_without_overflow() -> None:
    """Long Turkish dialogue must wrap inside bbox with zero out-of-bounds pixels."""
    canvas = np.full((360, 440, 3), 255, dtype=np.uint8)
    bx, by, bw, bh = 80, 70, 260, 170
    long_tr = (
        "Şu ağacın arkasındaki mağaraya dikkatli girmeliyiz, "
        "içeride güçlü bir yaratık olabilir!"
    )

    block = TranslatedBlockInput(
        block_id="tr_1",
        segment_index=0,
        bbox=[bx, by, bw, bh],
        polygon=[],
        bg_rgb=[255, 255, 255],
        is_solid_bubble=True,
        source_text="We must carefully enter the cave behind that tree!",
        translated_text=long_tr,
    )

    typesetter = TurkishTypesetter(color_order="RGB")
    trace = TraceCollector()
    out, layers = typesetter.typeset(canvas, [block], trace=trace)

    assert len(layers) == 1
    layer = layers[0]
    assert layer.block_id == "tr_1"
    assert 10 <= layer.font_size <= 42
    assert layer.text_color_hex == "#111111"
    assert layer.translated_text == long_tr

    # Text ink must be drawn inside the box.
    inside = out[by : by + bh, bx : bx + bw]
    assert np.any(inside < 200), "Expected dark Turkish text pixels inside bounding box"

    # Zero overflow: all pixels outside the target box must remain pure white (255).
    outside_mask = np.ones(out.shape[:2], dtype=bool)
    outside_mask[by : by + bh, bx : bx + bw] = False
    assert np.all(out[outside_mask] == 255), "Text overflowed outside bounding box!"
    assert any(step.method_name == "typeset" for step in trace.steps)


def test_dark_background_selects_white_contrast_text_and_turkish_chars() -> None:
    """Dark background selects #FFFFFF text color with dark outline stroke."""
    canvas = np.full((220, 360, 3), 20, dtype=np.uint8)
    bx, by, bw, bh = 40, 40, 280, 120
    sample_text = "ĞÜŞİÖÇ ğüşiöç — Güçlü Şimşek!"

    block = TranslatedBlockInput(
        block_id="tr_dark",
        segment_index=0,
        bbox=[bx, by, bw, bh],
        polygon=[],
        bg_rgb=[20, 20, 20],
        is_solid_bubble=False,
        source_text="Strong Lightning!",
        translated_text=sample_text,
    )

    typesetter = TurkishTypesetter(color_order="RGB")
    out, layers = typesetter.typeset(canvas, [block])

    assert len(layers) == 1
    assert layers[0].text_color_hex == "#FFFFFF"
    assert np.any(out[by : by + bh, bx : bx + bw] > 230)

    outside_mask = np.ones(out.shape[:2], dtype=bool)
    outside_mask[by : by + bh, bx : bx + bw] = False
    assert np.all(out[outside_mask] == 20)
