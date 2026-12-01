"""End-to-end pipeline orchestrator coordinating analyze and render stages."""

from __future__ import annotations

import base64
import binascii
import io
import time
from collections import defaultdict
from collections.abc import Sequence

import numpy as np
import onnxruntime as ort
from PIL import Image, UnidentifiedImageError

from wbtoon_ai.config import WorkerConfig
from wbtoon_ai.core.tracer import TraceCollector, trace_step
from wbtoon_ai.core.vram_manager import VramBudgetManager, get_vram_used_mb
from wbtoon_ai.pipeline.detector import TextDetector
from wbtoon_ai.pipeline.inpainter import HybridInpainter
from wbtoon_ai.pipeline.ocr_router import OcrRouter, is_watermark_or_url_text
from wbtoon_ai.pipeline.stitcher import SmartStitcher, slice_back_to_pages
from wbtoon_ai.pipeline.style_analyzer import StyleAnalyzer
from wbtoon_ai.pipeline.typesetter import TurkishTypesetter
from wbtoon_ai.schemas import (
    AnalyzeRequest,
    AnalyzeResponse,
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


def encode_png_base64(image_rgb: np.ndarray) -> str:
    """Encode an HxWx3 RGB uint8 numpy array to a PNG base64 string."""
    pil_img = Image.fromarray(np.ascontiguousarray(image_rgb[:, :, :3], dtype=np.uint8), mode="RGB")
    buf = io.BytesIO()
    pil_img.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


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
            metrics.append(
                StageMetrics(
                    stage_name="stitch",
                    duration_ms=round((time.perf_counter() - t0) * 1000.0, 3),
                    vram_used_mb=get_vram_used_mb(),
                    items_processed=len(pages),
                    execution_provider="CPUExecutionProvider",
                )
            )

            # Run detection across all segments before loading OCR to avoid VRAM thrashing.
            t_det = time.perf_counter()
            detected_per_segment: list[list[TextBlock]] = []
            total_detected = 0
            for seg_meta, seg_img in zip(segments, seg_images, strict=True):
                blocks = self.detector.detect(
                    seg_img,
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
            for seg_img, seg_blocks in zip(seg_images, detected_per_segment, strict=True):
                if not seg_blocks:
                    continue
                recognized = self.ocr_router.recognize(
                    seg_img,
                    seg_blocks,
                    lang_hint=request.source_lang,
                    model_id=request.ocr_model,
                    trace=trace,
                )
                styled = self.style_analyzer.analyze_blocks(seg_img, recognized, trace=trace)
                for block in styled:
                    if is_watermark_or_url_text(block.text, block.bbox, block.line_count):
                        skipped_watermarks += 1
                        continue
                    all_blocks.append(block.model_copy(update={"reading_order": global_order}))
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
    def render(self, request: RenderRequest) -> RenderResponse:
        """Re-stitch pages, inpaint source text, typeset Turkish text, and slice back."""
        trace = TraceCollector()
        metrics: list[StageMetrics] = []

        with trace.scope():
            pages = self._decode_pages(request.pages_base64, trace=trace)

            t_stitch = time.perf_counter()
            seg_images, _, computed_slice_map = self.stitcher.stitch_and_split(pages, trace=trace)
            active_slice_map = list(request.slice_map) if request.slice_map else computed_slice_map
            metrics.append(
                StageMetrics(
                    stage_name="stitch",
                    duration_ms=round((time.perf_counter() - t_stitch) * 1000.0, 3),
                    vram_used_mb=get_vram_used_mb(),
                    items_processed=len(pages),
                    execution_provider="CPUExecutionProvider",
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
                        image_base64=encode_png_base64(page_rgb),
                        text_layers=layers_by_page.get(page_idx, []),
                    )
                )

        return RenderResponse(
            trace_id=request.trace_id,
            pages=page_dtos,
            steps=trace.steps,
            metrics=metrics,
        )
