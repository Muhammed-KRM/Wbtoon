"""Unit tests for Faz 3.4 pixel typography style cloning, font matching, and bubble-less rendering."""

from __future__ import annotations

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from wbtoon_ai.pipeline.font_matcher import FontMatcher, font_supports_turkish
from wbtoon_ai.pipeline.inpainter import HybridInpainter
from wbtoon_ai.pipeline.style_analyzer import StyleAnalyzer
from wbtoon_ai.pipeline.typesetter import TurkishTypesetter
from wbtoon_ai.schemas import (
    Point2D,
    TextBlock,
    TextStyleAttributes,
    TranslatedBlockInput,
)


def _rect_poly(x: int, y: int, w: int, h: int) -> list[Point2D]:
    return [
        Point2D(x=float(x), y=float(y)),
        Point2D(x=float(x + w), y=float(y)),
        Point2D(x=float(x + w), y=float(y + h)),
        Point2D(x=float(x), y=float(y + h)),
    ]


def test_style_analyzer_extracts_crimson_color_and_bold_weight() -> None:
    img = Image.new("RGB", (400, 160), (255, 255, 255))
    draw = ImageDraw.Draw(img)
    matcher = FontMatcher()
    bold_font_path = matcher.resolve(TextStyleAttributes(font_weight="black"), style_hint="shout").font_path
    font = ImageFont.truetype(str(bold_font_path), 46) if bold_font_path else ImageFont.load_default(size=42)
    draw.text((40, 45), "OLUM!", fill=(220, 25, 35), font=font, stroke_width=2, stroke_fill=(220, 25, 35))

    arr = np.array(img, dtype=np.uint8)
    block = TextBlock(
        id="red_shout",
        polygon=_rect_poly(35, 40, 220, 65),
        bbox=(35, 40, 220, 65),
        is_solid_bubble=True,
        bg_rgb=(255, 255, 255),
        bg_variance=0.5,
        line_count=1,
    )
    style = StyleAnalyzer().analyze_block(arr, block)
    r, g, b = style.fg_rgb
    assert r >= 170 and g <= 70 and b <= 75
    assert style.font_weight in ("bold", "black")
    assert style.style_explicit is True


def test_style_analyzer_classifies_manhwa_system_window_with_glow() -> None:
    img = Image.new("RGB", (420, 180), (20, 26, 48))
    draw = ImageDraw.Draw(img)
    # Neon cyan system frame border inside dark panel
    draw.rectangle((18, 22, 400, 156), outline=(45, 212, 255), width=4)
    matcher = FontMatcher()
    sys_font = matcher.resolve(TextStyleAttributes(style_archetype="system_ui"), style_hint="system").font_path
    font = ImageFont.truetype(str(sys_font), 26) if sys_font else ImageFont.load_default(size=26)
    draw.text((42, 68), "[SYSTEM] QUEST", fill=(235, 248, 255), font=font)

    arr = np.array(img, dtype=np.uint8)
    block = TextBlock(
        id="sys_box",
        polygon=_rect_poly(38, 60, 260, 42),
        bbox=(38, 60, 260, 42),
        is_solid_bubble=True,
        bg_rgb=(20, 26, 48),
        bg_variance=4.0,
        line_count=1,
    )
    style = StyleAnalyzer().analyze_block(arr, block)
    assert style.container_type == "system_window"
    assert style.has_glow is True
    assert style.style_archetype == "system_ui"


def test_font_matcher_covers_all_eight_archetypes_with_turkish_glyphs() -> None:
    matcher = FontMatcher()
    archetypes = (
        "dialogue_sans",
        "shout_action",
        "thought_italic",
        "handwritten_casual",
        "narration_serif",
        "system_ui",
        "horror_demonic",
        "sfx_brush",
    )
    for arch in archetypes:
        choice = matcher.resolve(TextStyleAttributes(style_archetype=arch, font_weight="bold"))
        assert choice.font_path is not None
        assert choice.font_path.is_file()
        assert font_supports_turkish(str(choice.font_path))


def test_bubbleless_free_text_inpaint_and_rotated_turkish_typeset_preserve_artwork() -> None:
    # Draw colorful diagonal striped artwork background + bubble-less black text
    arr = np.zeros((240, 440, 3), dtype=np.uint8)
    for x in range(440):
        arr[:, x, 0] = (60 + (x % 90))
        arr[:, x, 1] = 140
        arr[:, x, 2] = 210
    img = Image.fromarray(arr, mode="RGB")
    draw = ImageDraw.Draw(img)
    draw.text((80, 95), "SLASH!", fill=(255, 255, 255), stroke_width=3, stroke_fill=(10, 10, 10))
    orig_arr = np.array(img, dtype=np.uint8)

    # Corner artwork strip well inside block margins should stay colorful (not flattened to white)
    block = TranslatedBlockInput(
        block_id="free_sfx",
        segment_index=0,
        bbox=[70, 85, 260, 75],
        polygon=_rect_poly(70, 85, 260, 75),
        bg_rgb=[110, 140, 210],
        is_solid_bubble=False,
        source_text="SLASH!",
        translated_text="KILIÇ DARBESİ!",
        style_hint="sfx",
        style=TextStyleAttributes(
            container_type="free_text_or_sfx",
            fg_rgb=(255, 60, 40),
            stroke_rgb=(17, 17, 17),
            stroke_width_px=3,
            font_weight="bold",
            rotation_deg=-12.0,
            has_drop_shadow=True,
            style_archetype="sfx_brush",
            style_explicit=True,
        ),
    )

    cleaned = HybridInpainter(use_cuda=False).inpaint(orig_arr, [block])
    # Top-left background band inside bbox must retain blue>red background stripes, not blank white
    assert cleaned[86, 72, 2] > cleaned[86, 72, 0]

    rendered, layers = TurkishTypesetter().typeset(cleaned, [block])
    assert rendered.shape == orig_arr.shape
    assert len(layers) == 1
    layer = layers[0]
    assert layer.text_color_hex == "#FF3C28"
    assert layer.stroke_color_hex == "#111111"
    assert layer.stroke_width == 3
    assert layer.font_family == "sfx_brush"
    assert layer.container_type == "free_text_or_sfx"
    assert layer.rotation_deg == -12.0
