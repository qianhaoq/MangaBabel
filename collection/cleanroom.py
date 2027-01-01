"""Small paper repairs on the original raster, before any illustration inpainting.
All decisions are evidence based. Only areas supported by paper or a continuing
colour component are editable, and every other block has a veto.
"""

import re
import cv2 as cv
import numpy as np
from prepare import gray, pxbox, region, bounds
from segments import expand, close, roi


def on_white(src, old, box, em):
    h, w = src.shape
    l, t, r, d = box
    x0, y0 = max(0, l - round(0.22 * em)), max(0, t - round(1.23 * em))
    at = np.s_[y0 : d + round(em * 0.36), x0 : r + round(0.22 * em)]
    g = src[at]
    n, ids, st, _ = cv.connectedComponentsWithStats((g < 141).astype("uint8"))
    selected = np.zeros_like(g, bool)
    for j, (x, y, a, b, m) in enumerate(st):
        if (
            not j
            or not 1.56 * em < b < 5.7 * em
            or a > b * 0.11
            or a < max(2, em * 0.038)
            or a > em * 0.20
            or y < 2
            or y + b >= g.shape[0] - 2
            or x < 3
            or x + a >= g.shape[1] - 3
            or y0 + y + b < t + 0.52 * em
            or x0 + x < l - 0.12 * em
        ):
            continue
        if m < 0.84 * a * b:
            # At a fractional scale the fringe of a straight printed rule
            # can add one intermittent column. Require an almost continuous
            # ink core. Slanted strokes and broken hairlines must stay.
            strip = ids[y : y + b, x : x + a] == j
            full = np.count_nonzero(strip.sum(axis=0) >= 0.94 * b)
            if full < max(2, a - 1):
                continue
        part = ids == j
        if (old[at][part] < 145).mean() < 0.49:
            continue
        hole = expand(part, max(2, em * 0.035))
        ring = expand(hole, max(2, em * 0.062)) & ~hole
        if ring.any() and (g[ring] > 235).mean() > 0.955:
            selected |= hole
    if not selected.any():
        return
    out = np.zeros_like(src, bool)
    out[at] = selected
    return out


def restore_accents(g, old, box, em, signal, alpha):
    """Recover diagram lines or specks in the outer margin of one text column.

    Require a strong, centred line of print, a detached light halo with very
    weak text support, and actual damage to a dark core. Thin ruby stays
    excluded by the halo, isolation and text-confidence tests.
    """
    l, t, r, d = box
    side = round(em * 0.37)
    x0 = max(0, l - side)
    at = np.s_[t:d, x0 : r + side]
    img = g[at]
    erased = old[at]
    prob = signal[at]
    dark = img < 128
    central = dark & (prob > 229)
    if central.sum() < 0.68 * em**2:
        return
    cy, cx = np.where(central)
    left, right = np.quantile(cx, [0.004, 0.996])
    if cy.max() - cy.min() < 2.4 * em or not 0.56 * em < right - left < 1.37 * em:
        return
    if abs((left + right) * 0.5 + x0 - (l + r) * 0.5) > 0.20 * em:
        return
    n, idx, st, _ = cv.connectedComponentsWithStats((img < 243).astype("uint8"))
    mask = np.zeros_like(img, bool)
    for j, (x, y, w, h, m) in enumerate(st):
        if not j or x < 1 or y < 1 or x + w >= img.shape[1] or y + h >= img.shape[0]:
            continue
        if w > 0.59 * em or max(w, h) > 1.32 * em or min(w, h) < 0.123 * em:
            continue
        if not (x + w <= left + 0.09 * em or x >= right - 0.09 * em):
            continue
        part = idx == j
        core = part & dark
        if (
            core.sum() < 0.0025 * em**2
            or core.sum() > 0.33 * m
            or prob[part].mean() > 78
        ):
            continue
        if (erased[core] > 224).mean() < 0.82 or (prob[core] > 222).mean() > 0.12:
            continue
        if (part & expand(central, 2)).any():
            continue
        if (part & (alpha[at] > 0)).any():
            continue
        mask |= part
    if not mask.any():
        return
    out = np.zeros(g.shape, bool)
    out[at] = mask
    out[:, :l] = False
    out[:, r:] = False
    return out


def edge_colour(src, b, title, alpha):
    # A white rectangular type plate can cut a colour accent in half.
    # Only restore vivid connected artwork continuing across its border.
    if (src[title].min(axis=1) > 228).mean() < 0.60:
        return
    thin = expand(title, max(5, b["size"] * 0.20)) & ~title
    colour = np.ptp(src, axis=2) > 71
    inside = colour & title
    if inside.sum() < 32 or not (colour & thin).any():
        return
    n, ids, st, _ = cv.connectedComponentsWithStats(colour.astype("uint8"))
    amount = np.bincount(ids[thin], minlength=n)
    valid = (amount > 20) & (st[:, 4] > 0.10 * b["size"] ** 2)
    valid[0] = False
    mask = expand(valid[ids], max(3, 0.055 * b["size"])) & title
    mask &= title
    if not mask.any():
        return
    return mask


def paper_shape(src, b):
    # Interior paper must form one dominant connected sheet. Reconstruct
    # narrow character strokes that touch the rim by closing that sheet only.
    x, y, r, d = pxbox(b, src.shape[1], src.shape[0])
    n, ids, st, _ = cv.connectedComponentsWithStats(
        (src > 210).astype("uint8"), connectivity=8
    )
    a = np.bincount(ids[y:d, x:r].ravel(), minlength=n)
    a[0] = 0
    j = int(a.argmax())
    if (
        j == 0
        or a[j] < 0.21 * (r - x) * (d - y)
        or st[j, 4] > max((d - y) * (r - x) * 7, src.size * 0.055)
    ):
        return
    m = ids == j
    return m


def paper_counter(g, sheet, em):
    """Recover a small white pocket behind an antialiased pinch point.

    A thin gap between the bubble and its first glyph can drop just below
    the paper threshold. A second connectivity pass may recover *white*
    pixels through that gap, never paint the intervening grey pixels.
    """
    if not sheet.any():
        return sheet
    n, labels = cv.connectedComponents((g >= 200).astype("uint8"))
    live = np.bincount(labels[sheet], minlength=n) > 0
    live[0] = False
    pocket = live[labels] & ~sheet & (g > 210)
    if not max(4, 0.04 * em**2) <= pocket.sum() <= 0.15 * sheet.sum():
        return sheet
    if (pocket & ~expand(sheet, min(32, 0.95 * em))).any():
        return sheet
    return sheet | pocket


def paper_text(g, field, b, prob, tilted):
    h, w = g.shape
    l, t, r, d = pxbox(b, w, h)
    em = b["size"]
    # A fixed label may have been set smaller than its source type.
    margin = max(0.43 * (d - t), 1.7 * em) if tilted else 0.78 * (r - l)
    at = roi(bounds(b, g.shape, margin + 10))
    allow = region(b, g.shape, margin)[at]
    sheet = field[at]
    if not tilted:
        sheet = paper_counter(g[at], sheet, em)
    rad = max(4, min(12, round(min(r - l, d - t) * 0.145)))
    closed = close(sheet, rad)
    # Fill counters and detached glyphs embedded inside the paper.
    contours, _ = cv.findContours(
        closed.astype("uint8"), cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE
    )
    interior = cv.drawContours(closed.astype("uint8"), contours, -1, 1, -1) > 0
    if tilted:
        # Recover the last glyph where the edge of an angled sign is cropped
        # by a vertical frame. A long, straight black wall must be visible.
        direction = np.arange(interior.shape[1])
        extent = np.max(sheet * direction, axis=1)
        end = int(np.quantile(extent[extent > 0], 0.92)) if (extent > 0).any() else 0
        if (
            end
            and end + 3 < len(direction)
            and (g[at][:, end + 2] < 90).mean() > 0.84
            and (extent == end).mean() > 0.2
        ):
            limit = (direction <= end) & (direction > end - max(5, em * 0.88))
            interior |= limit[None, :] & (extent > 0)[:, None]
    signal = (g[at] < 188) & interior & allow & (prob[at] > 137)
    if tilted:
        # Strong slanted frame rules bracket the print. Do not join
        # unattached neighbouring lines on the other side of a rule.
        signal &= region(b, g.shape, max(0.36 * (d - t), 0.90 * em))[at]
    core = signal & ~sheet
    if core.sum() < max(10, em**2 * 0.065):
        return
    n, ids, stats, _ = cv.connectedComponentsWithStats(
        ((g[at] < 180) & interior & allow).astype("uint8")
    )
    bins = np.bincount(ids[core], minlength=n)
    ok = (bins > 1) & (bins > stats[:, 4] * 0.31)
    ok[0] = False
    if tilted:
        ok &= np.maximum(stats[:, 2], stats[:, 3]) < em * 2.9
        # Match projected line centres after undoing the label rotation.
        angle = np.deg2rad(b.get("angle", 0))
        u = stats[:, 0] + stats[:, 2] * 0.5 + at[1].start - (l + r) / 2
        v = stats[:, 1] + stats[:, 3] * 0.5 + at[0].start - (t + d) / 2
        ok &= np.abs(v * np.cos(angle) - u * np.sin(angle)) < 0.5 * (d - t) + max(
            0.62 * em, 0.18 * (d - t)
        )
    else:
        cx = stats[:, 0] + stats[:, 2] * 0.5 + at[1].start
        cy = stats[:, 1] + stats[:, 3] * 0.5 + at[0].start
        if b.get("fixedBox"):
            # Two balloons can share a single white interior. An angular
            # notch in their common edge does not belong to either text.
            ok &= np.abs(cx - (l + r) * 0.5) < (r - l) * 0.30
        ok &= (
            (cx > l - 0.15 * em)
            & (cx < r + 0.15 * em)
            & (cy > t - 0.60 * em)
            & (cy < d + 0.12 * em)
        )
    chars = ok[ids]
    clean = expand(chars, max(2, 0.048 * em)) & interior
    if not chars.any():
        return
    xy = np.zeros(g.shape, bool)
    xy[at] = chars
    area = np.zeros(g.shape, bool)
    area[at] = clean
    surface = np.zeros(g.shape, bool)
    surface[at] = interior
    return xy, area, surface


def recenter(ink, aperture, sheet, letters, b):
    # Carry an already shaped run as one unit. Its text cannot change.
    # A fixed box can move only inside itself and a manual lock never moves.
    pos = np.where(aperture & (ink[:, :, 3] > 35))
    if not len(pos[0]):
        return
    x, y, r, d = pos[1].min(), pos[0].min(), pos[1].max() + 1, pos[0].max() + 1
    patch = ink[y:d, x:r]
    h, w = patch.shape[:2]
    if b.get("fixedBox") and b.get("kind") == "effect":
        l0, t0, r0, d0 = pxbox(b, aperture.shape[1], aperture.shape[0])
        factor = min(1.54, 0.66 * (r0 - l0) / w, 0.77 * (d0 - t0) / h)
        if factor > 1.12 or 0.75 <= factor < 0.96:
            patch = cv.resize(
                patch,
                None,
                fx=factor,
                fy=factor,
                interpolation=cv.INTER_CUBIC if factor > 1 else cv.INTER_AREA,
            )
            h, w = patch.shape[:2]
    if h < 3 or w < 3:
        return
    a = patch[:, :, 3] > 35
    if not a.any():
        return
    dest = sheet.copy()
    if b.get("fixedBox"):
        dest &= aperture
    dx, dy, dw, dh = cv.boundingRect(letters.astype("uint8"))
    origin = np.array([dx + dw / 2, dy + dh / 2])
    left, top, right, bottom = bounds(b, sheet.shape, max(16, 0.6 * b["size"]))
    inside = dest[top:bottom, left:right]
    if inside.shape[0] < h or inside.shape[1] < w:
        return
    edge = cv.distanceTransform(inside.astype("uint8"), cv.DIST_L2, 5)
    # Score actual strokes, so a pointed balloon tail cannot distort centring.
    miss = cv.matchTemplate(
        (edge < 2.45).astype("float32"), a.astype("float32"), cv.TM_CCORR
    )
    ys, xs = np.where(miss < 0.5)
    if len(xs) == 0:
        return
    X = left + xs + w * 0.5
    Y = top + ys + h * 0.5
    wt = (
        (X - origin[0]) ** 2
        + (Y - origin[1]) ** 2
        + 0.18 * ((X - (r + x) / 2) ** 2 + (Y - (y + d) / 2) ** 2)
    )
    idx = int(wt.argmin())
    u, v = left + xs[idx], top + ys[idx]
    if abs(u - x) > b["size"] * 1.10 or abs(v - y) > b["size"] * 2.4:
        return
    return int(u), int(v), patch.copy()


def relocate(ink, rect, background, box, forbidden, scale=0.97):
    """A compact caption can slide within its own box around an illustration."""
    x, y, w, h = cv.boundingRect((rect & (ink[:, :, 3] > 0)).astype("uint8"))
    if not w or not h:
        return
    original = ink[y : y + h, x : x + w].copy()
    l, t, r, d = box
    view = background[t:d, l:r].astype("float32")
    invalid = forbidden[t:d, l:r].astype("float32")
    for i in range(5):
        ratio = scale * (0.957**i)
        a = cv.resize(
            original,
            (max(2, round(w * ratio)), max(2, round(h * ratio))),
            interpolation=cv.INTER_AREA,
        )
        ah, aw = a.shape[:2]
        if ah > d - t or aw > r - l:
            continue
        footprint = expand(a[:, :, 3] > 16, 2).astype("float32")
        blocked = cv.matchTemplate(invalid, footprint, cv.TM_CCORR)
        cost = cv.matchTemplate(view, footprint, cv.TM_CCORR) / max(1, footprint.sum())
        if (blocked < 0.5).any():
            yy, xx = np.indices(cost.shape)
            cost += (
                0.022
                * ((yy - (d - t - ah) / 2) ** 2 + (xx - (r - l - aw) / 2) ** 2)
                / max(1, h * w)
            )
            cost[blocked > 0.5] = 1e4
            best = cv.minMaxLoc(cost)
            u, v = best[2]
            return int(u + l), int(v + t), a
    return None


def intervene(layers, blocks, get_maps):
    src = layers["src"]
    g = gray(src)
    paper = layers["paper"]
    ink = layers["text"]
    out = layers["A"]
    alpha = ink[:, :, 3]
    h, w = g.shape
    history = {}
    attribution = np.zeros((h, w), np.uint16)
    detector = None

    def confidence():
        nonlocal detector
        if detector is None:
            a, b = get_maps()
            detector = np.maximum(a[:, :, 0], b[:, :, 0] * 0.85)
        return detector

    def on_art(b):
        return (
            b.get("kind") == "effect"
            and b.get("surface") == "tone"
            and b.get("fixedBox")
            and not b.get("angle")
            and not b.get("solid")
        )

    for b in sorted(blocks, key=lambda b: not on_art(b)):
        if (
            b.get("manual")
            or b.get("original")
            or b.get("graphic")
            or not b.get("text")
        ):
            continue
        em = b["size"]
        box = pxbox(b, w, h)
        l, t, r, d = box
        if min(r - l, d - t) <= 6:
            continue
        mode = ""
        move = None
        restricted = np.zeros((h, w), bool)
        for nb in blocks:
            if nb is b:
                continue
            mask = region(nb, g.shape)
            if (
                history.get(nb["key"], {}).get("mode") == "inset-note"
                and b.get("kind") == "display"
            ):
                mask &= expand(alpha > 0, 3)
            restricted |= mask
        if b.get("solid") and b.get("kind") == "caption" and b.get("bg") != "#101010":
            rect = region(b, g.shape)
            support = edge_colour(src, b, rect, alpha)
            if support is None:
                continue
            if (support & expand(alpha > 8, 3)).any():
                move = relocate(
                    ink, rect, np.zeros_like(g), box, expand(support, 3) | restricted
                )
                if move is None:
                    continue
            mode = "restore-edge"
        elif on_art(b) and em > 0.032 * w and d - t > 3.2 * em:
            # Large art SFX retain the original drawing. Place the Chinese
            # gloss on a quiet part of its own rectangle without a grey smear.
            rect = region(b, g.shape)
            rect &= ~restricted
            support = rect & ((paper != src).any(2))
            edges = cv.morphologyEx(g, cv.MORPH_GRADIENT, np.ones((3, 3), np.uint8))
            move = relocate(
                ink, rect, edges.astype("float32") / 255, box, restricted, 0.43
            )
            if move is None:
                continue
            mode = "inset-note"
        elif (
            b["surface"] == "paper"
            and b.get("vertical")
            and not b.get("locked")
            and not b.get("angle")
            and not (b.get("active") or b.get("retype"))
            and d - t > 2.05 * em
            and r - l > 1.85 * em
            and len(b["text"]) >= 4
        ):
            old = gray(paper)
            support = on_white(g, old, box, em)
            if support is not None:
                # Long rules with no source text evidence belong to a panel.
                if (confidence()[support] > 135).mean() < 0.35:
                    continue
                mode = "paper-rule"
            elif (
                not b.get("fixedBox")
                and b.get("lines") == 1
                and r - l < 2.65 * em
                and em > 0.032 * w
                and not re.search(r"[ぁ-ゖ]{5,}|[!！?？…]", b["text"])
            ):
                support = restore_accents(g, old, box, em, confidence(), alpha)
                if support is None:
                    continue
                mode = "restore-edge"
            else:
                continue
        else:
            tilted = (
                b.get("angle")
                and b.get("fixedBox")
                and b.get("kind") == "display"
                and not b.get("vertical")
                and b["surface"] in ("paper", "tone")
            )
            small = (
                b["surface"] == "paper"
                and b.get("vertical")
                and not b.get("angle")
                and b["kind"] in ("dialogue", "effect")
                and r - l < 0.086 * w
                and d - t > 1.43 * (r - l)
                and len(b["text"]) <= 4
                and len(b["zh"]) <= 4
                and not b.get("solid")
            )
            if not (small or tilted):
                continue
            rect = region(b, g.shape)
            bright = paper_shape(g, b)
            if bright is None:
                continue
            print_area = paper_text(g, bright, b, confidence(), tilted)
            if print_area is None:
                continue
            core, support, field = print_area
            residual = (gray(paper) < 174) & core
            # Repeated sounds in adjoining jagged bubbles should have
            # comparable type size. A large mismatch can place trailing
            # dots against a notch even with a completely clean background.
            pair = (
                small
                and b.get("fixedBox")
                and b["kind"] == "effect"
                and any(
                    nb is not b
                    and nb["kind"] == b["kind"]
                    and nb["text"] == b["text"]
                    and nb["zh"] == b["zh"]
                    and nb.get("fixedBox")
                    and nb["size"] < em * 0.65
                    and (rect & region(nb, g.shape, 0.25 * em)).any()
                    for nb in blocks
                )
            )
            if not pair and residual.sum() < (
                10 if tilted else max(12, 0.04 * core.sum())
            ):
                continue
            if small:
                if (g[core] < 117).mean() < 0.48:
                    continue
                move = recenter(ink, rect, field & ~restricted, core, b)
                if move is None:
                    continue
                mode = "small-bubble"
            else:
                mode = "slanted-panel"
        # All repairs keep a distance from other lettering. Overlaps can
        # only veto pixels, never expand the area considered printable.
        support &= ~restricted
        if not support.any():
            continue
        touched = support.copy()
        if move:
            x, y, part = move
            ph, pw = part.shape[:2]
            at = np.s_[y : y + ph, x : x + pw]
            old = rect & ((ink[:, :, 3] > 0) | (paper != src).any(axis=2))
            if (restricted & rect & (alpha > 0)).any() or (
                restricted[at] & (part[:, :, 3] > 0)
            ).any():
                continue
            old &= ~restricted
            touched |= old
            touched[at] |= part[:, :, 3] > 0
            ink[rect] = 0
            if mode != "restore-edge":
                paper[old] = src[old]
            ink[at] = part
        if mode in ("restore-edge", "inset-note"):
            paper[support] = src[support]
        else:
            paper[support] = 255
        a = ink[touched, 3:].astype("uint16")
        out[touched] = (
            (paper[touched] * (255 - a) + ink[touched, :3] * a + 127) // 255
        ).astype("uint8")
        attribution[touched] = int(b["key"])
        b["locked"] = True
        history[b["key"]] = dict(
            mode=mode,
            pixels=int(touched.sum()),
            box=cv.boundingRect(touched.astype("uint8")),
        )
        if move:
            history[b["key"]]["hotspot"] = [x, y, x + pw, y + ph]
    return history, attribution
