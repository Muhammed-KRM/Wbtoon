"""OCR model router, text recognition, whitespace cleanup, and reading-order sorting."""

from __future__ import annotations

import re
import statistics
from collections.abc import Callable, Sequence
from typing import Any, Literal

import cv2
import numpy as np
from rapidocr_onnxruntime import RapidOCR

from wbtoon_ai.core.tracer import TraceCollector, trace_step
from wbtoon_ai.core.vram_manager import VramBudgetManager
from wbtoon_ai.schemas import TextBlock

STAGE_NAME = "ocr"


def _create_rapidocr_recognizer(use_cuda: bool = True) -> RapidOCR:
    """Create a lightweight RapidOCR recognizer (rec-only on GPU, avoiding duplicate det VRAM)."""
    return RapidOCR(
        use_det=False,
        use_cls=False,
        use_rec=True,
        det_use_cuda=False,
        cls_use_cuda=False,
        rec_use_cuda=use_cuda,
    )


def _clean_ocr_text(raw: str) -> str:
    """Normalize internal whitespace and trim surrounding spaces."""
    return " ".join(raw.split())


_URL_REGEX = re.compile(
    r"(https?://|www\.|discord\.gg|\b[a-z0-9-]{3,}\.(?:com|net|org|gg|io|me|to|xyz|co)\b)",
    re.IGNORECASE,
)

_WATERMARK_KEYWORDS = (
    "asurascans",
    "asurascams",
    "asuratoon",
    "reaperscans",
    "flamescans",
    "luminousscans",
    "manhuaplus",
    "webtoonscom",
)


def is_watermark_or_url_text(
    text: str,
    bbox: Sequence[int] | None = None,
    line_count: int = 1,
) -> bool:
    """Return True for short scanlation site watermarks or URL banners so art is untouched."""
    cleaned = _clean_ocr_text(text)
    if not cleaned or line_count > 2 or len(cleaned) > 40:
        return False

    if _URL_REGEX.search(cleaned):
        return True

    compact = re.sub(r"[^a-z0-9]", "", cleaned.lower())
    if not compact:
        return False

    return any(keyword in compact for keyword in _WATERMARK_KEYWORDS)


def is_art_logo_or_untranslatable_sfx(
    text: str,
    confidence: float,
    is_solid_bubble: bool,
    bg_variance: float = 0.0,
) -> bool:
    """Protect cover logos, stylized titles, and non-bubble SFX from destructive inpainting.

    Solid speech bubbles and clean-background chapter titles (is_solid_bubble=True or low
    background variance) are ALWAYS preserved for translation. Only textured artwork overlays
    with low OCR confidence, sleep/symbol noise ('Z 22'), or garbled logo OCR are skipped.
    """
    cleaned = _clean_ocr_text(text)
    if not cleaned:
        return True

    alnum = re.sub(r"[^a-zA-Z0-9]", "", cleaned)
    # Guard against stylized Korean SFX on a white panel being misread as 1-2 noisy chars (e.g. 'AA!', 'Z').
    if len(alnum) <= 2 and confidence < 0.85:
        return True

    if is_solid_bubble or bg_variance <= 45.0:
        return False

    # Low-confidence detections on complex artwork are almost always logos or brush SFX.
    if confidence < 0.78:
        return True

    # Pure symbol/sleep-SFX fragments on artwork (e.g., 'Z', 'ZZ', 'Z 22', '?!').
    if len(alnum) <= 2 or re.fullmatch(r"[zZ0-9]+", alnum):
        return True

    # Garbled uppercase logo OCR on artwork (e.g., 'DUER YEAIED AE', 'FJUER HRARER'):
    # detect unnatural 4+ consecutive consonants or 4+ consecutive vowels when conf < 0.90.
    if confidence < 0.90 and re.search(r"[bcdfghjklmnpqrstvwxyz]{4,}|[aeiou]{4,}", cleaned.lower()):
        return True

    return False


def _infer_language(text: str, lang_hint: str) -> str:
    """Resolve language code from explicit hint or Unicode script detection."""
    hint = lang_hint.strip().lower()
    if hint and hint != "auto":
        return hint
    if not text:
        return "unknown"

    has_hangul = any("\uac00" <= ch <= "\ud7af" or "\u1100" <= ch <= "\u11ff" for ch in text)
    if has_hangul:
        return "ko"
    has_kana = any("\u3040" <= ch <= "\u30ff" for ch in text)
    if has_kana:
        return "ja"
    has_cjk = any("\u4e00" <= ch <= "\u9fff" for ch in text)
    if has_cjk:
        return "ja"
    has_latin = any(("a" <= ch.lower() <= "z") for ch in text)
    if has_latin:
        return "en"
    return "unknown"


def _extract_crop_text(engine: Any, crop_bgr: np.ndarray, line_count: int = 1) -> tuple[str, float]:
    """Run RapidOCR recognition on a cropped region, handling single & multi-line crops."""
    lines: list[tuple[float, str, float]] = []

    if line_count <= 1:
        rec_res, _ = engine(crop_bgr, use_det=False, use_cls=True, use_rec=True)
        if rec_res:
            for item in rec_res:
                if len(item) >= 2 and isinstance(item[0], str):
                    text = _clean_ocr_text(item[0])
                    if text:
                        lines.append((0.0, text, float(item[1])))

    if not lines:
        det_rec_res, _ = engine(crop_bgr, use_det=True, use_cls=True, use_rec=True)
        if det_rec_res:
            for item in det_rec_res:
                if len(item) >= 3:
                    box, raw_text, score = item[0], item[1], item[2]
                    y_top = min(float(pt[1]) for pt in box) if box else 0.0
                    text = _clean_ocr_text(str(raw_text))
                    if text:
                        lines.append((y_top, text, float(score)))

    if not lines:
        rec_res, _ = engine(crop_bgr, use_det=False, use_cls=True, use_rec=True)
        if rec_res:
            for item in rec_res:
                if len(item) >= 2 and isinstance(item[0], str):
                    text = _clean_ocr_text(item[0])
                    if text:
                        lines.append((0.0, text, float(item[1])))

    if not lines:
        return "", 0.0

    lines.sort(key=lambda entry: entry[0])
    joined = _clean_ocr_text(" ".join(entry[1] for entry in lines))
    avg_conf = sum(entry[2] for entry in lines) / len(lines)
    return joined, round(max(0.0, min(1.0, avg_conf)), 4)


def _sort_reading_order(blocks: list[TextBlock]) -> list[TextBlock]:
    """Assign top-to-bottom (row-grouped left-to-right) reading_order indices."""
    if not blocks:
        return []

    heights = [b.bbox[3] for b in blocks]
    row_tol = max(10.0, statistics.median(heights) * 0.5)

    # Sort primarily by top-Y, grouping nearby vertical centers into the same row band.
    prelim = sorted(blocks, key=lambda b: (b.bbox[1], b.bbox[0]))
    rows: list[list[TextBlock]] = []
    for block in prelim:
        cy = block.bbox[1] + block.bbox[3] / 2.0
        if not rows:
            rows.append([block])
            continue
        prev_cy = sum(b.bbox[1] + b.bbox[3] / 2.0 for b in rows[-1]) / len(rows[-1])
        if abs(cy - prev_cy) <= row_tol:
            rows[-1].append(block)
        else:
            rows.append([block])

    ordered: list[TextBlock] = []
    order_idx = 0
    for row in rows:
        row.sort(key=lambda b: b.bbox[0])
        for block in row:
            ordered.append(block.model_copy(update={"reading_order": order_idx}))
            order_idx += 1
    return ordered


class OcrRouter:
    """Routes detected text regions to OCR recognition and assigns reading order."""

    def __init__(
        self,
        vram_manager: VramBudgetManager | None = None,
        use_cuda: bool = True,
        color_order: Literal["RGB", "BGR"] = "RGB",
        engine_factory: Callable[[str], Any] | None = None,
    ) -> None:
        self.vram_manager = vram_manager or VramBudgetManager(low_vram_mode=True)
        self.use_cuda = use_cuda
        self.color_order = color_order
        self._engine_factory = engine_factory or (
            lambda _model_id: _create_rapidocr_recognizer(use_cuda=self.use_cuda)
        )

    @trace_step(service_name="Wbtoon.AiWorker")
    def recognize(
        self,
        image: np.ndarray,
        regions: list[TextBlock],
        lang_hint: str = "auto",
        model_id: str = "paddleocr-vl-1.6",
        trace: TraceCollector | None = None,
    ) -> list[TextBlock]:
        """Recognize text for each region, normalize whitespace, and assign reading order."""
        if not regions:
            return []
        if image.ndim != 3 or image.shape[2] < 3:
            raise ValueError(f"Expected HxWx3 image, got shape {image.shape}")

        bgr_image = (
            cv2.cvtColor(image[:, :, :3], cv2.COLOR_RGB2BGR)
            if self.color_order == "RGB"
            else np.ascontiguousarray(image[:, :, :3], dtype=np.uint8)
        )
        img_h, img_w = bgr_image.shape[:2]

        recognized: list[TextBlock] = []
        with self.vram_manager.stage_session(
            STAGE_NAME,
            loader=lambda: self._engine_factory(model_id),
        ) as engine:
            text_rec = getattr(engine, "text_rec", None)
            use_batched_rec = callable(text_rec) and all(
                len(r.line_bboxes) > 0 or r.line_count <= 1 for r in regions
            )

            if use_batched_rec:
                crops: list[np.ndarray] = []
                region_slices: list[tuple[int, int]] = []
                for region in regions:
                    line_boxes = region.line_bboxes if region.line_bboxes else [region.bbox]
                    start_idx = len(crops)
                    for lx, ly, lw, lh in line_boxes:
                        pad_x = max(4, int(lw * 0.05))
                        pad_y = max(4, int(lh * 0.10))
                        x0 = max(0, lx - pad_x)
                        y0 = max(0, ly - pad_y)
                        x1 = min(img_w, lx + lw + pad_x)
                        y1 = min(img_h, ly + lh + pad_y)
                        if x1 > x0 and y1 > y0:
                            crops.append(bgr_image[y0:y1, x0:x1])
                    region_slices.append((start_idx, len(crops)))

                rec_outputs: list[tuple[str, float]] = []
                if crops:
                    raw_out, _ = text_rec(crops)
                    if raw_out:
                        for item in raw_out:
                            if len(item) >= 2:
                                rec_outputs.append((_clean_ocr_text(str(item[0])), float(item[1])))
                            else:
                                rec_outputs.append(("", 0.0))

                for region, (s_idx, e_idx) in zip(regions, region_slices, strict=True):
                    slice_res = [
                        (t, c)
                        for (t, c) in rec_outputs[s_idx:e_idx]
                        if t
                    ]
                    if slice_res:
                        text = _clean_ocr_text(" ".join(t for t, _ in slice_res))
                        conf = round(max(0.0, min(1.0, sum(c for _, c in slice_res) / len(slice_res))), 4)
                    else:
                        text, conf = "", 0.0
                    lang = _infer_language(text, lang_hint)
                    recognized.append(
                        region.model_copy(
                            update={"text": text, "confidence": conf, "lang": lang}
                        )
                    )
            else:
                for region in regions:
                    x, y, w, h = region.bbox
                    pad_x = max(6, int(w * 0.05))
                    pad_y = max(6, int(h * 0.12))
                    x0 = max(0, x - pad_x)
                    y0 = max(0, y - pad_y)
                    x1 = min(img_w, x + w + pad_x)
                    y1 = min(img_h, y + h + pad_y)
                    crop_bgr = bgr_image[y0:y1, x0:x1]

                    text, conf = _extract_crop_text(engine, crop_bgr, line_count=region.line_count)
                    lang = _infer_language(text, lang_hint)
                    recognized.append(
                        region.model_copy(
                            update={
                                "text": text,
                                "confidence": conf,
                                "lang": lang,
                            }
                        )
                    )

        return _sort_reading_order(recognized)
