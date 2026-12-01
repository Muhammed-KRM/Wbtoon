"""High-craft 2x supersampled RGBA layer renderer (gradient, stroke, shadow, glow, rotation)."""

from __future__ import annotations

import math

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from wbtoon_ai.schemas import TextStyleAttributes


def _rgb_to_hex(rgb: tuple[int, int, int]) -> str:
    return f"#{rgb[0]:02X}{rgb[1]:02X}{rgb[2]:02X}"


def _build_vertical_gradient_mask(
    width: int,
    height: int,
    start_rgb: tuple[int, int, int],
    end_rgb: tuple[int, int, int],
) -> Image.Image:
    grad = np.zeros((max(1, height), max(1, width), 4), dtype=np.uint8)
    ratios = np.linspace(0.0, 1.0, num=max(1, height), dtype=np.float32)[:, np.newaxis]
    for ch in range(3):
        vals = start_rgb[ch] * (1.0 - ratios) + end_rgb[ch] * ratios
        grad[:, :, ch] = np.clip(np.rint(vals), 0, 255).astype(np.uint8)
    grad[:, :, 3] = 255
    return Image.fromarray(grad, mode="RGBA")


def render_styled_text_onto_canvas(
    canvas_rgb: Image.Image,
    inner_rect: tuple[int, int, int, int],
    wrapped_text: str,
    font_2x: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    pt: int,
    style: TextStyleAttributes,
    synthetic_bold: bool = False,
    synthetic_italic: bool = False,
) -> None:
    """Render styled text onto ``canvas_rgb`` in-place using 2x RGBA supersampling."""
    inner_x, inner_y, inner_w, inner_h = inner_rect
    scale = 2
    sw_2x = max(0, style.stroke_width_px * scale)
    extra_bold_stroke = 1 if synthetic_bold else 0
    spacing_2x = max(2, round(pt * scale * 0.18))

    pad_2x = max(24, (sw_2x + (14 if style.has_glow else 6)) * 2)
    measure_img = Image.new("RGBA", (1, 1), (0, 0, 0, 0))
    m_draw = ImageDraw.Draw(measure_img)
    tb = m_draw.multiline_textbbox(
        (0, 0),
        wrapped_text,
        font=font_2x,
        spacing=spacing_2x,
        align="center",
        stroke_width=sw_2x + extra_bold_stroke,
    )
    tw_2x = max(1, math.ceil(tb[2] - tb[0]))
    th_2x = max(1, math.ceil(tb[3] - tb[1]))

    shear_extra = int(th_2x * 0.25) if synthetic_italic else 0
    layer_w = int(tw_2x + 2 * pad_2x + shear_extra)
    layer_h = int(th_2x + 2 * pad_2x)
    layer = Image.new("RGBA", (layer_w, layer_h), (0, 0, 0, 0))
    ox = float(pad_2x + shear_extra // 2 - tb[0])
    oy = float(pad_2x - tb[1])

    # 1. Outer glow (e.g. Manhwa system window neon halo).
    if style.has_glow and style.glow_rgb is not None:
        glow_layer = Image.new("RGBA", (layer_w, layer_h), (0, 0, 0, 0))
        g_draw = ImageDraw.Draw(glow_layer)
        gr, gg, gb = style.glow_rgb
        g_draw.multiline_text(
            (ox, oy),
            wrapped_text,
            font=font_2x,
            fill=(gr, gg, gb, 210),
            spacing=spacing_2x,
            align="center",
            stroke_width=sw_2x + 4,
            stroke_fill=(gr, gg, gb, 190),
        )
        glow_layer = glow_layer.filter(ImageFilter.GaussianBlur(radius=6))
        layer = Image.alpha_composite(layer, glow_layer)

    # 2. Drop shadow for bubble-less text contrast.
    if style.has_drop_shadow:
        sh_layer = Image.new("RGBA", (layer_w, layer_h), (0, 0, 0, 0))
        s_draw = ImageDraw.Draw(sh_layer)
        s_draw.multiline_text(
            (ox + 4, oy + 4),
            wrapped_text,
            font=font_2x,
            fill=(0, 0, 0, 150),
            spacing=spacing_2x,
            align="center",
            stroke_width=max(0, sw_2x),
            stroke_fill=(0, 0, 0, 140),
        )
        sh_layer = sh_layer.filter(ImageFilter.GaussianBlur(radius=2))
        layer = Image.alpha_composite(layer, sh_layer)

    # 3. Foreground + Stroke (+ optional gradient).
    fg_layer = Image.new("RGBA", (layer_w, layer_h), (0, 0, 0, 0))
    f_draw = ImageDraw.Draw(fg_layer)
    fr, fg, fb = style.fg_rgb
    stroke_rgba = (
        (style.stroke_rgb[0], style.stroke_rgb[1], style.stroke_rgb[2], 255)
        if style.stroke_rgb is not None
        else (fr, fg, fb, 255)
    )

    if sw_2x > 0 and style.stroke_rgb is not None:
        f_draw.multiline_text(
            (ox, oy),
            wrapped_text,
            font=font_2x,
            fill=stroke_rgba,
            spacing=spacing_2x,
            align="center",
            stroke_width=sw_2x + extra_bold_stroke,
            stroke_fill=stroke_rgba,
        )

    if style.has_gradient and style.gradient_end_rgb is not None:
        mask = Image.new("L", (layer_w, layer_h), 0)
        mask_draw = ImageDraw.Draw(mask)
        mask_draw.multiline_text(
            (ox, oy),
            wrapped_text,
            font=font_2x,
            fill=255,
            spacing=spacing_2x,
            align="center",
            stroke_width=extra_bold_stroke,
            stroke_fill=255,
        )
        grad_img = _build_vertical_gradient_mask(layer_w, layer_h, style.fg_rgb, style.gradient_end_rgb)
        grad_fill = Image.new("RGBA", (layer_w, layer_h), (0, 0, 0, 0))
        grad_fill.paste(grad_img, (0, 0), mask)
        fg_layer = Image.alpha_composite(fg_layer, grad_fill)
    else:
        f_draw.multiline_text(
            (ox, oy),
            wrapped_text,
            font=font_2x,
            fill=(fr, fg, fb, 255),
            spacing=spacing_2x,
            align="center",
            stroke_width=extra_bold_stroke,
            stroke_fill=(fr, fg, fb, 255),
        )

    layer = Image.alpha_composite(layer, fg_layer)

    if synthetic_italic:
        layer = layer.transform(
            layer.size,
            Image.Transform.AFFINE,
            (1.0, 0.20, -shear_extra * 0.25, 0.0, 1.0, 0.0),
            resample=Image.Resampling.BICUBIC,
        )

    # Downsample 2x -> 1x with LANCZOS anti-aliasing.
    down_size = (max(1, layer_w // scale), max(1, layer_h // scale))
    rendered = layer.resize(down_size, resample=Image.Resampling.LANCZOS)

    if abs(style.rotation_deg) >= 3.5:
        rendered = rendered.rotate(
            -style.rotation_deg,
            resample=Image.Resampling.BICUBIC,
            expand=True,
        )

    center_x = inner_x + inner_w // 2
    center_y = inner_y + inner_h // 2
    paste_x = center_x - rendered.width // 2
    paste_y = center_y - rendered.height // 2

    canvas_rgba = canvas_rgb.convert("RGBA")
    canvas_rgba.alpha_composite(rendered, dest=(paste_x, paste_y))
    canvas_rgb.paste(canvas_rgba.convert("RGB"))
