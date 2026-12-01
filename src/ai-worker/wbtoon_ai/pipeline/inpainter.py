"""Hybrid speech-bubble & textured-background inpainter (fast solid fill + LaMa/TELEA)."""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

import cv2
import numpy as np
import onnxruntime as ort

from wbtoon_ai.config import WorkerConfig
from wbtoon_ai.core.tracer import TraceCollector, trace_step
from wbtoon_ai.core.vram_manager import VramBudgetManager
from wbtoon_ai.pipeline.flux_inpainter import FluxFillInpaintAdapter
from wbtoon_ai.schemas import Point2D, TextBlock, TranslatedBlockInput

STAGE_NAME = "inpaint"
_LAMA_SIZE = 512


@dataclass(frozen=True)
class _BlockGeom:
    """Normalized geometry & fill metadata extracted from TextBlock or TranslatedBlockInput."""

    bbox: tuple[int, int, int, int]
    polygon: list[Point2D]
    bg_rgb: tuple[int, int, int]
    is_solid_bubble: bool
    bubble_mask_bbox: tuple[int, int, int, int] | None
    container_type: str = "speech_bubble"


def _extract_block_geom(block: TextBlock | TranslatedBlockInput) -> _BlockGeom:
    bx, by, bw, bh = (int(v) for v in block.bbox[:4])
    rgb_raw = block.bg_rgb
    bg_rgb = (
        int(np.clip(rgb_raw[0], 0, 255)),
        int(np.clip(rgb_raw[1], 0, 255)),
        int(np.clip(rgb_raw[2], 0, 255)),
    )
    mask_raw = getattr(block, "bubble_mask_bbox", None)
    mask_bbox: tuple[int, int, int, int] | None = None
    if mask_raw is not None and len(mask_raw) >= 4:
        mask_bbox = (int(mask_raw[0]), int(mask_raw[1]), int(mask_raw[2]), int(mask_raw[3]))
    style = getattr(block, "style", None)
    container = getattr(style, "container_type", "speech_bubble") if style is not None else "speech_bubble"
    return _BlockGeom(
        bbox=(bx, by, max(1, bw), max(1, bh)),
        polygon=list(block.polygon),
        bg_rgb=bg_rgb,
        is_solid_bubble=bool(block.is_solid_bubble),
        bubble_mask_bbox=mask_bbox,
        container_type=container,
    )


def _clamp_rect(x: int, y: int, w: int, h: int, img_w: int, img_h: int) -> tuple[int, int, int, int]:
    x0 = max(0, x)
    y0 = max(0, y)
    x1 = min(img_w, x + w)
    y1 = min(img_h, y + h)
    return x0, y0, max(0, x1 - x0), max(0, y1 - y0)


def _create_lama_session(model_path: Path, use_cuda: bool) -> ort.InferenceSession:
    """Create an ONNX Runtime session for LaMa with CUDA preference and CPU fallback."""
    available = set(ort.get_available_providers())
    providers: list[str] = []
    if use_cuda and "CUDAExecutionProvider" in available:
        providers.append("CUDAExecutionProvider")
    providers.append("CPUExecutionProvider")
    return ort.InferenceSession(str(model_path), providers=providers)


class _InpaintEngine:
    """Lazy wrapper around an optional ONNX LaMa session managed by VramBudgetManager."""

    def __init__(
        self,
        model_path: Path,
        use_cuda: bool,
        session_factory: Callable[[Path, bool], Any],
    ) -> None:
        self._model_path = model_path
        self._use_cuda = use_cuda
        self._session_factory = session_factory
        self._session: Any | None = None
        self._checked = False

    def get_onnx_session(self) -> Any | None:
        """Load the ONNX LaMa session on first textured-block demand if cached locally."""
        if not self._checked:
            self._checked = True
            if self._model_path.is_file():
                self._session = self._session_factory(self._model_path, self._use_cuda)
        return self._session

    @property
    def execution_provider(self) -> str:
        if self._session is None:
            return "CPUExecutionProvider"
        get_providers = getattr(self._session, "get_providers", None)
        if callable(get_providers):
            providers = get_providers()
            if providers:
                return str(providers[0])
        return "CUDAExecutionProvider" if self._use_cuda else "CPUExecutionProvider"

    def close(self) -> None:
        """Release ONNX session reference when stage is unloaded."""
        self._session = None
        self._checked = False


def _inpaint_solid_bubble(
    canvas: np.ndarray,
    geom: _BlockGeom,
    color_order: Literal["RGB", "BGR"],
) -> None:
    """Fill padded text area inside a solid speech bubble with its median background color."""
    img_h, img_w = canvas.shape[:2]
    x, y, w, h = geom.bbox
    pad_x = max(3, min(8, round(w * 0.05)))
    pad_y = max(3, min(8, round(h * 0.08)))
    fx, fy, fw, fh = _clamp_rect(x - pad_x, y - pad_y, w + 2 * pad_x, h + 2 * pad_y, img_w, img_h)

    if geom.bubble_mask_bbox is not None:
        mx, my, mw, mh = _clamp_rect(*geom.bubble_mask_bbox, img_w, img_h)
        if mw > 0 and mh > 0:
            ix0 = max(fx, mx)
            iy0 = max(fy, my)
            ix1 = min(fx + fw, mx + mw)
            iy1 = min(fy + fh, my + mh)
            if ix1 > ix0 and iy1 > iy0:
                fx, fy, fw, fh = ix0, iy0, ix1 - ix0, iy1 - iy0

    if fw <= 0 or fh <= 0:
        return

    fill = geom.bg_rgb if color_order == "RGB" else (geom.bg_rgb[2], geom.bg_rgb[1], geom.bg_rgb[0])
    canvas[fy : fy + fh, fx : fx + fw] = np.array(fill, dtype=np.uint8)


def _build_text_mask(
    geom: _BlockGeom,
    offset_x: int,
    offset_y: int,
    width: int,
    height: int,
    dilate_px: int = 5,
    roi_rgb: np.ndarray | None = None,
) -> np.ndarray:
    """Build a slightly dilated binary inpainting mask (glyph-skeleton-only for bubble-less text)."""
    poly_mask = np.zeros((height, width), dtype=np.uint8)
    if len(geom.polygon) >= 3:
        pts = np.array(
            [[round(p.x - offset_x), round(p.y - offset_y)] for p in geom.polygon],
            dtype=np.int32,
        )
        cv2.fillPoly(poly_mask, [pts], 255)
    else:
        bx, by, bw, bh = geom.bbox
        x0 = max(0, bx - offset_x)
        y0 = max(0, by - offset_y)
        x1 = min(width, bx - offset_x + bw)
        y1 = min(height, by - offset_y + bh)
        if x1 > x0 and y1 > y0:
            poly_mask[y0:y1, x0:x1] = 255

    mask = poly_mask
    if geom.container_type == "free_text_or_sfx" and roi_rgb is not None and np.any(poly_mask):
        gray = cv2.cvtColor(roi_rgb, cv2.COLOR_RGB2GRAY)
        adaptive = cv2.adaptiveThreshold(
            gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 15, 8
        )
        bright = (gray >= 210).astype(np.uint8) * 255
        dark_outline = (gray <= 65).astype(np.uint8) * 255
        edges = cv2.Canny(gray, 80, 180)
        core = cv2.bitwise_or(cv2.bitwise_or(adaptive, bright), edges)
        core_dil = cv2.dilate(core, np.ones((9, 9), dtype=np.uint8), iterations=1)
        outline_near = cv2.bitwise_and(dark_outline, core_dil)
        glyph = cv2.bitwise_and(cv2.bitwise_or(core, outline_near), poly_mask)
        if int(np.count_nonzero(glyph)) >= 12:
            close_k = np.ones((3, 3), dtype=np.uint8)
            mask = cv2.morphologyEx(glyph, cv2.MORPH_CLOSE, close_k, iterations=1)

    if dilate_px > 0:
        eff_dilate = 5 if geom.container_type == "free_text_or_sfx" else dilate_px
        k = eff_dilate * 2 + 1
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
        mask = cv2.dilate(mask, kernel, iterations=1)
    return mask


def _soft_blend(original: np.ndarray, inpainted: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """Blend inpainted pixels onto original using a feathered mask boundary."""
    mask_f = (mask > 0).astype(np.float32)
    blurred = cv2.GaussianBlur(mask_f, (9, 9), sigmaX=2.5)
    # Keep core masked pixels at 1.0 while feathering outer boundary transitions.
    alpha = np.maximum(mask_f, blurred)[..., np.newaxis]
    blended = alpha * inpainted.astype(np.float32) + (1.0 - alpha) * original.astype(np.float32)
    return np.clip(np.rint(blended), 0, 255).astype(np.uint8)


def _inpaint_textured_telea(
    canvas: np.ndarray,
    geom: _BlockGeom,
    color_order: Literal["RGB", "BGR"],
) -> None:
    """Multi-scale OpenCV TELEA fallback with soft boundary blending for textured boxes."""
    img_h, img_w = canvas.shape[:2]
    bx, by, bw, bh = geom.bbox
    ctx_pad = max(32, min(96, max(bw, bh)))
    rx, ry, rw, rh = _clamp_rect(
        bx - ctx_pad,
        by - ctx_pad,
        bw + 2 * ctx_pad,
        bh + 2 * ctx_pad,
        img_w,
        img_h,
    )
    if rw <= 0 or rh <= 0:
        return

    roi = canvas[ry : ry + rh, rx : rx + rw]
    roi_rgb = cv2.cvtColor(roi, cv2.COLOR_BGR2RGB) if color_order == "BGR" else roi
    mask = _build_text_mask(
        geom, offset_x=rx, offset_y=ry, width=rw, height=rh, dilate_px=5, roi_rgb=roi_rgb
    )
    if not np.any(mask):
        return

    roi_bgr = cv2.cvtColor(roi, cv2.COLOR_RGB2BGR) if color_order == "RGB" else roi
    fine_bgr = cv2.inpaint(roi_bgr, mask, inpaintRadius=5, flags=cv2.INPAINT_TELEA)

    if rw >= 32 and rh >= 32:
        small_w = max(16, rw // 2)
        small_h = max(16, rh // 2)
        small_bgr = cv2.resize(roi_bgr, (small_w, small_h), interpolation=cv2.INTER_AREA)
        small_mask = cv2.resize(mask, (small_w, small_h), interpolation=cv2.INTER_NEAREST)
        coarse_small = cv2.inpaint(small_bgr, small_mask, inpaintRadius=5, flags=cv2.INPAINT_TELEA)
        coarse_bgr = cv2.resize(coarse_small, (rw, rh), interpolation=cv2.INTER_LINEAR)
        combined_bgr = np.clip(
            0.35 * coarse_bgr.astype(np.float32) + 0.65 * fine_bgr.astype(np.float32),
            0,
            255,
        ).astype(np.uint8)
    else:
        combined_bgr = fine_bgr

    inpainted_roi = (
        cv2.cvtColor(combined_bgr, cv2.COLOR_BGR2RGB)
        if color_order == "RGB"
        else combined_bgr
    )
    canvas[ry : ry + rh, rx : rx + rw] = _soft_blend(roi, inpainted_roi, mask)


def _inpaint_textured_lama(
    canvas: np.ndarray,
    geom: _BlockGeom,
    session: Any,
    color_order: Literal["RGB", "BGR"],
) -> None:
    """Run 512x512 crop-padded ONNX LaMa inpainting on a textured text region."""
    img_h, img_w = canvas.shape[:2]
    bx, by, bw, bh = geom.bbox

    # Determine crop window covering the block (at least 512x512 when possible).
    crop_side = max(_LAMA_SIZE, bw + 64, bh + 64)
    cx = bx + bw // 2
    cy = by + bh // 2
    x0 = max(0, min(img_w - crop_side, cx - crop_side // 2))
    y0 = max(0, min(img_h - crop_side, cy - crop_side // 2))
    x1 = min(img_w, x0 + crop_side)
    y1 = min(img_h, y0 + crop_side)
    rw, rh = x1 - x0, y1 - y0
    if rw <= 0 or rh <= 0:
        return

    roi = canvas[y0:y1, x0:x1]
    roi_rgb = cv2.cvtColor(roi, cv2.COLOR_BGR2RGB) if color_order == "BGR" else roi
    mask = _build_text_mask(
        geom, offset_x=x0, offset_y=y0, width=rw, height=rh, dilate_px=5, roi_rgb=roi_rgb
    )
    if not np.any(mask):
        return

    # Pad small images or resize oversized crops to exact 512x512 for LaMa.
    if rw <= _LAMA_SIZE and rh <= _LAMA_SIZE:
        pad_right = _LAMA_SIZE - rw
        pad_bottom = _LAMA_SIZE - rh
        img_512 = cv2.copyMakeBorder(
            roi_rgb, 0, pad_bottom, 0, pad_right, borderType=cv2.BORDER_REFLECT_101
        )
        mask_512 = cv2.copyMakeBorder(
            mask, 0, pad_bottom, 0, pad_right, borderType=cv2.BORDER_CONSTANT, value=0
        )
        resized = False
    else:
        img_512 = cv2.resize(roi_rgb, (_LAMA_SIZE, _LAMA_SIZE), interpolation=cv2.INTER_AREA)
        mask_512 = cv2.resize(mask, (_LAMA_SIZE, _LAMA_SIZE), interpolation=cv2.INTER_NEAREST)
        resized = True

    img_tensor = img_512.astype(np.float32).transpose(2, 0, 1)[np.newaxis, ...] / 255.0
    mask_tensor = (mask_512 > 0).astype(np.float32)[np.newaxis, np.newaxis, ...]

    input_names = [inp.name for inp in session.get_inputs()]
    if len(input_names) >= 2:
        feed = {input_names[0]: img_tensor, input_names[1]: mask_tensor}
    else:
        feed = {"image": img_tensor, "mask": mask_tensor}

    outputs = session.run(None, feed)
    out_arr = np.asarray(outputs[0], dtype=np.float32)
    if out_arr.ndim == 4:
        out_arr = out_arr[0]
    if out_arr.shape[0] == 3 and out_arr.shape[-1] != 3:
        out_arr = out_arr.transpose(1, 2, 0)
    if float(np.max(out_arr)) <= 1.5:
        out_arr = out_arr * 255.0
    out_rgb_512 = np.clip(np.rint(out_arr), 0, 255).astype(np.uint8)

    if resized:
        out_rgb = cv2.resize(out_rgb_512, (rw, rh), interpolation=cv2.INTER_LINEAR)
    else:
        out_rgb = out_rgb_512[:rh, :rw]

    inpainted_roi = (
        cv2.cvtColor(out_rgb, cv2.COLOR_RGB2BGR) if color_order == "BGR" else out_rgb
    )
    canvas[y0:y1, x0:x1] = _soft_blend(roi, inpainted_roi, mask)


class HybridInpainter:
    """Inpainter combining <2ms solid-bubble fills with LaMa/OpenCV-TELEA textured recovery."""

    def __init__(
        self,
        vram_manager: VramBudgetManager | None = None,
        config: WorkerConfig | None = None,
        use_cuda: bool | None = None,
        color_order: Literal["RGB", "BGR"] = "RGB",
        session_factory: Callable[[Path, bool], Any] | None = None,
        flux_adapter: FluxFillInpaintAdapter | None = None,
    ) -> None:
        self.config = config or WorkerConfig.from_env()
        self.vram_manager = vram_manager or VramBudgetManager(low_vram_mode=self.config.low_vram_mode)
        self.use_cuda = self.config.use_cuda if use_cuda is None else use_cuda
        self.color_order = color_order
        self.model_path = self.config.models_cache_dir / "lama.onnx"
        self._session_factory = session_factory or _create_lama_session
        self.flux_adapter = flux_adapter or FluxFillInpaintAdapter()
        self.last_execution_provider: str = "CPUExecutionProvider"

    def _create_engine(self) -> _InpaintEngine:
        return _InpaintEngine(
            model_path=self.model_path,
            use_cuda=self.use_cuda,
            session_factory=self._session_factory,
        )

    @trace_step(service_name="Wbtoon.AiWorker")
    def inpaint(
        self,
        image: np.ndarray,
        blocks: Sequence[TextBlock | TranslatedBlockInput],
        model_id: str = "lama-manga",
        trace: TraceCollector | None = None,
    ) -> np.ndarray:
        """Erase source text across solid bubbles, FLUX.1-Fill ultra tier, or LaMa/TELEA."""
        if image.ndim != 3 or image.shape[2] < 3:
            raise ValueError(f"Expected HxWx3 image, got shape {image.shape}")

        canvas = np.ascontiguousarray(image[:, :, :3], dtype=np.uint8).copy()
        if not blocks:
            return canvas

        geoms = [_extract_block_geom(b) for b in blocks]
        solid_geoms = [g for g in geoms if g.is_solid_bubble]
        textured_geoms = [g for g in geoms if not g.is_solid_bubble]

        with self.vram_manager.stage_session(STAGE_NAME, loader=self._create_engine) as engine:
            # Fast solid-bubble path: never touches ONNX/GPU models.
            for geom in solid_geoms:
                _inpaint_solid_bubble(canvas, geom, color_order=self.color_order)

            if not textured_geoms:
                self.last_execution_provider = "CPUExecutionProvider"
                return canvas

            use_flux = "flux" in (model_id or "").lower() and self.flux_adapter.is_configured()
            remaining_textured: list[_BlockGeom] = []
            if use_flux:
                for geom in textured_geoms:
                    if not _try_inpaint_geom_flux(canvas, geom, self.flux_adapter, self.color_order, trace):
                        remaining_textured.append(geom)
                if not remaining_textured:
                    self.last_execution_provider = "FLUX.1-FillRemote"
                    return canvas
            else:
                remaining_textured = textured_geoms

            lama_session = engine.get_onnx_session()
            if lama_session is not None:
                self.last_execution_provider = engine.execution_provider
                for geom in remaining_textured:
                    _inpaint_textured_lama(canvas, geom, lama_session, color_order=self.color_order)
            else:
                self.last_execution_provider = "CPUExecutionProvider"
                for geom in remaining_textured:
                    _inpaint_textured_telea(canvas, geom, color_order=self.color_order)

        return canvas


def _try_inpaint_geom_flux(
    canvas: np.ndarray,
    geom: _BlockGeom,
    flux_adapter: FluxFillInpaintAdapter,
    color_order: Literal["RGB", "BGR"],
    trace: TraceCollector | None,
) -> bool:
    img_h, img_w = canvas.shape[:2]
    bx, by, bw, bh = _clamp_rect(*geom.bbox, img_w, img_h)
    if bw <= 0 or bh <= 0:
        return True
    pad = max(12, min(40, int(max(bw, bh) * 0.2)))
    x0, y0, rw, rh = _clamp_rect(bx - pad, by - pad, bw + 2 * pad, bh + 2 * pad, img_w, img_h)
    roi = canvas[y0 : y0 + rh, x0 : x0 + rw]
    mask = np.zeros((rh, rw), dtype=np.uint8)
    cv2.rectangle(mask, (bx - x0, by - y0), (bx - x0 + bw, by - y0 + bh), 255, thickness=-1)
    repaired = flux_adapter.try_inpaint_roi(roi, mask, color_order=color_order, trace=trace)
    if repaired is None:
        return False
    canvas[y0 : y0 + rh, x0 : x0 + rw] = repaired
    return True
