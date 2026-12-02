"""Pydantic v2 data contracts for the Wbtoon AI Worker pipeline and telemetry."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class Point2D(BaseModel):
    """2D pixel coordinate."""

    x: float
    y: float


class TextStyleAttributes(BaseModel):
    """Extracted or requested typography, color, stroke, and container style attributes."""

    container_type: Literal[
        "speech_bubble",
        "scream_jagged",
        "thought_whisper",
        "narration_box",
        "system_window",
        "free_text_or_sfx",
    ] = "speech_bubble"
    fg_rgb: tuple[int, int, int] = (17, 17, 17)
    has_gradient: bool = False
    gradient_end_rgb: tuple[int, int, int] | None = None
    stroke_rgb: tuple[int, int, int] | None = None
    stroke_width_px: int = Field(default=0, ge=0, le=16)
    font_weight: Literal["light", "regular", "bold", "black"] = "regular"
    is_italic: bool = False
    rotation_deg: float = Field(default=0.0, ge=-89.0, le=89.0)
    has_glow: bool = False
    glow_rgb: tuple[int, int, int] | None = None
    has_drop_shadow: bool = False
    style_archetype: str = "dialogue_sans"
    style_explicit: bool = False


class TextBlock(BaseModel):
    """Detected and recognized speech/SFX text region within a stitched segment."""

    id: str
    polygon: list[Point2D]
    bbox: tuple[int, int, int, int] = Field(
        description="Bounding box in segment coordinates as (x, y, width, height)."
    )
    bubble_mask_bbox: tuple[int, int, int, int] | None = Field(
        default=None,
        description="Expanded speech-bubble region (x, y, width, height) for inpainting.",
    )
    text: str = ""
    lang: str = "unknown"
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    reading_order: int = Field(default=0, ge=0)
    is_solid_bubble: bool = False
    bg_rgb: tuple[int, int, int] = (255, 255, 255)
    bg_variance: float = Field(default=0.0, ge=0.0)
    font_size_hint: float | None = Field(default=None, ge=1.0)
    segment_index: int = Field(default=0, ge=0)
    line_count: int = Field(default=1, ge=1)
    line_bboxes: list[tuple[int, int, int, int]] = Field(default_factory=list)
    style: TextStyleAttributes = Field(default_factory=TextStyleAttributes)


class SliceMapEntry(BaseModel):
    """Coordinate mapping between a stitched segment slice and its original input strip."""

    segment_index: int = Field(ge=0)
    source_page_index: int = Field(ge=0)
    source_y_start: int = Field(ge=0)
    source_y_end: int = Field(ge=0)
    segment_y_start: int = Field(ge=0)
    segment_y_end: int = Field(ge=0)
    scale_factor: float = Field(default=1.0, gt=0.0)
    original_width: int = Field(gt=0)
    original_height: int = Field(gt=0)


class StitchedSegment(BaseModel):
    """Metadata describing a smart-split vertical segment produced from stitched strips."""

    segment_index: int = Field(ge=0)
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    global_y_start: int = Field(ge=0)
    global_y_end: int = Field(ge=0)
    slice_entries: list[SliceMapEntry] = Field(default_factory=list)


class FunctionStepTelemetry(BaseModel):
    """Structured function-level telemetry event matching C# TraceStepPayload."""

    step_id: str
    service_name: str = "Wbtoon.AiWorker"
    class_name: str
    method_name: str
    input_summary: str = ""
    local_vars: dict[str, Any] = Field(default_factory=dict)
    duration_ms: float = Field(default=0.0, ge=0.0)
    vram_used_mb: float = Field(default=0.0, ge=0.0)
    status: Literal["Success", "Failed"] = "Success"
    error_message: str | None = None
    started_at_utc: datetime = Field(default_factory=lambda: datetime.now(UTC))


class StageMetrics(BaseModel):
    """Per-stage execution and VRAM metrics."""

    stage_name: str
    duration_ms: float = Field(ge=0.0)
    vram_used_mb: float = Field(ge=0.0)
    items_processed: int = Field(default=0, ge=0)
    execution_provider: str = "CPUExecutionProvider"


class AnalyzeRequest(BaseModel):
    """Input payload for full webtoon strip analysis (/v1/analyze)."""

    trace_id: str
    pages_base64: list[str]
    source_lang: str = "ko"
    detect_model: str = "yolo26+ctd"
    ocr_model: str = "paddleocr-vl-1.6"


class AnalyzeResponse(BaseModel):
    """Full pipeline analysis response for a chapter/batch of webtoon strips."""

    trace_id: str
    normalized_width: int = Field(default=1, gt=0)
    total_height: int = Field(default=1, gt=0)
    segments: list[StitchedSegment] = Field(default_factory=list)
    slice_map: list[SliceMapEntry] = Field(default_factory=list)
    blocks: list[TextBlock] = Field(default_factory=list)
    steps: list[FunctionStepTelemetry] = Field(default_factory=list)
    metrics: list[StageMetrics] = Field(default_factory=list)


class TranslatedBlockInput(BaseModel):
    """Translated text block payload passed into /v1/render."""

    block_id: str
    segment_index: int = Field(default=0, ge=0)
    bbox: list[int]
    polygon: list[Point2D] = Field(default_factory=list)
    bg_rgb: list[int] = Field(default_factory=lambda: [255, 255, 255])
    is_solid_bubble: bool = False
    source_text: str = ""
    translated_text: str = ""
    bubble_mask_bbox: list[int] | None = None
    font_size_hint: float | None = Field(default=None, ge=1.0)
    style: TextStyleAttributes | None = None
    style_hint: str | None = None


class TextLayerDto(BaseModel):
    """Editable/auditable typeset text overlay metadata mapped to page coordinates."""

    block_id: str
    bbox: list[int]
    source_text: str = ""
    translated_text: str
    font_size: int = Field(ge=1)
    text_color_hex: str
    font_family: str = "dialogue_sans"
    font_weight: str = "regular"
    is_italic: bool = False
    stroke_color_hex: str | None = None
    stroke_width: int = 0
    gradient_end_hex: str | None = None
    glow_color_hex: str | None = None
    rotation_deg: float = 0.0
    container_type: str = "speech_bubble"
    inpaint_tier: str = "solid_fill"


class RenderedPageDto(BaseModel):
    """Rendered output page image and associated typeset text layers."""

    page_index: int = Field(ge=0)
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    image_base64: str
    text_layers: list[TextLayerDto] = Field(default_factory=list)


class RenderRequest(BaseModel):
    """Input payload for inpainting, typesetting, and page reconstruction (/v1/render)."""

    trace_id: str
    pages_base64: list[str]
    slice_map: list[SliceMapEntry] = Field(default_factory=list)
    translated_blocks: list[TranslatedBlockInput] = Field(default_factory=list)
    inpaint_model: str = "lama-manga"


class RenderResponse(BaseModel):
    """Full pipeline render response containing reconstructed PNG pages and telemetry."""

    trace_id: str
    pages: list[RenderedPageDto] = Field(default_factory=list)
    steps: list[FunctionStepTelemetry] = Field(default_factory=list)
    metrics: list[StageMetrics] = Field(default_factory=list)
