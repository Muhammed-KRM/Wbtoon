"""Pydantic v2 data contracts for the Wbtoon AI Worker pipeline and telemetry."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class Point2D(BaseModel):
    """2D pixel coordinate."""

    x: float
    y: float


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


class AnalyzeResponse(BaseModel):
    """Full pipeline analysis response for a chapter/batch of webtoon strips."""

    job_id: str
    normalized_width: int = Field(gt=0)
    total_height: int = Field(gt=0)
    segments: list[StitchedSegment] = Field(default_factory=list)
    slice_map: list[SliceMapEntry] = Field(default_factory=list)
    text_blocks: list[TextBlock] = Field(default_factory=list)
    stage_metrics: list[StageMetrics] = Field(default_factory=list)
    telemetry: list[FunctionStepTelemetry] = Field(default_factory=list)
