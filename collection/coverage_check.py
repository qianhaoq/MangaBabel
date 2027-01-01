"""Unboxed text candidates for manual review. Never modify a pixel or invent a reading."""

import cv2 as cv
import numpy as np
from prepare import gray, region
from segments import expand


def distributed_ink(ink):
    """Check for several substantial strokes in a compact, ambiguous mark.

    A single title glyph and a pair of isolated decorations can both score
    like text. This is only a review hint, never an erase mask.
    """
    _, _, stats, _ = cv.connectedComponentsWithStats(ink.astype("uint8"))
    sizes = np.sort(stats[1:, cv.CC_STAT_AREA])
    return len(sizes) >= 3 and sizes[-2:].sum() < 0.80 * sizes.sum()


def unboxed(source, blocks, maps):
    h, w = source.shape[:2]
    scale = min(w, h) / 1100
    reserved = np.zeros((h, w), bool)
    for b in blocks:
        reserved |= region(b, (h, w), max(3, 13 * scale))
    seg, tile = maps
    cover = np.maximum(seg[:, :, 0], tile[:, :, 0] * 0.88)
    line = np.maximum(seg[:, :, 1], tile[:, :, 1] * 0.90)
    ink = (cover > 179) & ~reserved
    strength = gray(source) < 145
    # Text and text-line predictions must agree inside a compact, distinct
    # region. Ignore large title art, single specks and simulated microprint.
    n, ids, st, _ = cv.connectedComponentsWithStats(
        expand(ink, max(2, scale * 5)).astype("uint8")
    )
    active = ink & strength
    counts = np.bincount(ids[active], minlength=n)
    confirmed = np.bincount(ids[line > 112], minlength=n)
    near = np.bincount(ids[expand(reserved, 2)], minlength=n)
    result = []
    for j in np.argsort(-counts):
        if j == 0 or counts[j] < max(35, scale**2 * 140):
            continue
        x, y, b, d, area = map(int, st[j])
        if (
            min(b, d) < max(11, scale * 16)
            or b * d > w * h * 0.028
            or max(b, d) > 0.50 * max(h, w)
        ):
            continue
        density = counts[j] / (b * d)
        if near[j] or confirmed[j] < 0.18 * area or not 0.075 < density < 0.58:
            continue
        # Downsampling a small letter thins its dark centre. A sparse
        # candidate must also have strong line support and multiple parts.
        sparse = counts[j] < scale**2 * 210 or density <= 0.10
        if sparse and confirmed[j] < 0.22 * area:
            continue
        if sparse or max(b, d) < min(b, d) * 2.5:
            area_at = np.s_[y : y + d, x : x + b]
            if not distributed_ink(strength[area_at] & (ids[area_at] == j)):
                continue
        rect = [max(0, x), max(0, y), min(w, x + b), min(h, y + d)]
        result.append(
            [round(1000 * p / (h if i % 2 else w)) for i, p in enumerate(rect)]
        )
        if len(result) == 4:
            break
    return result
