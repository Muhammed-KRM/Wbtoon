"""End-to-end pipeline orchestrator coordinating analyze and render stages."""

from __future__ import annotations

import base64
import binascii
import io
import threading
import time
from collections import OrderedDict, defaultdict
from collections.abc import Sequence

import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image, UnidentifiedImageError

from wbtoon_ai.config import WorkerConfig
from wbtoon_ai.core.tracer import TraceCollector, trace_step
from wbtoon_ai.core.vram_manager import VramBudgetManager, get_vram_used_mb
from wbtoon_ai.pipeline.detector import TextDetector
from wbtoon_ai.pipeline.inpainter import HybridInpainter
from wbtoon_ai.pipeline.ocr_router import (
    OcrRouter,
    is_art_logo_or_untranslatable_sfx,
    is_watermark_or_url_text,
)
from wbtoon_ai.pipeline.stitcher import SmartStitcher, slice_back_to_pages
from wbtoon_ai.pipeline.style_analyzer import StyleAnalyzer
from wbtoon_ai.pipeline.typesetter import TurkishTypesetter
from wbtoon_ai.schemas import (
    AnalyzeRequest,
    AnalyzeResponse,
    Point2D,
    RenderedPageDto,
    RenderRequest,
    RenderResponse,
    SliceMapEntry,
    StageMetrics,
    TextBlock,
    TextLayerDto,
    TranslatedBlockInput,
)


def decode_base64_image(encoded: str) -> np.ndarray:
    """Decode a base64 (or data-URI) image string into an HxWx3 RGB uint8 array."""
    payload = encoded.strip()
    if not payload:
        raise ValueError("Empty base64 image string.")
    if payload.startswith("data:") and "," in payload:
        payload = payload.split(",", 1)[1]
    try:
        raw = base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError(f"Invalid base64 image payload: {exc}") from exc

    try:
        with Image.open(io.BytesIO(raw)) as pil_img:
            rgb = pil_img.convert("RGB")
            return np.ascontiguousarray(np.array(rgb, dtype=np.uint8))
    except (UnidentifiedImageError, OSError) as exc:
        raise ValueError(f"Unable to decode image bytes: {exc}") from exc


_ANALYZE_MAX_WIDTH = 960
_DEAD_ZONE_STD_THRESHOLD = 5.5
_WEBP_MAX_DIMENSION = 16383


def encode_png_base64(image_rgb: np.ndarray) -> str:
    """Encode an HxWx3 RGB uint8 numpy array to a fast PNG base64 string."""
    pil_img = Image.fromarray(np.ascontiguousarray(image_rgb[:, :, :3], dtype=np.uint8), mode="RGB")
    buf = io.BytesIO()
    pil_img.save(buf, format="PNG", compress_level=1)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def encode_rendered_base64(image_rgb: np.ndarray) -> str:
    """Encode rendered page as compact WebP (q=92) when within WebP limits, else fast PNG."""
    h, w = image_rgb.shape[:2]
    pil_img = Image.fromarray(np.ascontiguousarray(image_rgb[:, :, :3], dtype=np.uint8), mode="RGB")
    buf = io.BytesIO()
    if max(h, w) <= _WEBP_MAX_DIMENSION:
        try:
            pil_img.save(buf, format="WEBP", quality=92, method=2)
            return base64.b64encode(buf.getvalue()).decode("ascii")
        except Exception:
            buf = io.BytesIO()
    pil_img.save(buf, format="PNG", compress_level=1)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _is_dead_zone_segment(img: np.ndarray) -> bool:
    """Return True if segment is a uniform empty scroll gutter with no text."""
    sample = img[::8, ::8] if img.shape[0] >= 32 and img.shape[1] >= 32 else img
    return float(np.std(sample)) < _DEAD_ZONE_STD_THRESHOLD


def _scale_block_coords(block: TextBlock, inv_scale: float, max_w: int, max_h: int) -> TextBlock:
    """Scale a TextBlock from analysis resolution back to exact native segment coordinates."""
    if abs(inv_scale - 1.0) < 1e-4:
        return block

    def _s_box(b: tuple[int, int, int, int]) -> tuple[int, int, int, int]:
        x = max(0, min(max_w - 1, round(b[0] * inv_scale)))
        y = max(0, min(max_h - 1, round(b[1] * inv_scale)))
        w = max(1, min(max_w - x, round(b[2] * inv_scale)))
        h = max(1, min(max_h - y, round(b[3] * inv_scale)))
        return (x, y, w, h)

    scaled_poly = [
        Point2D(
            x=round(min(float(max_w), max(0.0, pt.x * inv_scale)), 1),
            y=round(min(float(max_h), max(0.0, pt.y * inv_scale)), 1),
        )
        for pt in block.polygon
    ]
    scaled_bbox = _s_box(block.bbox)
    scaled_mask = _s_box(block.bubble_mask_bbox) if block.bubble_mask_bbox is not None else None
    scaled_lines = [_s_box(lb) for lb in block.line_bboxes]
    scaled_font = (
        max(8.0, round(block.font_size_hint * inv_scale, 1))
        if block.font_size_hint is not None
        else None
    )
    return block.model_copy(
        update={
            "polygon": scaled_poly,
            "bbox": scaled_bbox,
            "bubble_mask_bbox": scaled_mask,
            "line_bboxes": scaled_lines,
            "font_size_hint": scaled_font,
        }
    )


class _SessionFrameCache:
    """Bounded in-memory cache of decoded/stitched segments keyed by trace_id (TTL 10 min)."""

    def __init__(self, max_entries: int = 4, ttl_sec: float = 600.0) -> None:
        self._max_entries = max_entries
        self._ttl_sec = ttl_sec
        self._lock = threading.Lock()
        self._store: OrderedDict[str, tuple[float, list[np.ndarray], list[SliceMapEntry]]] = OrderedDict()

    def put(self, trace_id: str, seg_images: list[np.ndarray], slice_map: list[SliceMapEntry]) -> None:
        if not trace_id:
            return
        now = time.monotonic()
        with self._lock:
            self._evict_locked(now)
            self._store[trace_id] = (now, seg_images, slice_map)
            self._store.move_to_end(trace_id)
            while len(self._store) > self._max_entries:
                self._store.popitem(last=False)

    def get(self, trace_id: str) -> tuple[list[np.ndarray], list[SliceMapEntry]] | None:
        if not trace_id:
            return None
        now = time.monotonic()
        with self._lock:
            self._evict_locked(now)
            entry = self._store.get(trace_id)
            if entry is None:
                return None
            self._store.move_to_end(trace_id)
            return entry[1], entry[2]

    def _evict_locked(self, now: float) -> None:
        expired = [k for k, (ts, _, _) in self._store.items() if (now - ts) > self._ttl_sec]
        for k in expired:
            self._store.pop(k, None)


def _resolve_onnx_provider(use_cuda: bool) -> str:
    if use_cuda and "CUDAExecutionProvider" in ort.get_available_providers():
        return "CUDAExecutionProvider"
    return "CPUExecutionProvider"


def _find_slice_entry_for_block(
    seg_index: int,
    bbox: Sequence[int],
    slice_map: Sequence[SliceMapEntry],
) -> SliceMapEntry | None:
    """Find the ``SliceMapEntry`` matching a segment-space bounding box."""
    candidates = [entry for entry in slice_map if entry.segment_index == seg_index]
    if not candidates:
        return None
    if len(candidates) == 1:
        return candidates[0]

    by = int(bbox[1])
    bh = max(1, int(bbox[3]))
    cy = by + bh / 2.0

    for entry in candidates:
        if entry.segment_y_start <= cy <= entry.segment_y_end:
            return entry

    def _overlap(entry: SliceMapEntry) -> tuple[int, float]:
        ov = min(by + bh, entry.segment_y_end) - max(by, entry.segment_y_start)
        dist = abs(cy - (entry.segment_y_start + entry.segment_y_end) / 2.0)
        return ov, -dist

    return max(candidates, key=_overlap)


def _map_layer_to_page(
    layer: TextLayerDto,
    seg_index: int,
    slice_map: Sequence[SliceMapEntry],
) -> tuple[int, TextLayerDto]:
    """Map a segment-coordinate ``TextLayerDto`` back into original page coordinates."""
    entry = _find_slice_entry_for_block(seg_index, layer.bbox, slice_map)
    if entry is None:
        return 0, layer

    bx, by, bw, bh = (int(v) for v in layer.bbox[:4])
    scale = entry.scale_factor if entry.scale_factor > 0 else 1.0

    page_x = round(bx / scale)
    page_w = max(1, round(bw / scale))
    page_y = entry.source_y_start + round((by - entry.segment_y_start) / scale)
    page_h = max(1, round(bh / scale))

    page_x = max(0, min(entry.original_width - 1, page_x))
    page_y = max(0, min(entry.original_height - 1, page_y))
    page_w = max(1, min(entry.original_width - page_x, page_w))
    page_h = max(1, min(entry.original_height - page_y, page_h))

    mapped_font_size = max(1, round(layer.font_size / scale))
    return entry.source_page_index, layer.model_copy(
        update={
            "bbox": [page_x, page_y, page_w, page_h],
            "font_size": mapped_font_size,
        }
    )


class PipelineOrchestrator:
    """Coordinates stitching, detection, OCR, hybrid inpainting, typesetting, and slicing."""

    def __init__(
        self,
        config: WorkerConfig | None = None,
        vram_manager: VramBudgetManager | None = None,
        stitcher: SmartStitcher | None = None,
        detector: TextDetector | None = None,
        ocr_router: OcrRouter | None = None,
        inpainter: HybridInpainter | None = None,
        typesetter: TurkishTypesetter | None = None,
        style_analyzer: StyleAnalyzer | None = None,
    ) -> None:
        self.config = config or WorkerConfig.from_env()
        self.vram_manager = vram_manager or VramBudgetManager(
            low_vram_mode=self.config.low_vram_mode
        )
        self.stitcher = stitcher or SmartStitcher(
            max_segment_height=self.config.max_segment_height,
            gutter_std_threshold=self.config.gutter_std_threshold,
            gutter_search_radius=self.config.gutter_search_radius,
        )
        self.detector = detector or TextDetector(
            vram_manager=self.vram_manager,
            use_cuda=self.config.use_cuda,
            color_order="RGB",
        )
        self.ocr_router = ocr_router or OcrRouter(
            vram_manager=self.vram_manager,
            use_cuda=self.config.use_cuda,
            color_order="RGB",
        )
        self.inpainter = inpainter or HybridInpainter(
            vram_manager=self.vram_manager,
            config=self.config,
            use_cuda=self.config.use_cuda,
            color_order="RGB",
        )
        self.typesetter = typesetter or TurkishTypesetter(color_order="RGB")
        self.style_analyzer = style_analyzer or StyleAnalyzer(color_order="RGB")
        self._session_cache = _SessionFrameCache()

    @trace_step(service_name="Wbtoon.AiWorker")
    def _decode_pages(
        self,
        pages_base64: Sequence[str],
        trace: TraceCollector | None = None,
    ) -> list[np.ndarray]:
        if not pages_base64:
            raise ValueError("pages_base64 must contain at least one page image.")
        return [decode_base64_image(item) for item in pages_base64]

    @trace_step(service_name="Wbtoon.AiWorker")
    def analyze(self, request: AnalyzeRequest) -> AnalyzeResponse:
        """Stitch strips, detect text/bubble metadata, recognize OCR text, and collect traces."""
        trace = TraceCollector()
        metrics: list[StageMetrics] = []

        with trace.scope():
            pages = self._decode_pages(request.pages_base64, trace=trace)

            t0 = time.perf_counter()
            seg_images, segments, slice_map = self.stitcher.stitch_and_split(pages, trace=trace)
            self._session_cache.put(request.trace_id, seg_images, slice_map)
            metrics.append(
                StageMetrics(
                    stage_name="stitch",
                    duration_ms=round((time.perf_counter() - t0) * 1000.0, 3),
                    vram_used_mb=get_vram_used_mb(),
                    items_processed=len(pages),
                    execution_provider="CPUExecutionProvider",
                )
            )

            # Dual-scale vision: analyze at <= 960px width (DBNet/PP-OCRv4 sweet spot)
            # and skip uniform dead-zone gutters, then map coordinates back to 100% native size.
            analyze_views: list[tuple[np.ndarray, float, int, int]] = []
            for seg_img in seg_images:
                sh, sw = seg_img.shape[:2]
                if sw > _ANALYZE_MAX_WIDTH:
                    scale = _ANALYZE_MAX_WIDTH / float(sw)
                    new_h = max(1, round(sh * scale))
                    small = cv2.resize(seg_img, (_ANALYZE_MAX_WIDTH, new_h), interpolation=cv2.INTER_AREA)
                    analyze_views.append((small, 1.0 / scale, sw, sh))
                else:
                    analyze_views.append((seg_img, 1.0, sw, sh))

            # Run detection across all active segments before loading OCR to avoid VRAM thrashing.
            t_det = time.perf_counter()
            detected_per_segment: list[list[TextBlock]] = []
            total_detected = 0
            allow_dead_zone_skip = len(segments) > 1
            for seg_meta, (work_img, _inv_s, _sw, _sh) in zip(segments, analyze_views, strict=True):
                if allow_dead_zone_skip and _is_dead_zone_segment(work_img):
                    detected_per_segment.append([])
                    continue
                blocks = self.detector.detect(
                    work_img,
                    segment_index=seg_meta.segment_index,
                    trace=trace,
                )
                detected_per_segment.append(blocks)
                total_detected += len(blocks)
            metrics.append(
                StageMetrics(
                    stage_name="detector",
                    duration_ms=round((time.perf_counter() - t_det) * 1000.0, 3),
                    vram_used_mb=get_vram_used_mb(),
                    items_processed=total_detected,
                    execution_provider=_resolve_onnx_provider(self.detector.use_cuda),
                )
            )

            t_ocr = time.perf_counter()
            all_blocks: list[TextBlock] = []
            skipped_watermarks = 0
            global_order = 0
            for (work_img, inv_scale, orig_sw, orig_sh), seg_blocks in zip(
                analyze_views, detected_per_segment, strict=True
            ):
                if not seg_blocks:
                    continue
                recognized = self.ocr_router.recognize(
                    work_img,
                    seg_blocks,
                    lang_hint=request.source_lang,
                    model_id=request.ocr_model,
                    trace=trace,
                )
                styled = self.style_analyzer.analyze_blocks(work_img, recognized, trace=trace)
                for block in styled:
                    if is_watermark_or_url_text(block.text, block.bbox, block.line_count):
                        skipped_watermarks += 1
                        continue
                    if is_art_logo_or_untranslatable_sfx(
                        block.text,
                        block.confidence,
                        block.is_solid_bubble,
                        block.bg_variance,
                    ):
                        continue
                    native_block = _scale_block_coords(block, inv_scale, orig_sw, orig_sh)
                    all_blocks.append(native_block.model_copy(update={"reading_order": global_order}))
                    global_order += 1
            metrics.append(
                StageMetrics(
                    stage_name="ocr",
                    duration_ms=round((time.perf_counter() - t_ocr) * 1000.0, 3),
                    vram_used_mb=get_vram_used_mb(),
                    items_processed=len(all_blocks),
                    execution_provider=_resolve_onnx_provider(self.ocr_router.use_cuda),
                )
            )

        return AnalyzeResponse(
            trace_id=request.trace_id,
            normalized_width=segments[0].width if segments else 1,
            total_height=sum(s.height for s in segments) if segments else 1,
            segments=segments,
            slice_map=slice_map,
            blocks=all_blocks,
            steps=trace.steps,
            metrics=metrics,
        )

    @trace_step(service_name="Wbtoon.AiWorker")
    def _resolve_render_segments(
        self,
        request: RenderRequest,
        trace: TraceCollector | None = None,
    ) -> tuple[list[np.ndarray], list[SliceMapEntry], bool]:
        """Return cached native segments for trace_id when available, else decode & stitch."""
        cached = self._session_cache.get(request.trace_id)
        if cached is not None:
            seg_images, cached_slice_map = cached
            active_slice_map = list(request.slice_map) if request.slice_map else cached_slice_map
            return seg_images, active_slice_map, True
        pages = self._decode_pages(request.pages_base64, trace=trace)
        seg_images, _, computed_slice_map = self.stitcher.stitch_and_split(pages, trace=trace)
        active_slice_map = list(request.slice_map) if request.slice_map else computed_slice_map
        return seg_images, active_slice_map, False

    @trace_step(service_name="Wbtoon.AiWorker")
    def render(self, request: RenderRequest) -> RenderResponse:
        """Re-stitch pages, inpaint source text, typeset Turkish text, and slice back."""
        trace = TraceCollector()
        metrics: list[StageMetrics] = []

        with trace.scope():
            t_stitch = time.perf_counter()
            seg_images, active_slice_map, from_cache = self._resolve_render_segments(request, trace=trace)
            metrics.append(
                StageMetrics(
                    stage_name="stitch",
                    duration_ms=0.0 if from_cache else round((time.perf_counter() - t_stitch) * 1000.0, 3),
                    vram_used_mb=get_vram_used_mb(),
                    items_processed=len(seg_images),
                    execution_provider="MemoryCache" if from_cache else "CPUExecutionProvider",
                )
            )

            blocks_by_seg: dict[int, list[TranslatedBlockInput]] = defaultdict(list)
            for blk in request.translated_blocks:
                blocks_by_seg[blk.segment_index].append(blk)

            t_inp = time.perf_counter()
            clean_segments: list[np.ndarray] = []
            for seg_idx, seg_img in enumerate(seg_images):
                seg_blocks = blocks_by_seg.get(seg_idx, [])
                clean_seg = self.inpainter.inpaint(
                    seg_img, seg_blocks, model_id=request.inpaint_model, trace=trace
                )
                clean_segments.append(clean_seg)
            metrics.append(
                StageMetrics(
                    stage_name="inpaint",
                    duration_ms=round((time.perf_counter() - t_inp) * 1000.0, 3),
                    vram_used_mb=get_vram_used_mb(),
                    items_processed=len(request.translated_blocks),
                    execution_provider=self.inpainter.last_execution_provider,
                )
            )

            t_typ = time.perf_counter()
            typeset_segments: list[np.ndarray] = []
            layers_by_page: dict[int, list[TextLayerDto]] = defaultdict(list)
            total_layers = 0
            for seg_idx, clean_seg in enumerate(clean_segments):
                seg_blocks = blocks_by_seg.get(seg_idx, [])
                out_seg, seg_layers = self.typesetter.typeset(clean_seg, seg_blocks, trace=trace)
                typeset_segments.append(out_seg)
                for layer in seg_layers:
                    page_idx, mapped_layer = _map_layer_to_page(layer, seg_idx, active_slice_map)
                    layers_by_page[page_idx].append(mapped_layer)
                    total_layers += 1
            metrics.append(
                StageMetrics(
                    stage_name="typeset",
                    duration_ms=round((time.perf_counter() - t_typ) * 1000.0, 3),
                    vram_used_mb=get_vram_used_mb(),
                    items_processed=total_layers,
                    execution_provider="CPUExecutionProvider",
                )
            )

            rendered_pages = slice_back_to_pages(typeset_segments, active_slice_map)
            page_dtos: list[RenderedPageDto] = []
            for page_idx, page_rgb in enumerate(rendered_pages):
                h, w = page_rgb.shape[:2]
                page_dtos.append(
                    RenderedPageDto(
                        page_index=page_idx,
                        width=int(w),
                        height=int(h),
                        image_base64=encode_rendered_base64(page_rgb),
                        text_layers=layers_by_page.get(page_idx, []),
                    )
                )

        return RenderResponse(
            trace_id=request.trace_id,
            pages=page_dtos,
            steps=trace.steps,
            metrics=metrics,
        )
