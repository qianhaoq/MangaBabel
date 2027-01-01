"""Recover a clipped end of a printed vertical column without widening into the drawing."""

import cv2 as cv
import numpy as np
import re
from prepare import pxbox, gray, region


def extend_columns(src, blocks, maps):
    h, w = src.shape[:2]
    g = gray(src)
    for b in blocks:
        if (
            not b["active"]
            or b.get("locked")
            or b.get("angle")
            or b.get("fixedBox")
            or not b.get("vertical")
            or b.get("lines") != 1
            or b.get("solid")
            or b["surface"] != "tone"
        ):
            continue
        em = b["size"]
        x, y, r, d = pxbox(b, w, h)
        if em < 0.034 * w or r - x > 2.9 * em or d - y < 1.8 * em:
            continue
        # Only consider a printed run of at least two glyphs. Compound
        # punctuation occupies a single cell in Japanese vertical printing.
        cells = len(
            re.sub(r"[！？!?]{2}|……", "!", re.sub(r"\s", "", b.get("text", "")))
        )
        if cells < 2:
            continue
        left = max(0, round(x - 0.45 * em))
        top = max(0, round(y - 0.35 * em))
        right = min(w, round(r + 0.45 * em))
        bottom = min(h, round(d + 2.75 * em))
        at = np.s_[top:bottom, left:right]
        data = g[at]
        low = g[at] < 128
        prob = np.maximum(maps[0][at][:, :, 0], maps[1][at][:, :, 0] * 0.85)
        count, ids, stat, pt = cv.connectedComponentsWithStats(low.astype("uint8"), 8)
        l, t, bw, bh, area = stat.T
        l = l + left
        t = t + top

        def mean(field):
            return np.bincount(
                ids.ravel(), weights=field.ravel(), minlength=count
            ) / np.maximum(1, area)

        score = mean(prob)
        dark = mean(data)
        density = area / np.maximum(1, bw * bh)
        ok = (
            (l > left)
            & (t > top)
            & (l + bw < right)
            & (t + bh < bottom)
            & (dark < 50)
            & (density > 0.22)
            & (score > 150)
        )
        ok &= (
            (area > 0.035 * em**2)
            & (np.minimum(bw, bh) > 0.145 * em)
            & (np.maximum(bw, bh) < 1.95 * em)
        )
        ok[0] = False
        inside = (
            (pt[:, 0] + left > x - 0.04 * em)
            & (pt[:, 0] + left < r + 0.04 * em)
            & (pt[:, 1] + top > y)
        )
        anchor = ok & inside & (bh > 0.64 * em) & (score > 190) & (pt[:, 1] + top < d)
        if anchor.sum() < 2:
            continue
        ac = int(l[anchor].min())
        ar = int((l + bw)[anchor].max())
        span = max(ar - ac, float(np.median(bh[anchor])))
        if span > 2.35 * em or span < 0.64 * em:
            continue
        starts = int(t[anchor].min())
        end = int((t + bh)[anchor].max())
        if starts > y + 1.35 * em or d - end > 1.32 * span:
            continue
        limit = min(
            bottom - 1,
            d + round(2.36 * em),
            round(starts + span * (1.34 * cells + 0.22)),
        )
        visible = ok & inside & (l > ac - 0.34 * span) & (l + bw < ar + 0.34 * span)
        extra = []
        for j in np.flatnonzero(visible)[np.argsort(t[visible])]:
            tail = int(t[j] + bh[j])
            if (
                tail <= end
                or tail > limit
                or t[j] < end - 0.60 * span
                or t[j] > end + 0.48 * span
            ):
                continue
            if bh[j] < 0.405 * span and not re.search(r"[!！?？…。、]$", b["text"]):
                continue
            # Do not cross a horizontal frame or enter another line's territory.
            if t[j] > end and np.any((g[end : t[j], ac:ar] < 80).mean(axis=1) > 0.82):
                break
            extra.append(int(j))
            end = max(end, tail)
        if end <= d + 0.08 * em:
            continue
        if not extra and not np.any(anchor & (t + bh > d)):
            continue
        own = region(b, (h, w))
        candidate = [x, y, r, min(h, round(end + 0.09 * em))]
        suggested = b["box"][:3] + [candidate[3] * 1000 / h]
        new = region({**b, "box": suggested}, (h, w)) & ~own
        if any(
            other is not b and (new & region(other, (h, w), max(1, 0.042 * em))).any()
            for other in blocks
        ):
            continue
        b["extension"] = {
            "original": b["box"],
            "box": suggested,
            "anchorCount": int(anchor.sum()),
            "axis": [ac, starts, ar, end],
        }
        b["box"] = suggested
