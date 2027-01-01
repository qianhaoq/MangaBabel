"""Local repairs for low-variance fills, continuous tone ramps, and solid black shadows."""

import numpy as np
import cv2 as cv
from segments import roi, expand, aabb
from prepare import bounds, gray


def neutral(rgb):
    return np.max(np.ptp(rgb, axis=2)) <= 4


def surrounding(source, paper, mask, em):
    ring = expand(mask, max(3, 0.10 * em)) & ~mask
    if not np.any(ring):
        return {}, "inspect"
    sample = source[ring]
    whiteness = float((sample > 246).mean())
    oldclean = float((paper[mask] > 237).mean())
    meta = {"paperRing": round(whiteness, 4), "oldClean": round(oldclean, 4)}
    return meta, (
        "keep" if oldclean > 0.995 else "paper"
    ) if whiteness > 0.982 else "art"


def bands(g, m, em):
    """A valid continuous tint must have clean and agreeing witnesses on both sides."""
    l, t, r, d = aabb(m)
    h, w = g.shape
    if t >= d:
        return None, 0.0
    wing = max(6, int(0.54 * em))
    records = []
    spans = []
    for y in range(t, d):
        u = np.flatnonzero(m[y])
        if not len(u):
            continue
        i, j = u[0], u[-1] + 1
        left = g[y, max(0, i - wing - 2) : i - 2] if i > 4 else []
        right = g[y, j + 2 : min(w, j + 2 + wing)]
        if min(len(left), len(right)) < 4:
            continue
        v = np.r_[left, right].astype(np.int16)
        med = float(np.median(v))
        if (
            np.quantile(abs(v - med), 0.82) > 4
            or abs(float(np.median(left)) - np.median(right)) > 5
        ):
            continue
        records.append([y, med])
        spans.append([y, v])
    share = len(records) / max(1, (m[t:d].any(axis=1)).sum())
    if share < 0.89:
        return None, share
    yy, lv = np.array(records).T
    # Avoid transposing bands across a real boundary or type with reversed polarity.
    if np.quantile(abs(np.diff(lv)), 0.96) > 5 or np.max(abs(np.diff(lv))) > 21:
        return None, share
    ramp = np.interp(np.arange(t, d), yy, lv)
    base = g.copy()
    for y in range(t, d):
        base[y, m[y]] = round(ramp[y - t])
    for y, v in spans:
        x = np.flatnonzero(m[y])
        e = round(ramp[y - t])
        # Deterministic, same-row, sub-threshold print grain. Do not grow a texture tile.
        clean = np.clip(v - e, -2, 2)
        grain = clean[(x + (7 * y)) % len(clean)]
        if 6 < e < 249:
            base[y, x] = np.clip(e + grain, 0, 255)
    return base, share


def fields(gray0, pred, mask, em):
    """Restore flat paper only where the original has enough intact witnesses.
    Neighbour tests use the original raster. The model cannot vote for itself.
    """
    g = gray0.astype(np.float32)
    valid = (~mask).astype(np.float32)

    def avg(v, ks):
        return cv.boxFilter(
            v, -1, (ks, ks), normalize=False, borderType=cv.BORDER_CONSTANT
        )

    out = pred.copy()
    # Never turn an uncertain edge into a binary corner. Only suppress
    # quantisation noise that is already within a few levels of the field.
    for radius in (0.92, 0.48):
        k = max(9, 2 * round(em * radius) + 1)
        total = avg(valid, k)
        count = np.maximum(1, total)
        for dark in (False, True):
            flat = (g < 6 if dark else g > 249) * valid
            reliable = (
                mask & (total > max(12, k * k * 0.12)) & (avg(flat, k) > 0.942 * count)
            )
            near = out < 30 if dark else out > 225
            out[reliable & near] = 0 if dark else 255
    # On a black field, old keyline-shaped flecks can survive even through
    # neural infilling. Restrict darkening to statistically dark surroundings
    # AND a locally dark estimate, feathered across the transition.
    confidence = np.zeros(g.shape, np.float32)
    for k in [max(7, round(em * i) | 1) for i in (2.05, 1.46, 0.86)]:
        count = avg(valid, k)
        ratio = avg((g < 32) * valid, k) / np.maximum(count, 1)
        conf = np.clip((ratio - 0.72) / 0.18, 0, 1) * np.clip(
            (count / k**2 - 0.019) / 0.058, 0, 1
        )
        confidence = np.maximum(confidence, conf)
    confidence = cv.GaussianBlur(confidence, (0, 0), max(1.0, em * 0.054))
    # High values belong to paper rather than a shadow.
    out = np.rint(
        out
        * (1.0 - confidence * mask * np.clip((215.0 - out.astype(float)) / 55.0, 0, 1))
    ).astype("uint8")
    # Remove isolated invented flecks on plain ink/paper that have no connection
    # to the surviving illustration outside the mask.
    for dark in (False, True):
        high = (out > 16) if dark else (out < 239)
        num, label, stats, _ = cv.connectedComponentsWithStats(high.astype(np.uint8))
        outside = np.bincount(label[~mask], minlength=num)
        take = (outside == 0) & (stats[:, 4] < em**2 * (0.30 if dark else 0.16))
        take[0] = False
        if not take.any():
            continue
        test = take[label] & mask
        context = valid * (g < 15 if dark else g > 240)
        k = max(11, round(1.6 * em) | 1)
        good = (avg(context, k) > 0.86 * np.maximum(1, avg(valid, k))) & (
            avg(valid, k) > max(15, 0.035 * k * k)
        )
        nk = np.bincount(label[good], minlength=num)
        chosen = take & (nk > 0.5 * stats[:, 4])
        out[chosen[label] & test] = 0 if dark else 255
    # A light island floating in black hair or a speck on a blank panel
    # must be supported by a surviving line. Let a contour that exits the
    # inpainted area win, even if that contour is only one pixel thick.
    for is_shadow, level in [(False, 224), (False, 192), (True, 29)]:
        ink = out > level if is_shadow else out < level
        total, cc, st, _ = cv.connectedComponentsWithStats(ink.astype("uint8"))
        outside = np.bincount(cc[~mask], minlength=total)
        size = st[:, 4]
        candidates = (outside <= np.minimum(1, 0.007 * size)) & (size < em**2 * 1.31)
        candidates[0] = False
        if not candidates.any():
            continue
        basis = valid * (g < 24 if is_shadow else g > 239)
        yes = np.zeros(mask.shape, bool)
        for mult in (0.97, 1.48, 2.2, 3.4, 4.5):
            k = max(11, round(mult * em) | 1)
            evidence = avg(valid, k)
            ratio = avg(basis, k) / np.maximum(1, evidence)
            yes |= (evidence > 0.028 * k * k) & (ratio > (0.68 if is_shadow else 0.935))
        npos = np.bincount(cc[yes], minlength=total)
        select = candidates & (npos > 0.52 * size)
        old = select[cc] & mask
        if old.any():
            border = expand(old, 3 if level == 192 else 2) & mask
            near = out < 125 if is_shadow else out > 143
            out[old | (border & near)] = 0 if is_shadow else 255
    return out


def ink_fields(g, out, m, em):
    # Oversized display titles often hide an entirely binary silhouette.
    # In the vicinity of a surviving solid field, suppress unsupported grey
    # texture only if the opposite polarity is much farther away.
    ring = expand(m, em * 0.39) & ~m
    sample = g[ring]
    if len(sample) < 200 or ((sample < 15) | (sample > 240)).mean() < 0.867:
        return out
    if min((sample < 15).mean(), (sample > 240).mean()) < 0.20:
        return out
    dark = cv.distanceTransform((m | (g >= 15)).astype("uint8"), cv.DIST_L2, 5)
    white = cv.distanceTransform((m | (g <= 240)).astype("uint8"), cv.DIST_L2, 5)
    score = np.clip((white - 1.95 * dark - 0.064 * em) / (0.084 * em), 0, 1)
    score *= np.clip((0.275 * em - dark) / (0.075 * em), 0, 1) * m
    score *= np.clip((252.0 - out.astype(float)) / 21.0, 0, 1)
    pred = np.rint(out * (1 - score)).astype("uint8")
    # Do not leave an isolated paper pinhole inside black art.
    bg = (pred > 52).astype("uint8")
    n, l, st, _ = cv.connectedComponentsWithStats(bg)
    count = np.bincount(l[~m], minlength=n)
    take = (count == 0) & (st[:, 4] < 0.13 * em**2)
    take[0] = False
    pred[m & take[l] & (white > dark)] = 0
    return pred


def classify(source, base, blocks, each):
    g = gray(source)
    paper = gray(base)
    shape = g.shape
    modes = {}
    info = {}
    pred = {}
    full = np.zeros(shape, bool)
    union = np.zeros_like(g, bool)
    for m, _ in each.values():
        union |= m
    for b in blocks:
        if not b["active"]:
            continue
        key = b["key"]
        m, _ = each[key]
        at = roi(bounds(b, shape, max(39, b["size"] * 1.6)))
        mask = m[at]
        if not mask.any() or int(each[key][1].sum()) < 3:
            modes[key] = "keep"
            info[key] = {"uncertain": True}
            continue
        facts, mode = surrounding(g[at], paper[at], mask, b["size"])
        if b["surface"] != "paper" and mode in ("keep", "paper"):
            mode = "art"
        if b["surface"] == "reversed" and not b.get("grouped"):
            mode = "keep"
        if b.get("grouped"):
            mode = "paper-note"
        elif mode == "art" and b.get("vertical"):
            ramp, score = bands(g[at], mask, b["size"])
            facts["rowAgreement"] = round(float(score), 4)
            if ramp is not None:
                # A two-pixel fringe can be displaced by antialiasing. Expand
                # only if the same ramp is confirmed around the wider extent.
                enlarged = expand(mask, max(3, round(0.115 * b["size"])))
                again, confidence = bands(g[at], enlarged, b["size"])
                if again is not None:
                    diff = np.abs(again.astype(np.int16) - g[at])
                    bigger = enlarged & (mask | (diff < 36))
                    if not any(
                        (each[q][0][at] & bigger).any() for q in each if q != key
                    ):
                        m[at] = bigger
                        mask = bigger
                        ramp = again
                mode = "gradient"
                pred[key] = ramp[mask].copy()
        if mode == "art" and neutral(source[at]):
            from periodic import screen

            record, patch = screen(g[at], mask, union[at], b["size"])
            facts.update(record)
            if patch is not None:
                mode = "periodic"
                pred[key] = patch
        if mode == "art":
            full |= m
        modes[key] = mode
        info[key] = facts
    return modes, info, full, pred


def finish(source, raw, blocks, each, modes, pred):
    new = source.copy()
    m_all = np.zeros(source.shape[:2], bool)
    for b in blocks:
        k = b["key"]
        if k not in modes or modes[k] == "keep":
            continue
        region, _ = each[k]
        mode = modes[k]
        m_all |= region
        at = roi(bounds(b, region.shape, max(39, b["size"] * 1.6)))
        m = region[at]
        if mode == "paper":
            new[region] = 255
        elif mode in ("gradient", "periodic"):
            new[region] = pred[k][:, None]
        elif mode == "paper-note":
            # Keep seals and underlines. Only fill the actual glyphs using a robust
            # sample from untouched parts of the same oblique document.
            ring = expand(m, 4) & ~m
            c = np.median(source[at][ring], axis=0)
            new[region] = np.rint(c).astype("uint8")
        elif mode == "art":
            if neutral(source[at]):
                raw_roi = gray(raw[at])
                g = gray(source[at])
                patch = fields(g, raw_roi, m, b["size"])
                if b["size"] > 0.088 * source.shape[1]:
                    patch = ink_fields(g, patch, m, b["size"])
                new[region] = patch[m][:, None]
            else:
                new[region] = raw[region]
    return new, m_all
