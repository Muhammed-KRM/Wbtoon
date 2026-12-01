"""Tests for SmartStitcher normalization, gutter-aware splitting, and slice mapping."""

from __future__ import annotations

import cv2
import numpy as np

from wbtoon_ai.core.tracer import TraceCollector
from wbtoon_ai.pipeline.stitcher import SmartStitcher, slice_back_to_pages


def _make_seam_bubble_strips() -> tuple[np.ndarray, np.ndarray, tuple[int, int]]:
    """Create 2 strips with a speech bubble & text straddling the seam (y=600)."""
    width, height = 400, 600
    full = np.full((height * 2, width, 3), 240, dtype=np.uint8)

    # Draw speech bubble centered right on y=600 (spanning global y=530..670).
    bubble_y0, bubble_y1 = 530, 670
    cv2.ellipse(full, (200, 600), (140, 70), 0, 0, 360, (255, 255, 255), -1)
    cv2.ellipse(full, (200, 600), (140, 70), 0, 0, 360, (20, 20, 20), 4)
    cv2.putText(
        full,
        "SEAM TEXT",
        (105, 610),
        cv2.FONT_HERSHEY_SIMPLEX,
        1.1,
        (0, 0, 0),
        3,
    )

    strip1 = full[:height].copy()
    strip2 = full[height:].copy()
    return strip1, strip2, (bubble_y0, bubble_y1)


def test_smart_stitcher_preserves_seam_crossing_bubble() -> None:
    """SmartStitcher must merge seam halves and avoid cutting inside the bubble."""
    strip1, strip2, (bubble_y0, bubble_y1) = _make_seam_bubble_strips()
    stitcher = SmartStitcher(
        max_segment_height=600,
        gutter_std_threshold=4.0,
        gutter_search_radius=250,
        min_gutter_height=12,
        min_segment_height=120,
    )
    trace = TraceCollector()

    seg_imgs, segments, slice_map = stitcher.stitch_and_split([strip1, strip2], trace=trace)

    assert len(segments) >= 2
    assert sum(img.shape[0] for img in seg_imgs) == 1200

    # Cut boundary must NOT fall inside the speech bubble [bubble_y0, bubble_y1].
    cut_boundaries = [seg.global_y_end for seg in segments[:-1]]
    for cut_y in cut_boundaries:
        assert not (bubble_y0 <= cut_y <= bubble_y1), (
            f"Cut at y={cut_y} sliced through bubble [{bubble_y0}, {bubble_y1}]"
        )

    # Exactly one segment must contain the entire intact bubble span.
    containing = [
        idx
        for idx, seg in enumerate(segments)
        if seg.global_y_start <= bubble_y0 and seg.global_y_end >= bubble_y1
    ]
    assert len(containing) == 1

    # Round-trip slicing back to original pages must match the input strips exactly.
    reconstructed = slice_back_to_pages(seg_imgs, slice_map)
    assert len(reconstructed) == 2
    assert np.array_equal(reconstructed[0], strip1)
    assert np.array_equal(reconstructed[1], strip2)

    # Telemetry should capture normalize_strips, smart_split, and stitch_and_split.
    method_names = {s.method_name for s in trace.steps}
    assert {"normalize_strips", "smart_split", "stitch_and_split"}.issubset(method_names)


def test_normalize_strips_preserves_aspect_ratio_and_reconstructs() -> None:
    """Strips of differing widths are normalized cleanly and mapped back accurately."""
    narrow = np.full((300, 200, 3), 180, dtype=np.uint8)
    wide = np.full((400, 400, 3), 210, dtype=np.uint8)
    stitcher = SmartStitcher(max_segment_height=2000)

    seg_imgs, segments, slice_map = stitcher.stitch_and_split([narrow, wide])

    assert len(seg_imgs) == 1
    assert segments[0].width == 400
    assert segments[0].height == 600 + 400
    assert len(slice_map) == 2
    assert slice_map[0].scale_factor == 2.0
    assert slice_map[1].scale_factor == 1.0

    pages = slice_back_to_pages(seg_imgs, slice_map)
    assert pages[0].shape == narrow.shape
    assert pages[1].shape == wide.shape
