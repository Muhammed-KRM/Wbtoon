"""End-to-end FastAPI TestClient tests for /health, /v1/analyze, and /v1/render."""

from __future__ import annotations

import base64
import io
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

from wbtoon_ai.config import WorkerConfig
from wbtoon_ai.pipeline.orchestrator import PipelineOrchestrator, decode_base64_image
from wbtoon_ai.server import create_app


def _load_test_font(size: int = 38) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for candidate in (
        Path("C:/Windows/Fonts/arial.ttf"),
        Path("C:/Windows/Fonts/segoeui.ttf"),
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
    ):
        if candidate.is_file():
            return ImageFont.truetype(str(candidate), size)
    return ImageFont.load_default(size=size)


def _encode_pil_png(img: Image.Image) -> str:
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _make_two_synthetic_strips() -> tuple[str, str]:
    """Create 2 synthetic webtoon strips with clear solid speech bubbles."""
    font = _load_test_font(size=36)

    strip1 = Image.new("RGB", (700, 420), (225, 230, 238))
    d1 = ImageDraw.Draw(strip1)
    d1.rounded_rectangle(
        (60, 70, 640, 240),
        radius=35,
        fill=(255, 255, 255),
        outline=(0, 0, 0),
        width=4,
    )
    d1.text((135, 130), "WATCH OUT!", fill=(0, 0, 0), font=font)

    strip2 = Image.new("RGB", (700, 420), (210, 215, 225))
    d2 = ImageDraw.Draw(strip2)
    d2.rounded_rectangle(
        (70, 120, 630, 290),
        radius=35,
        fill=(255, 255, 255),
        outline=(0, 0, 0),
        width=4,
    )
    d2.text((140, 180), "RUN AWAY!", fill=(0, 0, 0), font=font)

    return _encode_pil_png(strip1), _encode_pil_png(strip2)


def test_health_analyze_and_render_round_trip(tmp_path: Path) -> None:
    """Full /health -> /v1/analyze -> /v1/render round-trip with Turkish typesetting."""
    cfg = WorkerConfig(models_cache_dir=tmp_path, low_vram_mode=True, use_cuda=False)
    orch = PipelineOrchestrator(config=cfg)
    app = create_app(orchestrator=orch, config=cfg)

    strip1_b64, strip2_b64 = _make_two_synthetic_strips()

    with TestClient(app) as client:
        health_resp = client.get("/health")
        assert health_resp.status_code == 200
        health_data = health_resp.json()
        assert health_data["status"] == "ok"

        analyze_resp = client.post(
            "/v1/analyze",
            json={
                "trace_id": "trace-e2e-001",
                "pages_base64": [strip1_b64, strip2_b64],
                "source_lang": "en",
                "detect_model": "yolo26+ctd",
                "ocr_model": "paddleocr-vl-1.6",
            },
        )
        assert analyze_resp.status_code == 200
        analyze_data = analyze_resp.json()
        assert analyze_data["trace_id"] == "trace-e2e-001"
        assert len(analyze_data["segments"]) >= 1
        assert len(analyze_data["slice_map"]) >= 2
        assert len(analyze_data["blocks"]) >= 2
        assert len(analyze_data["steps"]) >= 3
        assert {m["stage_name"] for m in analyze_data["metrics"]} >= {
            "stitch",
            "detector",
            "ocr",
        }

        translations = [
            "Şu ağacın arkasındaki mağaraya dikkatli girmeliyiz!",
            "Çabuk buradan uzaklaşmalıyız!",
        ]
        translated_blocks = []
        for idx, blk in enumerate(analyze_data["blocks"]):
            tr_text = translations[idx % len(translations)]
            translated_blocks.append(
                {
                    "block_id": blk["id"],
                    "segment_index": blk["segment_index"],
                    "bbox": list(blk["bbox"]),
                    "polygon": blk["polygon"],
                    "bg_rgb": list(blk["bg_rgb"]),
                    "is_solid_bubble": blk["is_solid_bubble"],
                    "source_text": blk["text"],
                    "translated_text": tr_text,
                }
            )

        render_resp = client.post(
            "/v1/render",
            json={
                "trace_id": "trace-e2e-001",
                "pages_base64": [strip1_b64, strip2_b64],
                "slice_map": analyze_data["slice_map"],
                "translated_blocks": translated_blocks,
                "inpaint_model": "lama-manga",
            },
        )
        assert render_resp.status_code == 200
        render_data = render_resp.json()
        assert render_data["trace_id"] == "trace-e2e-001"
        assert len(render_data["pages"]) == 2
        assert len(render_data["steps"]) >= 3
        assert {m["stage_name"] for m in render_data["metrics"]} >= {
            "stitch",
            "inpaint",
            "typeset",
        }

        total_layers = 0
        for expected_idx, page in enumerate(render_data["pages"]):
            assert page["page_index"] == expected_idx
            assert page["width"] == 700
            assert page["height"] == 420
            decoded = decode_base64_image(page["image_base64"])
            assert isinstance(decoded, np.ndarray)
            assert decoded.shape == (420, 700, 3)
            total_layers += len(page["text_layers"])
            for layer in page["text_layers"]:
                assert layer["font_size"] >= 6
                assert layer["text_color_hex"] in ("#111111", "#FFFFFF")
                assert len(layer["bbox"]) == 4

        assert total_layers == len(translated_blocks)


def test_analyze_rejects_empty_pages(tmp_path: Path) -> None:
    """Empty pages_base64 payload returns HTTP 400."""
    cfg = WorkerConfig(models_cache_dir=tmp_path, low_vram_mode=True, use_cuda=False)
    app = create_app(orchestrator=PipelineOrchestrator(config=cfg), config=cfg)
    with TestClient(app) as client:
        resp = client.post(
            "/v1/analyze",
            json={"trace_id": "trace-empty", "pages_base64": []},
        )
        assert resp.status_code == 400
