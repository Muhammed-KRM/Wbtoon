"""Pixel-level typography style cloning: fg/stroke color, gradient, weight, slant, angle, container."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Literal

import cv2
import numpy as np

from wbtoon_ai.core.tracer import TraceCollector, trace_step
from wbtoon_ai.schemas import TextBlock, TextStyleAttributes

ContainerKind = Literal[
    "speech_bubble",
    "scream_jagged",
    "thought_whisper",
    "narration_box",
    "system_window",
    "free_text_or_sfx",
]


def _clamp_box(x: int, y: int, w: int, h: int, img_w: int, img_h: int) -> tuple[int, int, int, int]:
    x0 = max(0, x)
    y0 = max(0, y)
    x1 = min(img_w, x + max(1, w))
    y1 = min(img_h, y + max(1, h))
    return x0, y0, max(1, x1 - x0), max(1, y1 - y0)


def _compute_rotation_deg(block: TextBlock) -> float:
    """Estimate normalized text slant/rotation in [-45, +45] degrees via minAreaRect."""
    _bx, _by, bw, bh = block.bbox
    if bw <= 0 or bh <= 0 or len(block.polygon) < 3:
        return 0.0
    ratio = bw / max(1.0, float(bh))
    if 0.75 <= ratio <= 1.35:
        return 0.0

    pts = np.array([[p.x, p.y] for p in block.polygon], dtype=np.float32)
    (_, (rw, rh), angle) = cv2.minAreaRect(pts)
    if rw < 1.0 or rh < 1.0:
        return 0.0
    if rw < rh:
        angle += 90.0
    while angle > 45.0:
        angle -= 90.0
    while angle < -45.0:
        angle += 90.0
    return 0.0 if abs(angle) < 3.5 else round(float(angle), 2)


def _detect_system_window(
    rgb_image: np.ndarray,
    bbox: tuple[int, int, int, int],
    bg_rgb: tuple[int, int, int],
    is_solid_bubble: bool = True,
    bg_variance: float = 0.0,
) -> tuple[bool, tuple[int, int, int]]:
    """Detect RPG/Manhwa rectangular status windows (uniform/dark panel + neon frame)."""
    if not is_solid_bubble and bg_variance > 220.0:
        return False, (56, 189, 248)
    img_h, img_w = rgb_image.shape[:2]
    tx, ty, tw, th = bbox
    pad_x = max(24, int(tw * 0.28))
    pad_y = max(28, int(th * 0.9))
    rx, ry, rw, rh = _clamp_box(tx - pad_x, ty - pad_y, tw + 2 * pad_x, th + 2 * pad_y, img_w, img_h)
    roi = rgb_image[ry : ry + rh, rx : rx + rw]
    if roi.size == 0 or rw < 24 or rh < 18:
        return False, (56, 189, 248)

    hsv = cv2.cvtColor(roi, cv2.COLOR_RGB2HSV)
    neon_mask = (hsv[:, :, 1] >= 110) & (hsv[:, :, 2] >= 130)
    neon_ratio = float(np.mean(neon_mask))

    luma = 0.2126 * bg_rgb[0] + 0.7152 * bg_rgb[1] + 0.0722 * bg_rgb[2]
    bg_hsv = cv2.cvtColor(np.uint8([[bg_rgb]]), cv2.COLOR_RGB2HSV)[0, 0]
    is_tinted_panel = int(bg_hsv[1]) >= 80 and luma < 155.0

    is_sys = (luma < 85.0 and neon_ratio >= 0.01) or is_tinted_panel or neon_ratio >= 0.08
    if not is_sys:
        return False, (56, 189, 248)

    if np.any(neon_mask):
        glow_med = np.median(roi[neon_mask], axis=0)
        return True, (int(glow_med[0]), int(glow_med[1]), int(glow_med[2]))
    return True, (56, 189, 248)


def _classify_container(
    rgb_image: np.ndarray,
    block: TextBlock,
) -> tuple[ContainerKind, tuple[int, int, int]]:
    """Classify text region into 6 comic/webtoon container archetypes."""
    is_sys, glow_rgb = _detect_system_window(
        rgb_image,
        block.bbox,
        block.bg_rgb,
        is_solid_bubble=block.is_solid_bubble,
        bg_variance=block.bg_variance,
    )
    if is_sys:
        return "system_window", glow_rgb

    if not block.is_solid_bubble and block.bg_variance > 160.0:
        return "free_text_or_sfx", glow_rgb

    img_h, img_w = rgb_image.shape[:2]
    tx, ty, tw, th = block.bbox
    rx, ry, rw, rh = _clamp_box(
        0,
        ty - max(90, th * 2),
        img_w,
        th + max(180, th * 4),
        img_w,
        img_h,
    )
    roi = rgb_image[ry : ry + rh, rx : rx + rw].astype(np.int16)
    target = np.array(block.bg_rgb, dtype=np.int16).reshape(1, 1, 3)
    mask = (np.max(np.abs(roi - target), axis=2) <= 24).astype(np.uint8) * 255
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    cx = (tx - rx) + tw / 2.0
    cy = (ty - ry) + th / 2.0
    for cnt in contours:
        if cv2.pointPolygonTest(cnt, (cx, cy), False) < 0:
            continue
        area = float(cv2.contourArea(cnt))
        perim = float(cv2.arcLength(cnt, True))
        if area <= 10.0 or perim <= 1.0:
            continue
        circularity = (4.0 * np.pi * area) / (perim * perim)
        bx0, by0, cw, ch = cv2.boundingRect(cnt)
        touches_edges = int(bx0 <= 1) + int(by0 <= 1) + int(bx0 + cw >= rw - 2) + int(by0 + ch >= rh - 2)
        if touches_edges >= 3:
            continue
        rect_fill = area / max(1.0, float(cw * ch))
        approx = cv2.approxPolyDP(cnt, 0.012 * perim, True)

        if circularity < 0.52 and len(approx) >= 10:
            return "scream_jagged", glow_rgb
        if rect_fill >= 0.88 and len(approx) <= 8:
            return "narration_box", glow_rgb
        bg_luma = 0.2126 * block.bg_rgb[0] + 0.7152 * block.bg_rgb[1] + 0.0722 * block.bg_rgb[2]
        if not block.is_solid_bubble and bg_luma >= 180.0:
            return "thought_whisper", glow_rgb
        return "speech_bubble", glow_rgb

    if not block.is_solid_bubble:
        return "free_text_or_sfx", glow_rgb
    return "speech_bubble", glow_rgb


def _detect_outlined_sfx_masks(
    patch_rgb: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, int] | None:
    """Detect bright-fill glyph core and adjacent dark outline ring inside outlined SFX."""
    gray = cv2.cvtColor(patch_rgb, cv2.COLOR_RGB2GRAY)
    bright = (gray >= 210).astype(np.uint8)
    dark = (gray <= 65).astype(np.uint8)
    n_bright = int(np.count_nonzero(bright))
    if n_bright < 20:
        return None
    kernel7 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    bright_dil = cv2.dilate(bright, kernel7, iterations=1)
    adj_dark = ((dark > 0) & (bright_dil > 0) & (bright == 0)).astype(np.uint8)
    n_dark = int(np.count_nonzero(adj_dark))
    if n_dark < max(20, int(n_bright * 0.25)):
        return None

    dist_dark = cv2.distanceTransform(adj_dark, cv2.DIST_L2, 3)
    dark_radii = dist_dark[adj_dark > 0]
    est_stroke = int(np.clip(round(float(np.percentile(dark_radii, 85)) * 1.6), 3, 6)) if dark_radii.size else 4
    return bright, adj_dark, est_stroke


def _extract_foreground_mask(
    patch_rgb: np.ndarray,
    bg_rgb: tuple[int, int, int],
    container: ContainerKind,
) -> np.ndarray:
    """Build a binary glyph mask inside the text bounding box."""
    if container == "free_text_or_sfx":
        outlined = _detect_outlined_sfx_masks(patch_rgb)
        if outlined is not None:
            return outlined[0]

    if container != "free_text_or_sfx":
        bg_arr = np.array(bg_rgb, dtype=np.int16).reshape(1, 1, 3)
        diff = np.max(np.abs(patch_rgb.astype(np.int16) - bg_arr), axis=2)
        mask = (diff >= 42).astype(np.uint8)
        if int(np.count_nonzero(mask)) >= 12:
            return mask

    gray = cv2.cvtColor(patch_rgb, cv2.COLOR_RGB2GRAY)
    _, otsu = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    border = np.concatenate([otsu[0, :], otsu[-1, :], otsu[:, 0], otsu[:, -1]])
    bg_is_bright = float(np.mean(border)) >= 127.0
    fg = (otsu == 0) if bg_is_bright else (otsu == 255)
    return fg.astype(np.uint8)


def _kmeans_dominant_rgb(pixels: np.ndarray) -> tuple[int, int, int]:
    """Return dominant RGB cluster center from Nx3 uint8 pixels via 2-cluster k-means."""
    if len(pixels) == 0:
        return (17, 17, 17)
    if len(pixels) < 12:
        med = np.median(pixels, axis=0)
        return (int(med[0]), int(med[1]), int(med[2]))

    lab = cv2.cvtColor(pixels.reshape(-1, 1, 3), cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(np.float32)
    criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 10, 1.0)
    _, labels, _ = cv2.kmeans(lab, 2, None, criteria, 3, cv2.KMEANS_PP_CENTERS)
    counts = np.bincount(labels.flatten(), minlength=2)
    dom_idx = int(np.argmax(counts))
    cluster_pixels = pixels[labels.flatten() == dom_idx]
    med = np.median(cluster_pixels, axis=0)
    return (int(med[0]), int(med[1]), int(med[2]))


def _extract_colors_and_stroke(
    patch_rgb: np.ndarray,
    fg_mask: np.ndarray,
    bg_rgb: tuple[int, int, int],
    container: ContainerKind,
) -> tuple[tuple[int, int, int], bool, tuple[int, int, int] | None, tuple[int, int, int] | None, int]:
    """Extract foreground color, optional vertical gradient, and outline stroke ring."""
    fg_pixels = patch_rgb[fg_mask > 0]
    if len(fg_pixels) < 6:
        return (17, 17, 17), False, None, None, 0

    kernel3 = np.ones((3, 3), dtype=np.uint8)
    core_mask = cv2.erode(fg_mask, kernel3, iterations=1)
    sample_mask = core_mask if int(np.count_nonzero(core_mask)) >= 8 else fg_mask
    fg_rgb = _kmeans_dominant_rgb(patch_rgb[sample_mask > 0])

    # Vertical 2-stop gradient detection on top vs bottom thirds of core glyph mask.
    has_gradient = False
    gradient_end_rgb: tuple[int, int, int] | None = None
    h = patch_rgb.shape[0]
    if h >= 28:
        top_mask = sample_mask[: max(1, int(h * 0.35)), :] > 0
        bot_mask = sample_mask[max(0, int(h * 0.65)) :, :] > 0
        if int(np.count_nonzero(top_mask)) >= 6 and int(np.count_nonzero(bot_mask)) >= 6:
            top_rgb = np.median(patch_rgb[: top_mask.shape[0], :][top_mask], axis=0)
            bot_rgb = np.median(patch_rgb[h - bot_mask.shape[0] :, :][bot_mask], axis=0)
            top_lab = cv2.cvtColor(np.uint8([[top_rgb]]), cv2.COLOR_RGB2LAB)[0, 0].astype(np.float32)
            bot_lab = cv2.cvtColor(np.uint8([[bot_rgb]]), cv2.COLOR_RGB2LAB)[0, 0].astype(np.float32)
            delta_e = float(np.linalg.norm(top_lab - bot_lab))
            if delta_e >= 22.0:
                has_gradient = True
                fg_rgb = (int(top_rgb[0]), int(top_rgb[1]), int(top_rgb[2]))
                gradient_end_rgb = (int(bot_rgb[0]), int(bot_rgb[1]), int(bot_rgb[2]))

    # Outer ring analysis for existing outline strokes (between dilate(fg, 1) and dilate(fg, 3)).
    dil1 = cv2.dilate(fg_mask, kernel3, iterations=1)
    dil3 = cv2.dilate(fg_mask, kernel3, iterations=2)
    ring_mask = (dil3 > 0) & (dil1 == 0)
    stroke_rgb: tuple[int, int, int] | None = None
    stroke_width_px = 0
    if container == "free_text_or_sfx":
        outlined = _detect_outlined_sfx_masks(patch_rgb)
        if outlined is not None:
            _, adj_dark, est_stroke = outlined
            med_dark = np.median(patch_rgb[adj_dark > 0], axis=0)
            stroke_rgb = (int(med_dark[0]), int(med_dark[1]), int(med_dark[2]))
            stroke_width_px = est_stroke
    elif int(np.count_nonzero(ring_mask)) >= 12:
        ring_med = np.median(patch_rgb[ring_mask], axis=0)
        cand = (int(ring_med[0]), int(ring_med[1]), int(ring_med[2]))
        diff_bg = max(abs(cand[i] - bg_rgb[i]) for i in range(3))
        diff_fg = max(abs(cand[i] - fg_rgb[i]) for i in range(3))
        if diff_bg >= 40 and diff_fg >= 40:
            stroke_rgb = cand
            stroke_width_px = 2

    if container == "free_text_or_sfx" and stroke_width_px == 0:
        fg_luma = 0.2126 * fg_rgb[0] + 0.7152 * fg_rgb[1] + 0.0722 * fg_rgb[2]
        stroke_rgb = (17, 17, 17) if fg_luma >= 120.0 else (255, 255, 255)
        stroke_width_px = 4

    if container == "system_window":
        stroke_rgb = None
        stroke_width_px = 0
        fg_luma = 0.2126 * fg_rgb[0] + 0.7152 * fg_rgb[1] + 0.0722 * fg_rgb[2]
        if fg_luma >= 180.0:
            fg_rgb = (255, 255, 255)

    return fg_rgb, has_gradient, gradient_end_rgb, stroke_rgb, stroke_width_px


def _estimate_weight_and_italic(
    patch_rgb: np.ndarray,
    fg_mask: np.ndarray,
    line_count: int,
    container: ContainerKind,
    stroke_width_px: int = 0,
) -> tuple[Literal["light", "regular", "bold", "black"], bool]:
    """Estimate font weight from stroke-width/cap-height ratio and italic slant via Sobel."""
    fg_u8 = (fg_mask > 0).astype(np.uint8)
    nz = int(np.count_nonzero(fg_u8))
    if nz < 12:
        return ("bold" if container == "scream_jagged" else "regular"), False

    measure_u8 = fg_u8
    if container != "free_text_or_sfx":
        bg_med = np.median(patch_rgb[fg_u8 == 0], axis=0) if np.any(fg_u8 == 0) else np.array([255, 255, 255])
        diff = np.max(np.abs(patch_rgb.astype(np.float32) - bg_med), axis=2)
        max_d = float(np.percentile(diff[fg_u8 > 0], 90))
        tight_u8 = ((fg_u8 > 0) & (diff >= max(55.0, max_d * 0.48))).astype(np.uint8)
        if int(np.count_nonzero(tight_u8)) >= 12:
            measure_u8 = tight_u8

    dist = cv2.distanceTransform(measure_u8, cv2.DIST_L2, 3)
    radii = dist[measure_u8 > 0]
    stroke_diam = float(np.percentile(radii, 50) + np.percentile(radii, 75))
    ys = np.where(measure_u8 > 0)[0]
    glyph_span = float(int(ys.max()) - int(ys.min()) + 1) if ys.size > 0 else float(patch_rgb.shape[0])
    cap_height = max(10.0, glyph_span / max(1, line_count))
    ratio = stroke_diam / cap_height

    if ratio < 0.080:
        weight: Literal["light", "regular", "bold", "black"] = "light"
    elif ratio < 0.135:
        weight = "regular"
    elif ratio < 0.195:
        weight = "bold"
    else:
        weight = "black"

    if container == "scream_jagged" and weight in ("light", "regular"):
        weight = "bold"
    if container == "free_text_or_sfx" and stroke_width_px >= 3 and weight in ("light", "regular"):
        weight = "black" if ratio >= 0.14 else "bold"

    gx = cv2.Sobel(fg_u8.astype(np.float32), cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(fg_u8.astype(np.float32), cv2.CV_32F, 0, 1, ksize=3)
    mag = np.hypot(gx, gy)
    strong = mag > 0.5
    is_italic = False
    if int(np.count_nonzero(strong)) >= 20:
        angles = np.degrees(np.arctan2(gy[strong], gx[strong]))
        # Vertical strokes under rightward italic slant yield slightly negative/tilted horizontal normals.
        slant = float(np.median(angles[(np.abs(angles) > 4.0) & (np.abs(angles) < 35.0)])) if np.any(
            (np.abs(angles) > 4.0) & (np.abs(angles) < 35.0)
        ) else 0.0
        is_italic = 9.0 <= abs(slant) <= 24.0 and container == "thought_whisper"

    return weight, is_italic


def _map_archetype(
    container: ContainerKind,
    weight: Literal["light", "regular", "bold", "black"],
    is_italic: bool,
) -> str:
    if container == "system_window":
        return "system_ui"
    if container == "narration_box":
        return "narration_serif"
    if container == "scream_jagged":
        return "horror_demonic" if weight == "black" else "shout_action"
    if container == "thought_whisper":
        return "thought_italic"
    if container == "free_text_or_sfx":
        return "sfx_brush" if weight in ("bold", "black") else "handwritten_casual"
    if is_italic:
        return "thought_italic"
    if weight in ("bold", "black"):
        return "shout_action"
    return "dialogue_sans"


class StyleAnalyzer:
    """Extracts visual typography, color, outline, slant, and container metadata per TextBlock."""

    def __init__(self, color_order: Literal["RGB", "BGR"] = "RGB") -> None:
        self.color_order = color_order

    def analyze_block(self, image: np.ndarray, block: TextBlock) -> TextStyleAttributes:
        """Analyze pixel patch of a single ``TextBlock`` and return ``TextStyleAttributes``."""
        rgb = (
            cv2.cvtColor(image[:, :, :3], cv2.COLOR_BGR2RGB)
            if self.color_order == "BGR"
            else np.ascontiguousarray(image[:, :, :3], dtype=np.uint8)
        )
        img_h, img_w = rgb.shape[:2]
        bx, by, bw, bh = _clamp_box(*block.bbox, img_w, img_h)
        patch = rgb[by : by + bh, bx : bx + bw]

        container, glow_rgb = _classify_container(rgb, block)
        fg_mask = _extract_foreground_mask(patch, block.bg_rgb, container)
        fg_rgb, has_gradient, gradient_end, stroke_rgb, stroke_w = _extract_colors_and_stroke(
            patch, fg_mask, block.bg_rgb, container
        )
        weight, is_italic = _estimate_weight_and_italic(
            patch, fg_mask, block.line_count, container, stroke_width_px=stroke_w
        )
        if container == "thought_whisper":
            is_italic = True

        rotation_deg = _compute_rotation_deg(block)
        archetype = _map_archetype(container, weight, is_italic)

        return TextStyleAttributes(
            container_type=container,
            fg_rgb=fg_rgb,
            has_gradient=has_gradient,
            gradient_end_rgb=gradient_end,
            stroke_rgb=stroke_rgb,
            stroke_width_px=stroke_w,
            font_weight=weight,
            is_italic=is_italic,
            rotation_deg=rotation_deg,
            has_glow=False,
            glow_rgb=None,
            has_drop_shadow=(container == "free_text_or_sfx"),
            style_archetype=archetype,
            style_explicit=True,
        )

    @trace_step(service_name="Wbtoon.AiWorker")
    def analyze_blocks(
        self,
        image: np.ndarray,
        blocks: Sequence[TextBlock],
        trace: TraceCollector | None = None,
    ) -> list[TextBlock]:
        """Populate ``TextBlock.style`` for all blocks in an image segment."""
        if not blocks:
            return []
        return [b.model_copy(update={"style": self.analyze_block(image, b)}) for b in blocks]
