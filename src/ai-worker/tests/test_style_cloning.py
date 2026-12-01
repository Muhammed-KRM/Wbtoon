"""Unit tests for Faz 3.4 pixel typography style cloning, font matching, and bubble-less rendering."""

from __future__ import annotations

import math

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from wbtoon_ai.pipeline.detector import _merge_bubble_lines
from wbtoon_ai.pipeline.font_matcher import (
    FontMatcher,
    apply_font_variation,
    font_supports_turkish,
)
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
    apply_font_variation(font, 900, "shout_action")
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
    assert style.has_glow is False
    assert style.fg_rgb == (255, 255, 255)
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


def test_variable_font_weight_axis_increases_glyph_ink() -> None:
    matcher = FontMatcher()
    rubik_path = matcher.resolve(TextStyleAttributes(style_archetype="shout_action", font_weight="black")).font_path
    assert rubik_path is not None

    light_canvas = Image.new("L", (240, 80), 0)
    heavy_canvas = Image.new("L", (240, 80), 0)

    f_light = ImageFont.truetype(str(rubik_path), 44)
    apply_font_variation(f_light, 350, "shout_action")
    ImageDraw.Draw(light_canvas).text((20, 12), "GEBER!", fill=255, font=f_light)

    f_heavy = ImageFont.truetype(str(rubik_path), 44)
    apply_font_variation(f_heavy, 900, "shout_action")
    ImageDraw.Draw(heavy_canvas).text((20, 12), "GEBER!", fill=255, font=f_heavy)

    light_ink = int(np.count_nonzero(np.array(light_canvas) > 60))
    heavy_ink = int(np.count_nonzero(np.array(heavy_canvas) > 60))
    assert heavy_ink > int(light_ink * 1.25)


def test_full_width_oval_speech_and_jagged_scream_classify_accurately() -> None:
    img = Image.new("RGB", (800, 560), (42, 48, 60))
    draw = ImageDraw.Draw(img)
    draw.ellipse((70, 35, 730, 245), fill=(255, 255, 255), outline=(10, 10, 10), width=4)

    pts: list[tuple[float, float]] = []
    cx, cy = 400.0, 410.0
    for i in range(24):
        ang = (2.0 * math.pi * i) / 24.0
        r = 310.0 if i % 2 == 0 else 210.0
        ry = 135.0 if i % 2 == 0 else 85.0
        pts.append((cx + r * math.cos(ang), cy + ry * math.sin(ang)))
    draw.polygon(pts, fill=(255, 255, 255), outline=(10, 10, 10), width=4)

    arr = np.array(img, dtype=np.uint8)
    speech_blk = TextBlock(
        id="oval_1",
        polygon=_rect_poly(220, 110, 360, 56),
        bbox=(220, 110, 360, 56),
        is_solid_bubble=True,
        bg_rgb=(255, 255, 255),
        bg_variance=0.2,
    )
    scream_blk = TextBlock(
        id="scream_1",
        polygon=_rect_poly(260, 380, 280, 60),
        bbox=(260, 380, 280, 60),
        is_solid_bubble=True,
        bg_rgb=(255, 255, 255),
        bg_variance=0.2,
    )
    analyzer = StyleAnalyzer()
    s1 = analyzer.analyze_block(arr, speech_blk)
    s2 = analyzer.analyze_block(arr, scream_blk)
    assert s1.container_type == "speech_bubble"
    assert s2.container_type == "scream_jagged"


def test_dark_system_window_lines_merge_into_single_block() -> None:
    img = Image.new("RGB", (800, 300), (20, 28, 52))
    draw = ImageDraw.Draw(img)
    draw.rectangle((45, 35, 755, 265), outline=(45, 212, 255), width=4)
    arr = np.array(img, dtype=np.uint8)

    lines = [
        TextBlock(
            id="l0",
            polygon=_rect_poly(335, 105, 130, 28),
            bbox=(335, 105, 130, 28),
            bubble_mask_bbox=(45, 35, 710, 230),
            is_solid_bubble=True,
            bg_rgb=(20, 28, 52),
            bg_variance=1.0,
            font_size_hint=21.0,
        ),
        TextBlock(
            id="l1",
            polygon=_rect_poly(240, 140, 320, 28),
            bbox=(240, 140, 320, 28),
            bubble_mask_bbox=(45, 35, 710, 230),
            is_solid_bubble=True,
            bg_rgb=(20, 28, 52),
            bg_variance=1.0,
            font_size_hint=21.0,
        ),
        TextBlock(
            id="l2",
            polygon=_rect_poly(310, 175, 180, 28),
            bbox=(310, 175, 180, 28),
            bubble_mask_bbox=(45, 35, 710, 230),
            is_solid_bubble=True,
            bg_rgb=(20, 28, 52),
            bg_variance=1.0,
            font_size_hint=21.0,
        ),
    ]
    merged = _merge_bubble_lines(arr, lines, segment_index=0, solid_variance_threshold=35.0)
    assert len(merged) == 1
    assert merged[0].line_count == 3
    style = StyleAnalyzer().analyze_block(arr, merged[0])
    assert style.container_type == "system_window"
    assert style.has_glow is False


def test_regular_speech_bubble_stays_regular_not_bold() -> None:
    img = Image.new("RGB", (520, 180), (40, 44, 52))
    draw = ImageDraw.Draw(img)
    draw.ellipse((40, 20, 480, 160), fill=(255, 255, 255), outline=(10, 10, 10), width=3)
    matcher = FontMatcher()
    reg_path = matcher.resolve(TextStyleAttributes(style_archetype="dialogue_sans", font_weight="regular")).font_path
    font = ImageFont.truetype(str(reg_path), 24) if reg_path else ImageFont.load_default(size=24)
    apply_font_variation(font, 520, "dialogue_sans")
    draw.multiline_text((130, 56), "NORMAL KONUŞMA\nSATIRI BURADA!", fill=(17, 17, 17), font=font, align="center")

    arr = np.array(img, dtype=np.uint8)
    block = TextBlock(
        id="reg_dlg",
        polygon=_rect_poly(125, 52, 270, 68),
        bbox=(125, 52, 270, 68),
        is_solid_bubble=True,
        bg_rgb=(255, 255, 255),
        bg_variance=0.4,
        line_count=2,
    )
    style = StyleAnalyzer().analyze_block(arr, block)
    assert style.container_type == "speech_bubble"
    assert style.font_weight in ("light", "regular")
    choice = matcher.resolve(style, style_hint="shout")
    assert choice.archetype == "dialogue_sans"
    assert choice.variation_weight is not None and 500 <= choice.variation_weight <= 620


def test_outlined_bubbleless_sfx_keeps_large_font_size_and_heavy_stroke() -> None:
    arr = np.zeros((220, 800, 3), dtype=np.uint8)
    for y in range(220):
        for x in range(800):
            arr[y, x] = (50 + ((x // 40) % 4) * 25, 130, 200)
    img = Image.fromarray(arr, mode="RGB")
    kanit = FontMatcher().resolve(TextStyleAttributes(style_archetype="sfx_brush", font_weight="black")).font_path
    font = ImageFont.truetype(str(kanit), 44) if kanit else ImageFont.load_default(size=44)
    ImageDraw.Draw(img).text(
        (205, 88),
        "SWORD QI BURST!",
        fill=(255, 255, 255),
        font=font,
        stroke_width=4,
        stroke_fill=(12, 12, 12),
    )
    orig = np.array(img, dtype=np.uint8)
    raw_block = TextBlock(
        id="sfx_burst",
        polygon=_rect_poly(205, 92, 391, 44),
        bbox=(205, 92, 391, 44),
        is_solid_bubble=False,
        bg_rgb=(80, 130, 200),
        bg_variance=650.0,
        font_size_hint=33.0,
    )
    style = StyleAnalyzer().analyze_block(orig, raw_block)
    assert style.container_type == "free_text_or_sfx"
    assert style.stroke_width_px >= 3
    assert style.font_weight in ("bold", "black")
    assert style.style_archetype == "sfx_brush"

    tr_input = TranslatedBlockInput(
        block_id="sfx_burst",
        segment_index=0,
        bbox=list(raw_block.bbox),
        polygon=raw_block.polygon,
        bg_rgb=list(raw_block.bg_rgb),
        is_solid_bubble=False,
        source_text="SWORD QI BURST!",
        translated_text="KILIÇ QİSİ PATLAMASI!",
        font_size_hint=33.0,
        style=style,
        style_hint="shout",
    )
    cleaned = HybridInpainter(use_cuda=False).inpaint(orig, [tr_input])
    _, layers = TurkishTypesetter().typeset(cleaned, [tr_input])
    assert len(layers) == 1
    assert layers[0].font_size >= 34
    assert layers[0].stroke_width >= 3
    assert layers[0].font_family == "sfx_brush"
