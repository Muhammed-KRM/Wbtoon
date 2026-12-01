"""Text region detection and speech-bubble solid-vs-textured classification."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any, Literal

import cv2
import numpy as np
from rapidocr_onnxruntime import RapidOCR

from wbtoon_ai.core.tracer import TraceCollector, trace_step
from wbtoon_ai.core.vram_manager import VramBudgetManager
from wbtoon_ai.schemas import Point2D, TextBlock

STAGE_NAME = "detector"


def _create_rapidocr_detector(use_cuda: bool = True) -> RapidOCR:
    """Create a RapidOCR instance configured for text detection."""
    return RapidOCR(det_use_cuda=use_cuda, use_cls=False, use_rec=False)


def _clamp_box(x: int, y: int, w: int, h: int, img_w: int, img_h: int) -> tuple[int, int, int, int]:
    x0 = max(0, x)
    y0 = max(0, y)
    x1 = min(img_w, x + w)
    y1 = min(img_h, y + h)
    return x0, y0, max(1, x1 - x0), max(1, y1 - y0)


def _analyze_bubble_background(
    rgb_image: np.ndarray,
    bbox: tuple[int, int, int, int],
    solid_variance_threshold: float,
) -> tuple[tuple[int, int, int, int], bool, tuple[int, int, int], float]:
    """Estimate bubble mask bounds, solid-fill status, median RGB, and variance."""
    img_h, img_w = rgb_image.shape[:2]
    x, y, w, h = bbox

    pad_x = max(8, min(20, int(w * 0.12)))
    pad_y = max(8, min(20, int(h * 0.22)))
    bx, by, bw, bh = _clamp_box(x - pad_x, y - pad_y, w + 2 * pad_x, h + 2 * pad_y, img_w, img_h)

    patch = rgb_image[by : by + bh, bx : bx + bw]
    gray = cv2.cvtColor(patch, cv2.COLOR_RGB2GRAY)

    # Separate text strokes from background via Otsu; take the majority pixel cluster
    # as background and slightly dilate the minority (stroke) mask to exclude anti-aliasing.
    _, binary = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    white_count = int(np.count_nonzero(binary == 255))
    black_count = binary.size - white_count
    fg_mask = (binary == 0) if white_count >= black_count else (binary == 255)

    fg_dilated = cv2.dilate(
        fg_mask.astype(np.uint8),
        np.ones((3, 3), dtype=np.uint8),
        iterations=1,
    ).astype(bool)
    bg_pixels = patch[~fg_dilated]
    if bg_pixels.size < 12:
        bg_pixels = patch.reshape(-1, 3)

    # Trim extreme 10% tails per channel so thin bubble outlines don't skew flat fills.
    n_pix = bg_pixels.shape[0]
    if n_pix >= 20:
        lo_idx = max(0, int(n_pix * 0.10))
        hi_idx = min(n_pix, int(n_pix * 0.90))
        sorted_ch = np.sort(bg_pixels.astype(np.float32), axis=0)[lo_idx:hi_idx]
    else:
        sorted_ch = bg_pixels.astype(np.float32)

    median_vals = np.median(sorted_ch, axis=0)
    bg_rgb = (
        int(np.clip(round(float(median_vals[0])), 0, 255)),
        int(np.clip(round(float(median_vals[1])), 0, 255)),
        int(np.clip(round(float(median_vals[2])), 0, 255)),
    )
    bg_variance = float(np.mean(np.var(sorted_ch, axis=0)))
    is_solid = bg_variance <= solid_variance_threshold

    bubble_bbox = (bx, by, bw, bh)
    if is_solid:
        bubble_bbox = _refine_solid_bubble_contour(
            rgb_image=rgb_image,
            text_bbox=bbox,
            fallback_bbox=bubble_bbox,
            bg_rgb=bg_rgb,
        )

    return bubble_bbox, is_solid, bg_rgb, round(bg_variance, 3)


def _refine_solid_bubble_contour(
    rgb_image: np.ndarray,
    text_bbox: tuple[int, int, int, int],
    fallback_bbox: tuple[int, int, int, int],
    bg_rgb: tuple[int, int, int],
) -> tuple[int, int, int, int]:
    """Expand bubble_mask_bbox to enclosing solid-fill contour when clearly bounded."""
    img_h, img_w = rgb_image.shape[:2]
    tx, ty, tw, th = text_bbox
    rx, ry, rw, rh = _clamp_box(
        tx - max(40, tw // 2),
        ty - max(40, th),
        tw + max(80, tw),
        th + max(80, th * 2),
        img_w,
        img_h,
    )
    roi = rgb_image[ry : ry + rh, rx : rx + rw].astype(np.int16)
    target = np.array(bg_rgb, dtype=np.int16).reshape(1, 1, 3)
    dist = np.max(np.abs(roi - target), axis=2)
    mask = (dist <= 20).astype(np.uint8) * 255

    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cx = (tx - rx) + tw / 2.0
    cy = (ty - ry) + th / 2.0
    for cnt in contours:
        if cv2.pointPolygonTest(cnt, (cx, cy), False) >= 0:
            cx0, cy0, cw, ch = cv2.boundingRect(cnt)
            if cw >= tw and ch >= th and cw <= rw - 2 and ch <= rh - 2:
                return _clamp_box(rx + cx0, ry + cy0, cw, ch, img_w, img_h)
    return fallback_bbox


class TextDetector:
    """Detects webtoon text polygons and classifies bubble fill characteristics."""

    def __init__(
        self,
        vram_manager: VramBudgetManager | None = None,
        use_cuda: bool = True,
        solid_variance_threshold: float = 35.0,
        color_order: Literal["RGB", "BGR"] = "RGB",
        engine_factory: Callable[[], Any] | None = None,
    ) -> None:
        self.vram_manager = vram_manager or VramBudgetManager(low_vram_mode=True)
        self.use_cuda = use_cuda
        self.solid_variance_threshold = solid_variance_threshold
        self.color_order = color_order
        self._engine_factory = engine_factory or (
            lambda: _create_rapidocr_detector(use_cuda=self.use_cuda)
        )

    @trace_step(service_name="Wbtoon.AiWorker")
    def detect(
        self,
        image: np.ndarray,
        segment_index: int = 0,
        trace: TraceCollector | None = None,
    ) -> list[TextBlock]:
        """Detect text boxes and estimate speech-bubble masks and fill uniformity."""
        if image.ndim != 3 or image.shape[2] < 3:
            raise ValueError(f"Expected HxWx3 image, got shape {image.shape}")

        rgb_image = (
            cv2.cvtColor(image[:, :, :3], cv2.COLOR_BGR2RGB)
            if self.color_order == "BGR"
            else np.ascontiguousarray(image[:, :, :3], dtype=np.uint8)
        )
        det_input = cv2.cvtColor(rgb_image, cv2.COLOR_RGB2BGR)
        img_h, img_w = rgb_image.shape[:2]

        with self.vram_manager.stage_session(STAGE_NAME, loader=self._engine_factory) as engine:
            det_boxes, _ = engine(det_input, use_det=True, use_cls=False, use_rec=False)

        if not det_boxes:
            return []

        blocks: list[TextBlock] = []
        for idx, raw_box in enumerate(det_boxes):
            pts = [Point2D(x=float(p[0]), y=float(p[1])) for p in raw_box]
            xs = [p.x for p in pts]
            ys = [p.y for p in pts]
            x0 = max(0, int(np.floor(min(xs))))
            y0 = max(0, int(np.floor(min(ys))))
            x1 = min(img_w, int(np.ceil(max(xs))))
            y1 = min(img_h, int(np.ceil(max(ys))))
            w = max(1, x1 - x0)
            h = max(1, y1 - y0)
            bbox = (x0, y0, w, h)

            bubble_bbox, is_solid, bg_rgb, bg_var = _analyze_bubble_background(
                rgb_image=rgb_image,
                bbox=bbox,
                solid_variance_threshold=self.solid_variance_threshold,
            )
            blocks.append(
                TextBlock(
                    id=f"seg{segment_index}_tb{idx}",
                    polygon=pts,
                    bbox=bbox,
                    bubble_mask_bbox=bubble_bbox,
                    is_solid_bubble=is_solid,
                    bg_rgb=bg_rgb,
                    bg_variance=bg_var,
                    font_size_hint=max(8.0, round(h * 0.75, 1)),
                    segment_index=segment_index,
                )
            )
        return blocks
