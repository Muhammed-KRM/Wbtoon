"""Turkish-safe webtoon typesetter with binary-search font fitting and contrast stroke."""

from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path
from typing import Literal

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from wbtoon_ai.core.tracer import TraceCollector, trace_step
from wbtoon_ai.pipeline.font_matcher import FontMatcher, apply_font_variation
from wbtoon_ai.pipeline.style_renderer import (
    _rgb_to_hex,
    render_styled_text_onto_canvas,
)
from wbtoon_ai.schemas import (
    TextBlock,
    TextLayerDto,
    TextStyleAttributes,
    TranslatedBlockInput,
)

TURKISH_SAMPLE_CHARS = "ğĞüÜşŞıİöÖçÇ"

_WINDOWS_FONT_CANDIDATES = (
    Path("C:/Windows/Fonts/segoeui.ttf"),
    Path("C:/Windows/Fonts/arial.ttf"),
    Path("C:/Windows/Fonts/tahoma.ttf"),
)

_LINUX_FONT_CANDIDATES = (
    Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
    Path("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"),
    Path("/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf"),
)


def _font_supports_turkish(font_path: Path) -> bool:
    """Verify that a TrueType/OpenType font renders distinct glyphs for Turkish characters."""
    try:
        font = ImageFont.truetype(str(font_path), 20)
        missing_mask = bytes(font.getmask("\ufffe"))
        for ch in TURKISH_SAMPLE_CHARS:
            ch_mask = bytes(font.getmask(ch))
            if not ch_mask or ch_mask == missing_mask:
                return False
        return True
    except OSError:
        return False


def resolve_turkish_font_path(custom_font_path: Path | None = None) -> Path | None:
    """Resolve a TrueType font supporting all Turkish characters.

    Search order:
    1. Explicit ``custom_font_path`` (if provided)
    2. Bundled fonts under ``wbtoon_ai/fonts/``
    3. Windows system fonts (``segoeui.ttf``, ``arial.ttf``, ``tahoma.ttf``)
    4. Linux DejaVu / Liberation / Noto fallbacks
    """
    candidates: list[Path] = []
    if custom_font_path is not None:
        candidates.append(custom_font_path)

    fonts_dir = Path(__file__).resolve().parent.parent / "fonts"
    if fonts_dir.is_dir():
        for pattern in ("*.ttf", "*.otf"):
            candidates.extend(sorted(fonts_dir.glob(pattern)))

    candidates.extend(_WINDOWS_FONT_CANDIDATES)
    candidates.extend(_LINUX_FONT_CANDIDATES)

    for candidate in candidates:
        if candidate.is_file() and _font_supports_turkish(candidate):
            return candidate
    return None


def _compute_safe_inner_rect(
    bbox: tuple[int, int, int, int],
    img_w: int,
    img_h: int,
) -> tuple[int, int, int, int]:
    """Compute padded inner rectangle clamped inside image bounds."""
    bx, by, bw, bh = bbox
    x0 = max(0, bx)
    y0 = max(0, by)
    x1 = min(img_w, bx + max(1, bw))
    y1 = min(img_h, by + max(1, bh))
    cw = max(1, x1 - x0)
    ch = max(1, y1 - y0)

    pad_x = max(2, min(10, round(cw * 0.05))) if cw > 24 else max(1, cw // 10)
    pad_y = max(2, min(10, round(ch * 0.06))) if ch > 24 else max(1, ch // 10)

    inner_x = x0 + pad_x
    inner_y = y0 + pad_y
    inner_w = max(4, cw - 2 * pad_x)
    inner_h = max(4, ch - 2 * pad_y)
    return inner_x, inner_y, inner_w, inner_h


def _to_turkish_upper(text: str) -> str:
    """Convert text to uppercase with strict Turkish dotted/dotless I rules (i->İ, ı->I)."""
    return text.replace("i", "İ").replace("ı", "I").upper()


def _should_use_comic_all_caps(source_text: str, container: str) -> bool:
    """Use consistent Turkish ALL-CAPS comic lettering for speech/scream bubbles."""
    if container in ("system_window", "narration_box"):
        return False
    if container in ("speech_bubble", "scream_jagged", "thought_whisper"):
        return True
    letters = [ch for ch in source_text if ch.isalpha()]
    if len(letters) < 3:
        return False
    return (sum(1 for ch in letters if ch.isupper()) / len(letters)) >= 0.72


def _compute_layout_geometry(
    block: TextBlock | TranslatedBlockInput,
    style: TextStyleAttributes | None,
    img_w: int,
    img_h: int,
    default_max_pt: int,
) -> tuple[tuple[int, int, int, int], int, bool]:
    """Compute (inner_rect, block_max_pt, prefer_single_line) scaled to source typography & ellipse bounds."""
    bx, by, bw, bh = (int(v) for v in block.bbox[:4])
    container = style.container_type if style is not None else "speech_bubble"
    hint = getattr(block, "font_size_hint", None)
    est_src_pt = round((float(hint) / 0.75) if hint else float(bh))
    width_scale = max(1.0, img_w / 800.0)
    scaled_dialogue_cap = max(default_max_pt, round(default_max_pt * width_scale))

    if container == "free_text_or_sfx":
        cx = bx + bw // 2
        cy = by + bh // 2
        max_half_w = max(bw // 2, min(cx - 16, img_w - 16 - cx))
        target_w = min(max_half_w * 2, max(bw, round(bw * 1.45)))
        target_h = min(img_h - 16, max(bh + 14, round(bh * 1.35)))
        rx = max(0, min(img_w - max(8, target_w), cx - target_w // 2))
        ry = max(0, min(img_h - max(8, target_h), cy - target_h // 2))
        block_max_pt = int(np.clip(round(est_src_pt * 1.12), default_max_pt, 120))
        return (rx, ry, max(8, target_w), max(8, target_h)), block_max_pt, (bh <= 90)

    inner_x, inner_y, inner_w, inner_h = _compute_safe_inner_rect((bx, by, bw, bh), img_w=img_w, img_h=img_h)
    mask_raw = getattr(block, "bubble_mask_bbox", None)
    if mask_raw is not None and len(mask_raw) >= 4:
        mx, my, mw, mh = (int(v) for v in mask_raw[:4])
        # Guard against connected multi-bubble contours or giant white panels:
        # only expand conservatively when the contour is a single tight bubble around this block,
        # and ALWAYS anchor around the block's own OCR center (bx + bw/2, by + bh/2) so two
        # joined bubbles never collide at a shared contour center.
        is_single_tight_bubble = mw > bw * 1.05 and mw <= bw * 2.15 and mh <= bh * 2.15 and mw < img_w - 8
        if is_single_tight_bubble:
            fw = 0.56 if container == "scream_jagged" else 0.64
            fh = 0.44 if container == "scream_jagged" else 0.54
            exp_w = min(round(mw * fw), max(inner_w, round(bw * 1.18)))
            exp_h = min(round(mh * fh), max(inner_h, round(bh * 1.12)))
            cx = bx + bw // 2
            cy = by + bh // 2
            pad_margin = max(12, round(min(mw, mh) * 0.08))
            min_x = max(0, mx + pad_margin)
            min_y = max(0, my + pad_margin)
            max_x = min(img_w, mx + mw - pad_margin)
            max_y = min(img_h, my + mh - pad_margin)
            if max_x - min_x >= 16 and max_y - min_y >= 16:
                exp_w = max(16, min(exp_w, max_x - min_x))
                exp_h = max(16, min(exp_h, max_y - min_y))
                inner_x = max(min_x, min(max_x - exp_w, cx - exp_w // 2))
                inner_y = max(min_y, min(max_y - exp_h, cy - exp_h // 2))
                inner_w = exp_w
                inner_h = exp_h
        elif getattr(block, "is_solid_bubble", False) and mw > bw * 1.05 and mw < img_w - 8:
            # Connected double bubble or very tall oval: keep anchored at OCR center (bx+bw/2, by+bh/2)
            # and grant a conservative +12% width / +10% height breathing room inside contour bounds.
            pad_margin = max(12, round(min(mw, mh) * 0.06))
            min_x = max(0, mx + pad_margin)
            min_y = max(0, my + pad_margin)
            max_x = min(img_w, mx + mw - pad_margin)
            max_y = min(img_h, my + mh - pad_margin)
            if max_x - min_x >= 16 and max_y - min_y >= 16:
                exp_w = max(inner_w, min(max_x - min_x, round(bw * 1.12)))
                exp_h = max(inner_h, min(max_y - min_y, round(bh * 1.10)))
                cx = bx + bw // 2
                cy = by + bh // 2
                inner_x = max(min_x, min(max_x - exp_w, cx - exp_w // 2))
                inner_y = max(min_y, min(max_y - exp_h, cy - exp_h // 2))
                inner_w = exp_w
                inner_h = exp_h

    # Allow large chapter titles / bold headers on solid backgrounds to scale naturally up to 110px.
    is_large_header = est_src_pt >= 54 and bh >= 65
    max_cap = 110 if is_large_header else scaled_dialogue_cap
    scale_cap = 1.08 if container == "scream_jagged" or is_large_header else 1.0
    block_max_pt = (
        int(np.clip(round(est_src_pt * scale_cap), 18, max_cap)) if hint else scaled_dialogue_cap
    )
    return (inner_x, inner_y, inner_w, inner_h), block_max_pt, False


def _format_system_window_text(text: str, container: str) -> str:
    if container != "system_window":
        return text
    for prefix in ("[SİSTEM]", "[SYSTEM]", "[Sistem]"):
        if text.startswith(prefix) and len(text) > len(prefix):
            rest = text[len(prefix) :].strip()
            if rest and not rest.startswith("\n"):
                return f"{prefix}\n{rest}"
    return text


def _select_contrast_colors(
    bg_rgb: Sequence[int],
) -> tuple[tuple[int, int, int], tuple[int, int, int], str]:
    """Choose dark or white fill and opposite outline stroke based on background luminance."""
    r = int(np.clip(bg_rgb[0], 0, 255)) if len(bg_rgb) >= 1 else 255
    g = int(np.clip(bg_rgb[1], 0, 255)) if len(bg_rgb) >= 2 else 255
    b = int(np.clip(bg_rgb[2], 0, 255)) if len(bg_rgb) >= 3 else 255
    luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
    if luminance >= 140.0:
        return (17, 17, 17), (255, 255, 255), "#111111"
    return (255, 255, 255), (17, 17, 17), "#FFFFFF"


def _measure_line_width(
    draw: ImageDraw.ImageDraw,
    text: str,
    font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    stroke_width: int,
) -> int:
    if not text:
        return 0
    left, _, right, _ = draw.textbbox((0, 0), text, font=font, stroke_width=stroke_width)
    return int(right - left)


def _split_long_word(
    draw: ImageDraw.ImageDraw,
    word: str,
    font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    max_width: int,
    stroke_width: int,
) -> list[str]:
    """Break a single oversized word across lines so no line exceeds ``max_width``."""
    pieces: list[str] = []
    buf = ""
    for ch in word:
        candidate = buf + ch
        if buf and _measure_line_width(draw, candidate, font, stroke_width) > max_width:
            pieces.append(buf)
            buf = ch
        else:
            buf = candidate
    if buf:
        pieces.append(buf)
    return pieces


def _wrap_text_greedy(
    draw: ImageDraw.ImageDraw,
    text: str,
    font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    max_width: int,
    stroke_width: int,
) -> str:
    """Wrap ``text`` cleanly, balancing multi-line speech bubbles to avoid orphan words and corner overflow."""
    lines: list[str] = []
    paragraphs = text.splitlines() or [""]
    for para in paragraphs:
        words = para.split()
        if not words:
            lines.append("")
            continue

        def _greedy_with_limit(word_list: list[str], limit: int) -> list[str]:
            out: list[str] = []
            current = ""
            for word in word_list:
                candidate = f"{current} {word}" if current else word
                if _measure_line_width(draw, candidate, font, stroke_width) <= limit:
                    current = candidate
                    continue
                if current:
                    out.append(current)
                    current = ""
                if _measure_line_width(draw, word, font, stroke_width) <= limit:
                    current = word
                else:
                    chunks = _split_long_word(draw, word, font, limit, stroke_width)
                    out.extend(chunks[:-1])
                    current = chunks[-1]
            if current:
                out.append(current)
            return out

        base_lines = _greedy_with_limit(words, max_width)
        # If wrapping produces 2+ lines, try a slightly tighter balanced target width
        # that keeps the same line count so lines form a clean centered oval/diamond.
        if len(base_lines) >= 2 and len(words) >= 3:
            target_n = len(base_lines)
            total_w = _measure_line_width(draw, " ".join(words), font, stroke_width)
            balanced_limit = max(int(max_width * 0.62), min(max_width, int((total_w / target_n) * 1.15)))
            cand_lines = _greedy_with_limit(words, balanced_limit)
            if len(cand_lines) == target_n:
                base_lines = cand_lines
        lines.extend(base_lines)
    return "\n".join(lines)


class TurkishTypesetter:
    """Fits and renders Turkish translations inside bubble boxes without overflow."""

    def __init__(
        self,
        font_path: Path | None = None,
        min_pt: int = 10,
        max_pt: int = 42,
        stroke_width: int = 2,
        color_order: Literal["RGB", "BGR"] = "RGB",
        font_matcher: FontMatcher | None = None,
    ) -> None:
        self.font_path = resolve_turkish_font_path(font_path)
        self.min_pt = min_pt
        self.max_pt = max_pt
        self.stroke_width = stroke_width
        self.color_order = color_order
        self.font_matcher = font_matcher or FontMatcher(custom_font_path=font_path)
        self._font_cache: dict[
            tuple[str, int, int | None, str],
            ImageFont.FreeTypeFont | ImageFont.ImageFont,
        ] = {}

    def _load_font(
        self,
        size: int,
        custom_path: Path | None = None,
        variation_weight: int | None = None,
        archetype: str = "",
    ) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
        resolved = custom_path or self.font_path
        cache_key = (str(resolved) if resolved else "__default__", size, variation_weight, archetype)
        cached = self._font_cache.get(cache_key)
        if cached is not None:
            return cached
        if resolved is not None:
            font: ImageFont.FreeTypeFont | ImageFont.ImageFont = ImageFont.truetype(
                str(resolved),
                size=size,
            )
            apply_font_variation(font, variation_weight, archetype=archetype)
        else:
            font = ImageFont.load_default(size=size)
        self._font_cache[cache_key] = font
        return font

    def _fit_text(
        self,
        draw: ImageDraw.ImageDraw,
        text: str,
        max_width: int,
        max_height: int,
        font_file: Path | None = None,
        stroke_width: int | None = None,
        max_pt_override: int | None = None,
        variation_weight: int | None = None,
        archetype: str = "",
        prefer_single_line: bool = False,
    ) -> tuple[int, ImageFont.FreeTypeFont | ImageFont.ImageFont, str, tuple[int, int, int, int]]:
        """Binary-search largest font size in ``[min_pt, max_pt]`` fitting inside box."""
        effective_stroke = self.stroke_width if stroke_width is None else stroke_width
        hi_limit = max(self.min_pt, max_pt_override if max_pt_override is not None else self.max_pt)

        def _try_size(
            pt: int,
            single_line: bool = False,
        ) -> tuple[
            bool,
            ImageFont.FreeTypeFont | ImageFont.ImageFont,
            str,
            tuple[int, int, int, int],
        ]:
            font = self._load_font(
                pt,
                custom_path=font_file,
                variation_weight=variation_weight,
                archetype=archetype,
            )
            wrapped = text if single_line else _wrap_text_greedy(draw, text, font, max_width, effective_stroke)
            spacing = max(2, round(pt * 0.18))
            bbox = draw.multiline_textbbox(
                (0, 0),
                wrapped,
                font=font,
                spacing=spacing,
                stroke_width=effective_stroke,
                align="center",
            )
            text_w = bbox[2] - bbox[0]
            text_h = bbox[3] - bbox[1]
            fits = text_w <= max_width and text_h <= max_height
            return fits, font, wrapped, bbox

        if prefer_single_line and "\n" not in text:
            sl_lo = max(self.min_pt, min(hi_limit, round(hi_limit * 0.72)))
            sl_hi = hi_limit
            sl_best = None
            while sl_lo <= sl_hi:
                mid = (sl_lo + sl_hi) // 2
                fits, font, wrapped, bbox = _try_size(mid, single_line=True)
                if fits:
                    sl_best = (mid, font, wrapped, bbox)
                    sl_lo = mid + 1
                else:
                    sl_hi = mid - 1
            if sl_best is not None:
                return sl_best

        lo = self.min_pt
        hi = hi_limit
        best: (
            tuple[int, ImageFont.FreeTypeFont | ImageFont.ImageFont, str, tuple[int, int, int, int]]
            | None
        ) = None

        while lo <= hi:
            mid = (lo + hi) // 2
            fits, font, wrapped, bbox = _try_size(mid)
            if fits:
                best = (mid, font, wrapped, bbox)
                lo = mid + 1
            else:
                hi = mid - 1

        if best is not None:
            return best

        # Extreme-stress fallback below min_pt so text still stays strictly inside box.
        for pt in range(self.min_pt - 1, 5, -1):
            fits, font, wrapped, bbox = _try_size(pt)
            if fits or pt == 6:
                return pt, font, wrapped, bbox

        _, font, wrapped, bbox = _try_size(self.min_pt)
        return self.min_pt, font, wrapped, bbox

    @trace_step(service_name="Wbtoon.AiWorker")
    def typeset(
        self,
        image: np.ndarray,
        blocks: Sequence[TextBlock | TranslatedBlockInput],
        trace: TraceCollector | None = None,
    ) -> tuple[np.ndarray, list[TextLayerDto]]:
        """Render translated Turkish strings into ``image`` and emit ``TextLayerDto`` metadata."""
        if image.ndim != 3 or image.shape[2] < 3:
            raise ValueError(f"Expected HxWx3 image, got shape {image.shape}")

        rgb = (
            cv2.cvtColor(image[:, :, :3], cv2.COLOR_BGR2RGB)
            if self.color_order == "BGR"
            else np.ascontiguousarray(image[:, :, :3], dtype=np.uint8)
        )
        pil_img = Image.fromarray(rgb, mode="RGB")
        draw = ImageDraw.Draw(pil_img)
        img_h, img_w = rgb.shape[:2]

        layers: list[TextLayerDto] = []
        for block in blocks:
            if isinstance(block, TranslatedBlockInput):
                block_id = block.block_id
                source_text = block.source_text
                translated_text = " ".join(block.translated_text.split())
                style = block.style
                style_hint = block.style_hint
                inpaint_tier = "solid_fill" if block.is_solid_bubble else "lama_inpaint"
            else:
                block_id = block.id
                source_text = block.text
                translated_text = " ".join(block.text.split())
                style = block.style
                style_hint = None
                inpaint_tier = "solid_fill" if block.is_solid_bubble else "lama_inpaint"

            if not translated_text:
                continue

            bx, by, bw, bh = (int(v) for v in block.bbox[:4])
            use_cloned_style = style is not None and (style.style_explicit or bool(style_hint))
            (inner_x, inner_y, inner_w, inner_h), block_max_pt, prefer_single_line = _compute_layout_geometry(
                block,
                style if use_cloned_style else None,
                img_w=img_w,
                img_h=img_h,
                default_max_pt=self.max_pt,
            )

            if use_cloned_style and style is not None:
                font_choice = self.font_matcher.resolve(style, style_hint=style_hint)
                formatted_text = _format_system_window_text(translated_text, style.container_type)
                if _should_use_comic_all_caps(source_text, style.container_type):
                    formatted_text = _to_turkish_upper(formatted_text)
                pt, _, wrapped, _ = self._fit_text(
                    draw,
                    formatted_text,
                    inner_w,
                    inner_h,
                    font_file=font_choice.font_path,
                    stroke_width=style.stroke_width_px,
                    max_pt_override=block_max_pt,
                    variation_weight=font_choice.variation_weight,
                    archetype=font_choice.archetype,
                    prefer_single_line=prefer_single_line,
                )
                font_2x = self._load_font(
                    pt * 2,
                    custom_path=font_choice.font_path,
                    variation_weight=font_choice.variation_weight,
                    archetype=font_choice.archetype,
                )
                render_styled_text_onto_canvas(
                    pil_img,
                    (inner_x, inner_y, inner_w, inner_h),
                    wrapped,
                    font_2x,
                    pt,
                    style,
                    synthetic_bold=font_choice.synthetic_bold,
                    synthetic_italic=font_choice.synthetic_italic,
                )
                layers.append(
                    TextLayerDto(
                        block_id=block_id,
                        bbox=[bx, by, max(1, bw), max(1, bh)],
                        source_text=source_text,
                        translated_text=translated_text,
                        font_size=pt,
                        text_color_hex=_rgb_to_hex(style.fg_rgb),
                        font_family=font_choice.archetype,
                        font_weight=style.font_weight,
                        is_italic=style.is_italic,
                        stroke_color_hex=_rgb_to_hex(style.stroke_rgb) if style.stroke_rgb else None,
                        stroke_width=style.stroke_width_px,
                        gradient_end_hex=_rgb_to_hex(style.gradient_end_rgb) if style.gradient_end_rgb else None,
                        glow_color_hex=_rgb_to_hex(style.glow_rgb) if style.glow_rgb else None,
                        rotation_deg=style.rotation_deg,
                        container_type=style.container_type,
                        inpaint_tier=inpaint_tier,
                    )
                )
                continue

            fallback_text = (
                _to_turkish_upper(translated_text)
                if _should_use_comic_all_caps(source_text, "speech_bubble")
                else translated_text
            )
            pt, font, wrapped, text_bbox = self._fit_text(
                draw, fallback_text, inner_w, inner_h, max_pt_override=block_max_pt
            )
            text_w = text_bbox[2] - text_bbox[0]
            text_h = text_bbox[3] - text_bbox[1]
            draw_x = inner_x + (inner_w - text_w) / 2.0 - text_bbox[0]
            draw_y = inner_y + (inner_h - text_h) / 2.0 - text_bbox[1]
            spacing = max(2, round(pt * 0.18))

            fill_rgb, stroke_rgb, color_hex = _select_contrast_colors(block.bg_rgb)
            draw.multiline_text(
                (draw_x, draw_y),
                wrapped,
                font=font,
                fill=fill_rgb,
                spacing=spacing,
                align="center",
                stroke_width=self.stroke_width,
                stroke_fill=stroke_rgb,
            )

            default_style = style or TextStyleAttributes()
            layers.append(
                TextLayerDto(
                    block_id=block_id,
                    bbox=[bx, by, max(1, bw), max(1, bh)],
                    source_text=source_text,
                    translated_text=translated_text,
                    font_size=pt,
                    text_color_hex=color_hex,
                    font_family=default_style.style_archetype,
                    font_weight=default_style.font_weight,
                    is_italic=default_style.is_italic,
                    container_type=default_style.container_type,
                    inpaint_tier=inpaint_tier,
                )
            )

        out_rgb = np.array(pil_img, dtype=np.uint8)
        out_img = (
            cv2.cvtColor(out_rgb, cv2.COLOR_RGB2BGR) if self.color_order == "BGR" else out_rgb
        )
        return out_img, layers
