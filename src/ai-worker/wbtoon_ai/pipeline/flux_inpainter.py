"""Optional FLUX.1-Fill remote/serverless ultra-inpainting adapter with safe LaMa fallback."""

from __future__ import annotations

import base64
import io
import json
import os
import urllib.request
from typing import Any, Literal

import cv2
import numpy as np
from PIL import Image

from wbtoon_ai.core.tracer import TraceCollector, trace_step


class FluxFillInpaintAdapter:
    """Calls a remote FLUX.1-Fill endpoint when configured; falls back cleanly on 4 GB GPUs."""

    def __init__(
        self,
        endpoint_url: str | None = None,
        api_key: str | None = None,
        timeout_sec: float = 20.0,
        http_sender: Any | None = None,
    ) -> None:
        self.endpoint_url = (endpoint_url or os.getenv("FLUX_FILL_API_URL", "")).strip()
        self.api_key = (api_key or os.getenv("FLUX_FILL_API_KEY", "")).strip()
        self.timeout_sec = timeout_sec
        self._http_sender = http_sender

    def is_configured(self) -> bool:
        return bool(self.endpoint_url)

    @trace_step(service_name="Wbtoon.AiWorker")
    def try_inpaint_roi(
        self,
        roi: np.ndarray,
        mask: np.ndarray,
        color_order: Literal["RGB", "BGR"] = "RGB",
        trace: TraceCollector | None = None,
    ) -> np.ndarray | None:
        """Send masked ROI to FLUX.1-Fill endpoint; returns None if unavailable so caller falls back to LaMa."""
        if not self.is_configured():
            return None

        roi_rgb = cv2.cvtColor(roi, cv2.COLOR_BGR2RGB) if color_order == "BGR" else roi
        img_b64 = _encode_png_b64(roi_rgb)
        mask_b64 = _encode_mask_b64(mask)
        payload = {"image_base64": img_b64, "mask_base64": mask_b64, "model": "flux.1-fill"}

        try:
            if self._http_sender is not None:
                resp_data = self._http_sender(self.endpoint_url, payload, self.api_key)
            else:
                req = urllib.request.Request(
                    self.endpoint_url,
                    data=json.dumps(payload).encode("utf-8"),
                    headers={
                        "Content-Type": "application/json",
                        **({"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}),
                    },
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
                    resp_data = json.loads(resp.read().decode("utf-8"))

            out_b64 = str(resp_data.get("image_base64", "")).strip()
            if not out_b64:
                return None
            out_rgb = _decode_png_b64(out_b64)
            if out_rgb.shape[:2] != roi_rgb.shape[:2]:
                out_rgb = cv2.resize(out_rgb, (roi_rgb.shape[1], roi_rgb.shape[0]), interpolation=cv2.INTER_LINEAR)
            return cv2.cvtColor(out_rgb, cv2.COLOR_RGB2BGR) if color_order == "BGR" else out_rgb
        except Exception:
            return None


def _encode_png_b64(rgb: np.ndarray) -> str:
    buf = io.BytesIO()
    Image.fromarray(np.ascontiguousarray(rgb, dtype=np.uint8), mode="RGB").save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _encode_mask_b64(mask: np.ndarray) -> str:
    buf = io.BytesIO()
    Image.fromarray(np.ascontiguousarray(mask, dtype=np.uint8), mode="L").save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _decode_png_b64(encoded: str) -> np.ndarray:
    raw = base64.b64decode(encoded.split(",", 1)[-1])
    with Image.open(io.BytesIO(raw)) as pil_img:
        return np.ascontiguousarray(np.array(pil_img.convert("RGB"), dtype=np.uint8))
