"""Unit tests for the FLUX.1-Fill adapter and safe fallback into LaMa/TELEA."""

from __future__ import annotations

import base64
import io

import numpy as np
from PIL import Image

from wbtoon_ai.core.vram_manager import VramBudgetManager
from wbtoon_ai.pipeline.flux_inpainter import FluxFillInpaintAdapter
from wbtoon_ai.pipeline.inpainter import HybridInpainter
from wbtoon_ai.schemas import Point2D, TranslatedBlockInput


def _make_b64_solid(w: int, h: int, color: tuple[int, int, int]) -> str:
    arr = np.full((h, w, 3), color, dtype=np.uint8)
    buf = io.BytesIO()
    Image.fromarray(arr, mode="RGB").save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _sample_textured_block() -> TranslatedBlockInput:
    return TranslatedBlockInput(
        block_id="sfx_flux_1",
        segment_index=0,
        bbox=[30, 30, 60, 30],
        polygon=[Point2D(x=30, y=30), Point2D(x=90, y=30), Point2D(x=90, y=60), Point2D(x=30, y=60)],
        bg_rgb=[120, 90, 60],
        is_solid_bubble=False,
        source_text="CLANG!",
        translated_text="ÇIN!",
    )


def test_flux_adapter_uses_remote_endpoint_when_configured() -> None:
    calls: list[str] = []

    def _fake_sender(url: str, payload: dict, api_key: str) -> dict:
        calls.append(url)
        assert payload["model"] == "flux.1-fill"
        return {"image_base64": _make_b64_solid(120, 120, (42, 180, 99))}

    adapter = FluxFillInpaintAdapter(
        endpoint_url="https://modal.example.com/flux-fill",
        api_key="test-key",
        http_sender=_fake_sender,
    )
    inpainter = HybridInpainter(
        vram_manager=VramBudgetManager(low_vram_mode=True),
        use_cuda=False,
        flux_adapter=adapter,
    )

    canvas = np.zeros((120, 120, 3), dtype=np.uint8)
    out = inpainter.inpaint(canvas, [_sample_textured_block()], model_id="flux.1-fill")
    assert len(calls) == 1
    assert inpainter.last_execution_provider == "FLUX.1-FillRemote"
    assert tuple(int(c) for c in out[45, 50]) == (42, 180, 99)


def test_flux_adapter_falls_back_to_telea_or_lama_when_unconfigured() -> None:
    adapter = FluxFillInpaintAdapter(endpoint_url="")
    inpainter = HybridInpainter(
        vram_manager=VramBudgetManager(low_vram_mode=True),
        use_cuda=False,
        flux_adapter=adapter,
    )

    canvas = np.full((120, 120, 3), 200, dtype=np.uint8)
    out = inpainter.inpaint(canvas, [_sample_textured_block()], model_id="flux.1-fill")
    assert out.shape == (120, 120, 3)
    assert inpainter.last_execution_provider == "CPUExecutionProvider"
