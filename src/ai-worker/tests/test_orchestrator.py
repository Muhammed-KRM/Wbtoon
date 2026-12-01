"""Unit tests for PipelineOrchestrator and watermark/URL protection filtering."""

from __future__ import annotations

import base64
import io

import numpy as np
from PIL import Image

from wbtoon_ai.config import WorkerConfig
from wbtoon_ai.pipeline.ocr_router import is_watermark_or_url_text
from wbtoon_ai.pipeline.orchestrator import PipelineOrchestrator
from wbtoon_ai.schemas import AnalyzeRequest, Point2D, TextBlock


class _StubDetector:
    use_cuda = False

    def __init__(self, blocks: list[TextBlock]) -> None:
        self._blocks = blocks

    def detect(self, image, segment_index: int = 0, trace=None) -> list[TextBlock]:
        return [b.model_copy(update={"segment_index": segment_index}) for b in self._blocks]


class _StubOcrRouter:
    use_cuda = False

    def __init__(self, texts_by_id: dict[str, str]) -> None:
        self._texts = texts_by_id

    def recognize(
        self,
        image,
        regions: list[TextBlock],
        lang_hint: str = "auto",
        model_id: str = "",
        trace=None,
    ):
        out: list[TextBlock] = []
        for region in regions:
            out.append(
                region.model_copy(
                    update={
                        "text": self._texts.get(region.id, ""),
                        "confidence": 0.96,
                    }
                )
            )
        return out


def _blank_png_b64(width: int = 200, height: int = 300) -> str:
    arr = np.full((height, width, 3), 255, dtype=np.uint8)
    buf = io.BytesIO()
    Image.fromarray(arr, mode="RGB").save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _rect_poly(x: int, y: int, w: int, h: int) -> list[Point2D]:
    return [
        Point2D(x=float(x), y=float(y)),
        Point2D(x=float(x + w), y=float(y)),
        Point2D(x=float(x + w), y=float(y + h)),
        Point2D(x=float(x), y=float(y + h)),
    ]


def test_is_watermark_or_url_text_filters_scanlation_watermarks_and_urls() -> None:
    assert is_watermark_or_url_text("ASURASCANS.COM") is True
    assert is_watermark_or_url_text("ASURASCAMSCOM") is True
    assert is_watermark_or_url_text("https://asurascans.com/chapter/1") is True
    assert is_watermark_or_url_text("discord.gg/wbtoon") is True


def test_is_watermark_or_url_text_preserves_dialogue_bubbles() -> None:
    assert is_watermark_or_url_text("OLD MAN,", line_count=1) is False
    assert is_watermark_or_url_text("IF YOU RETURN WITH, SAY, AN ARM CUT OFF,", line_count=2) is False
    assert is_watermark_or_url_text("ASURASCANS READERS WELCOME TO THE SECT TODAY", line_count=3) is False


def test_orchestrator_analyze_drops_watermark_blocks_and_reindexes_reading_order() -> None:
    stub_blocks = [
        TextBlock(
            id="b_wm",
            segment_index=0,
            bbox=(10, 260, 120, 22),
            polygon=_rect_poly(10, 260, 120, 22),
            line_count=1,
            bg_variance=420.0,
        ),
        TextBlock(
            id="b_dlg1",
            segment_index=0,
            bbox=(30, 20, 140, 40),
            polygon=_rect_poly(30, 20, 140, 40),
            line_count=1,
            bg_variance=2.0,
        ),
        TextBlock(
            id="b_dlg2",
            segment_index=0,
            bbox=(30, 80, 150, 50),
            polygon=_rect_poly(30, 80, 150, 50),
            line_count=2,
            bg_variance=3.0,
        ),
    ]
    orchestrator = PipelineOrchestrator(
        config=WorkerConfig(use_cuda=False, low_vram_mode=True),
        detector=_StubDetector(stub_blocks),
        ocr_router=_StubOcrRouter(
            {
                "b_wm": "ASURASCAMSCOM",
                "b_dlg1": "OLD MAN,",
                "b_dlg2": "IF YOU RETURN WITH, SAY, AN ARM CUT OFF,",
            }
        ),
    )

    resp = orchestrator.analyze(
        AnalyzeRequest(
            trace_id="test-trace-wm",
            pages_base64=[_blank_png_b64()],
            source_lang="en",
            ocr_model="paddleocr-vl-1.6",
        )
    )

    assert len(resp.blocks) == 2
    assert [b.id for b in resp.blocks] == ["b_dlg1", "b_dlg2"]
    assert [b.reading_order for b in resp.blocks] == [0, 1]
