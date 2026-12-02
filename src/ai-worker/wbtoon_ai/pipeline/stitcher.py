"""Smart vertical webtoon strip stitcher and gutter-aware segment splitter."""

from __future__ import annotations

import itertools
from collections.abc import Sequence
from dataclasses import dataclass

import cv2
import numpy as np

from wbtoon_ai.core.tracer import TraceCollector, trace_step
from wbtoon_ai.schemas import SliceMapEntry, StitchedSegment


@dataclass(frozen=True)
class _PageSpan:
    page_index: int
    global_y_start: int
    global_y_end: int
    scale_factor: float
    original_width: int
    original_height: int


def _ensure_three_channel(img: np.ndarray) -> np.ndarray:
    """Normalize an image array to 3-channel uint8."""
    if img.ndim == 2:
        return cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
    if img.ndim == 3 and img.shape[2] == 4:
        return img[:, :, :3].copy()
    if img.ndim == 3 and img.shape[2] == 3:
        return np.ascontiguousarray(img, dtype=np.uint8)
    raise ValueError(f"Unsupported image shape for stitching: {img.shape}")


def _find_contiguous_runs(mask: np.ndarray, offset: int) -> list[tuple[int, int]]:
    """Return inclusive-exclusive ``(start, end)`` index pairs where ``mask`` is True."""
    runs: list[tuple[int, int]] = []
    in_run = False
    start = 0
    for idx, val in enumerate(mask):
        if val and not in_run:
            start = idx + offset
            in_run = True
        elif not val and in_run:
            runs.append((start, idx + offset))
            in_run = False
    if in_run:
        runs.append((start, len(mask) + offset))
    return runs


class SmartStitcher:
    """Normalizes, stitches, and smart-splits vertical webtoon strips at safe gutters."""

    def __init__(
        self,
        max_segment_height: int = 3200,
        gutter_std_threshold: float = 4.0,
        gutter_search_radius: int = 400,
        min_gutter_height: int = 12,
        min_segment_height: int = 256,
    ) -> None:
        self.max_segment_height = max_segment_height
        self.gutter_std_threshold = gutter_std_threshold
        self.gutter_search_radius = gutter_search_radius
        self.min_gutter_height = min_gutter_height
        self.min_segment_height = min(min_segment_height, max(64, max_segment_height // 4))

    @trace_step(service_name="Wbtoon.AiWorker")
    def normalize_strips(
        self,
        strips: Sequence[np.ndarray],
        target_width: int | None = None,
        trace: TraceCollector | None = None,
    ) -> tuple[list[np.ndarray], list[tuple[int, int, float]]]:
        """Resize all strips to a uniform width while preserving aspect ratios."""
        if not strips:
            raise ValueError("At least one image strip is required.")

        prepped = [_ensure_three_channel(s) for s in strips]
        resolved_width = target_width or max(s.shape[1] for s in prepped)

        normalized: list[np.ndarray] = []
        meta: list[tuple[int, int, float]] = []
        for img in prepped:
            orig_h, orig_w = img.shape[:2]
            if orig_w == resolved_width:
                normalized.append(img)
                meta.append((orig_w, orig_h, 1.0))
                continue
            scale = resolved_width / float(orig_w)
            new_h = max(1, round(orig_h * scale))
            interp = cv2.INTER_AREA if scale < 1.0 else cv2.INTER_LINEAR
            resized = cv2.resize(img, (resolved_width, new_h), interpolation=interp)
            normalized.append(resized)
            meta.append((orig_w, orig_h, scale))
        return normalized, meta

    @staticmethod
    def _compute_row_std_array(strips: Sequence[np.ndarray]) -> np.ndarray:
        """Compute per-row horizontal luminance std strip-by-strip without full vstack."""
        parts: list[np.ndarray] = []
        for img in strips:
            sub = img[:, ::4] if img.shape[1] >= 16 else img
            gray = cv2.cvtColor(sub, cv2.COLOR_BGR2GRAY).astype(np.float32)
            parts.append(np.std(gray, axis=1))
        return np.concatenate(parts) if len(parts) > 1 else parts[0]

    def _split_from_row_std(self, row_std: np.ndarray) -> list[int]:
        """Compute gutter-safe Y cut coordinates from a 1D per-row std vector."""
        total_h = int(row_std.shape[0])
        if total_h <= self.max_segment_height:
            return [0, total_h]

        active = row_std > self.gutter_std_threshold

        # Hairline seam patching (inspired by COMIC-TRANS): ignore isolated 1-3px
        # horizontal stitch seams surrounded by quiet gutters.
        if total_h > 6:
            seam_kernel = np.ones((3, 1), dtype=np.uint8)
            active = cv2.morphologyEx(
                active.astype(np.uint8).reshape(-1, 1),
                cv2.MORPH_OPEN,
                seam_kernel,
            ).reshape(-1).astype(bool)

        # Bridge narrow intra-bubble gaps (e.g. space between stacked text lines)
        # so cuts only land in genuine multi-row horizontal gutters.
        kernel = np.ones((self.min_gutter_height, 1), dtype=np.uint8)
        closed_active = cv2.morphologyEx(
            active.astype(np.uint8).reshape(-1, 1),
            cv2.MORPH_CLOSE,
            kernel,
        ).reshape(-1).astype(bool)

        cuts = [0]
        cursor = 0
        while total_h - cursor > self.max_segment_height:
            ideal_y = cursor + self.max_segment_height
            lo = max(cursor + self.min_segment_height, ideal_y - self.gutter_search_radius)
            hi = min(total_h - 1, ideal_y + self.gutter_search_radius)
            if lo >= hi:
                cuts.append(ideal_y)
                cursor = ideal_y
                continue

            cut_y = self._pick_best_gutter_cut(
                row_std=row_std,
                active_mask=closed_active,
                raw_active=active,
                lo=lo,
                hi=hi,
                ideal_y=ideal_y,
            )
            if cut_y <= cursor:
                cut_y = min(total_h - 1, ideal_y)
            cuts.append(cut_y)
            cursor = cut_y

        if cuts[-1] != total_h:
            cuts.append(total_h)
        return cuts

    @trace_step(service_name="Wbtoon.AiWorker")
    def smart_split(
        self,
        stitched: np.ndarray | Sequence[np.ndarray],
        trace: TraceCollector | None = None,
    ) -> list[int]:
        """Compute cut Y coordinates near ``max_segment_height`` avoiding text/bubbles."""
        strips = [stitched] if isinstance(stitched, np.ndarray) else list(stitched)
        total_h = sum(int(s.shape[0]) for s in strips)
        if total_h <= self.max_segment_height:
            return [0, total_h]

        row_std = self._compute_row_std_array(strips)
        return self._split_from_row_std(row_std)

    def _pick_best_gutter_cut(
        self,
        row_std: np.ndarray,
        active_mask: np.ndarray,
        raw_active: np.ndarray,
        lo: int,
        hi: int,
        ideal_y: int,
    ) -> int:
        """Select the safest horizontal gutter cut inside ``[lo, hi]``."""
        # Prefer cuts <= ideal_y first to respect max_segment_height VRAM limits,
        # then expand past ideal_y if the seam itself sits inside a speech bubble.
        for win_lo, win_hi in ((lo, min(hi, ideal_y)), (lo, hi)):
            if win_lo >= win_hi:
                continue
            quiet = ~active_mask[win_lo : win_hi + 1]
            runs = _find_contiguous_runs(quiet, offset=win_lo)
            valid_runs = [r for r in runs if (r[1] - r[0]) >= self.min_gutter_height]
            pool = valid_runs or runs
            if pool:
                best_run = min(
                    pool,
                    key=lambda r: (abs(((r[0] + r[1]) // 2) - ideal_y), -(r[1] - r[0])),
                )
                return (best_run[0] + best_run[1]) // 2

            raw_quiet = ~raw_active[win_lo : win_hi + 1]
            raw_runs = _find_contiguous_runs(raw_quiet, offset=win_lo)
            if raw_runs:
                best_run = max(raw_runs, key=lambda r: r[1] - r[0])
                return (best_run[0] + best_run[1]) // 2

        # Final fallback: smoothed minimum row standard deviation in [lo, hi].
        window = row_std[lo : hi + 1]
        smooth = np.convolve(window, np.ones(9, dtype=np.float32) / 9.0, mode="same")
        return lo + int(np.argmin(smooth))

    @trace_step(service_name="Wbtoon.AiWorker")
    def stitch_and_split(
        self,
        strips: Sequence[np.ndarray],
        target_width: int | None = None,
        trace: TraceCollector | None = None,
    ) -> tuple[list[np.ndarray], list[StitchedSegment], list[SliceMapEntry]]:
        """Normalize, stitch vertically, smart-split, and emit slice mapping entries."""
        normalized, meta = self.normalize_strips(
            strips,
            target_width=target_width,
            trace=trace,
        )
        page_spans: list[_PageSpan] = []
        y_cursor = 0
        for idx, (img, (orig_w, orig_h, scale)) in enumerate(zip(normalized, meta, strict=True)):
            h = img.shape[0]
            page_spans.append(
                _PageSpan(
                    page_index=idx,
                    global_y_start=y_cursor,
                    global_y_end=y_cursor + h,
                    scale_factor=scale,
                    original_width=orig_w,
                    original_height=orig_h,
                )
            )
            y_cursor += h

        # Zero-copy virtual stitching: compute 1D row_std per strip without allocating
        # a monolithic multi-gigabyte np.vstack canvas, then extract only segment slices.
        cuts = self.smart_split(normalized, trace=trace)

        segment_images: list[np.ndarray] = []
        segments: list[StitchedSegment] = []
        all_slices: list[SliceMapEntry] = []

        for seg_idx, (seg_y0, seg_y1) in enumerate(itertools.pairwise(cuts)):
            seg_parts: list[np.ndarray] = []
            seg_slices: list[SliceMapEntry] = []

            for span in page_spans:
                ov_start = max(seg_y0, span.global_y_start)
                ov_end = min(seg_y1, span.global_y_end)
                if ov_start >= ov_end:
                    continue
                local_y0 = ov_start - span.global_y_start
                local_y1 = ov_end - span.global_y_start
                seg_parts.append(normalized[span.page_index][local_y0:local_y1])

                src_y0 = round(local_y0 / span.scale_factor)
                src_y1 = min(
                    span.original_height,
                    round(local_y1 / span.scale_factor),
                )
                entry = SliceMapEntry(
                    segment_index=seg_idx,
                    source_page_index=span.page_index,
                    source_y_start=src_y0,
                    source_y_end=src_y1,
                    segment_y_start=ov_start - seg_y0,
                    segment_y_end=ov_end - seg_y0,
                    scale_factor=span.scale_factor,
                    original_width=span.original_width,
                    original_height=span.original_height,
                )
                seg_slices.append(entry)
                all_slices.append(entry)

            seg_img = (
                np.ascontiguousarray(seg_parts[0])
                if len(seg_parts) == 1
                else np.vstack(seg_parts)
            )
            segment_images.append(seg_img)

            segments.append(
                StitchedSegment(
                    segment_index=seg_idx,
                    width=int(seg_img.shape[1]),
                    height=int(seg_img.shape[0]),
                    global_y_start=seg_y0,
                    global_y_end=seg_y1,
                    slice_entries=seg_slices,
                )
            )

        return segment_images, segments, all_slices


def slice_back_to_pages(
    rendered_segments: Sequence[np.ndarray],
    slice_map: Sequence[SliceMapEntry],
) -> list[np.ndarray]:
    """Reconstruct original-sized vertical pages from rendered stitched segments."""
    if not slice_map:
        return []
    max_page = max(entry.source_page_index for entry in slice_map)
    pages: list[np.ndarray | None] = [None] * (max_page + 1)

    for entry in slice_map:
        page_idx = entry.source_page_index
        if pages[page_idx] is None:
            pages[page_idx] = np.zeros(
                (entry.original_height, entry.original_width, 3),
                dtype=np.uint8,
            )
        seg = rendered_segments[entry.segment_index]
        patch = seg[entry.segment_y_start : entry.segment_y_end]
        target_h = entry.source_y_end - entry.source_y_start
        target_w = entry.original_width
        if patch.shape[0] != target_h or patch.shape[1] != target_w:
            interp = cv2.INTER_AREA if patch.shape[1] > target_w else cv2.INTER_LINEAR
            patch = cv2.resize(patch, (target_w, target_h), interpolation=interp)
        pages[page_idx][entry.source_y_start : entry.source_y_end] = patch  # type: ignore[index]

    return [p for p in pages if p is not None]
