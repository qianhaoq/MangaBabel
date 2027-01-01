"""Resolve ink, outlines, nearby print and frames in the source raster at its native scale."""

import numpy as np
import cv2 as cv
from prepare import gray, region, bounds


def disk(r):
    r = max(0, int(round(r)))
    return cv.getStructuringElement(cv.MORPH_ELLIPSE, (r * 2 + 1, r * 2 + 1))


def expand(m, r):
    return cv.dilate(m.astype("uint8"), disk(r)) != 0


def shrink(m, r):
    return cv.erode(m.astype("uint8"), disk(r)) != 0


def close(m, r):
    return cv.morphologyEx(m.astype("uint8"), cv.MORPH_CLOSE, disk(r)) != 0


def yx(m):
    return np.where(m)


def aabb(m):
    ys, xs = np.where(m)
    if not len(ys):
        return [0, 0, 0, 0]
    return [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]


def roi(box):
    x, y, r, d = box
    return np.s_[y:d, x:r]


def rgbcolor(rgb, inside):
    q = rgb[inside].astype(np.float32)
    return (q.max(1) - q.min(1) > 22).mean() > 0.08


def run_ink(source, b, maps):
    shape = source.shape[:2]
    h, w = shape
    em = b["size"]
    at = roi(bounds(b, shape, max(24, em * 0.76)))
    rgb = source[at]
    g = gray(rgb)
    # The rotated rectangle specifies ownership, never an opaque paint region.
    inner = region(b, shape)[at]
    near = region(b, shape, max(4, 0.2 * em))[at]
    glob, tiles = [x[at].astype(np.float32) / 255 for x in maps]
    prob = np.maximum(glob[:, :, 0], tiles[:, :, 0] * 0.85)
    line = np.maximum(glob[:, :, 1], tiles[:, :, 1] * 0.82)
    is_color = rgbcolor(rgb, inner)
    bright = (rgb.min(axis=2) > 222) & (rgb.max(2) - rgb.min(2) < 31)
    reverse = bool(is_color and bright[inner].mean() > 0.043 and not b["vertical"])
    if b.get("solid") and b.get("bg") == "#101010":
        reverse = True
    printmode = "light" if reverse else "dark"
    fg = bright if reverse else g < 129
    # A printed stroke can touch a frame. Separate long, straight rules before
    # finding components. Full black art inside the box is not a frame.
    n = max(9, int(2.25 * em), round(0.07 * w))
    fence = np.zeros(g.shape, bool)
    if b["face"] == "hand":
        for k in [(n, 1), (1, n)]:
            rule = (
                cv.morphologyEx(
                    (g < 112).astype("uint8"), cv.MORPH_OPEN, np.ones(k, np.uint8)
                )
                > 0
            )
            rule &= ~cv.morphologyEx(
                rule.astype("uint8"), cv.MORPH_OPEN, disk(max(4, em * 0.22))
            ).astype(bool)
            fence |= rule & (prob < 0.59)
        fg &= ~fence
    count, cc, stats, centers = cv.connectedComponentsWithStats(
        fg.astype(np.uint8), connectivity=8
    )

    def sums(m):
        return np.bincount(cc.ravel(), weights=m.ravel(), minlength=count)

    areas = stats[:, 4].astype(float)
    inside = sums(inner) / areas
    affinity = sums(prob) / areas
    affinity2 = sums(line) / areas
    nearby = sums(near) / areas
    # Components entering the crop are usually art or a panel, not print.
    l, t, dw, dh = stats[:, :4].T
    extent = np.maximum(dw, dh)
    small = np.minimum(dw, dh)
    contained = (l > 0) & (t > 0) & (l + dw < g.shape[1]) & (t + dh < g.shape[0])
    widthOK = (extent < em * 1.76) | ((extent < em * 2.77) & (affinity > 0.49))
    belongs = (inside > 0.44) | ((nearby > 0.80) & (affinity > 0.50))
    density = areas / (dw * dh)
    basic = contained & (areas >= max(2, em * 0.027)) & widthOK & belongs
    if reverse:
        selected = (
            basic
            & ((inside > 0.72) | (affinity > 0.36))
            & ((density > 0.1) | (affinity > 0.45))
        )
    else:
        selected = basic & (
            (affinity > 0.45)
            | ((affinity > 0.20) & (affinity2 > 0.15))
            | ((affinity > 0.10) & (affinity2 > 0.4))
        )
        selected &= (density > 0.10) | (affinity > 0.7)
    # Long dashes and silent trails can be several character widths long.
    longshape = (
        (extent < em * 5.4)
        & (extent > 1.55 * em)
        & (small < extent * 0.34)
        & (affinity > 0.50)
        & (inside > 0.80)
        & contained
    )
    finebar = (
        (extent > em * 0.51)
        & (small < extent * 0.22)
        & (density > 0.49)
        & (inside > 0.91)
        & (affinity > 0.25)
        & (extent < em * 1.49)
        & contained
    )
    if not reverse:
        selected |= longshape | finebar
    selected[0] = False
    core = selected[cc]
    # Rescue small punctuation, furigana and diacritics near accepted glyphs
    # using the same-polarity and high line-support tests.
    close_to = expand(core, em * 0.62)
    close_ratio = sums(close_to) / areas
    small_frag = (
        basic
        & (close_ratio > 0.4)
        & (extent < em * 0.51)
        & (inside > 0.83)
        & (density > 0.18)
    )
    add = small_frag & ((affinity > 0.14) | (affinity2 > 0.37))
    add[0] = False
    core |= add[cc]
    if b["vertical"] and em >= 0.045 * w and not is_color:
        # Distractor text and thin hatch lines are easy to pick up on top of cards.
        # Differentiate the thick display face from inset microprint.
        width = np.zeros(count)
        dist = cv.distanceTransform(fg.astype("uint8"), cv.DIST_L2, 5)
        np.maximum.at(width, cc.ravel(), dist.ravel())
        heavy = width >= em * 0.065
        if (
            areas[heavy & selected].sum() / max(1, areas[selected].sum()) > 0.52
            and np.sum(heavy & selected) >= 2
        ):
            small_type = (
                (width < em * 0.044) & (extent < em * 0.43) & (areas < em**2 * 0.032)
            ) | ((sums(g) / areas > 77) & (width < em * 0.080))
            halo = cv.dilate((g > 242).astype("uint8"), disk(max(2, em * 0.055)))
            pointed = (
                (sums(halo) / areas > 0.52) & (affinity > 0.67) & (sums(g) / areas < 82)
            )
            core &= (~small_type | pointed)[cc]
            core &= ((inside > 0.30) | (small > em * 0.48))[cc]
    if "extension" in b:
        # A narrow outline, cheek mark or nearby hatch must not become a
        # letter simply because the column detector extended its lower end.
        x0, y0, x1, y1 = b["extension"]["axis"]
        ox, oy = bounds(b, shape, max(24, em * 0.76))[:2]
        reliable = (sums(g) / areas < 54) & (affinity > 0.53) & (density > 0.18)
        reliable &= (centers[:, 0] + ox > x0 - 0.12 * em) & (
            centers[:, 0] + ox < x1 + 0.12 * em
        )
        reliable &= (centers[:, 1] + oy > y0 - 0.19 * em) & (
            centers[:, 1] + oy < y1 + 0.19 * em
        )
        # A small detached speed mark or a sweat drop can receive strong
        # detector support while being much thinner than the type.
        reliable &= (density > 0.31) | (sums(g) / areas < 36)
        reliable[0] = False
        core &= reliable[cc]
    if reverse:
        pure = sums(rgb.min(axis=2) > 243)
        core &= ((pure > 0.18 * areas) | (affinity > 0.52))[cc]
    if em > 0.088 * w and not reverse:
        # Suppress specks on neighbouring line art next to oversize lettering.
        core &= ~((areas < 0.009 * em * em) & (affinity < 0.88) & (affinity2 < 0.55))[
            cc
        ]
    # Thin panel hatching on light paper often crosses a dramatic aside.
    # Compare stem width and black-point to the main strokes before treating a
    # high segmentation score as print. A small Japanese dot must survive.
    protect_art = np.zeros_like(core)
    if (
        not is_color
        and not b.get("grouped")
        and b["vertical"]
        and em > 0.031 * w
        and em < 0.085 * w
        and (g[inner] > 240).mean() > 0.47
    ):
        dist = cv.distanceTransform(fg.astype("uint8"), cv.DIST_L2, 5)
        widths = np.zeros(count)
        np.maximum.at(widths, cc.ravel(), dist.ravel())
        group = selected & (areas > 0.038 * em**2)
        if np.any(group):
            typical = float(np.median(widths[group]))
            black = sums(g) / areas
            darkness = np.median(black[group])
            weak = (
                (widths < typical * 0.835)
                & (black > darkness + 22.0)
                & (extent > em * 0.137)
                & (affinity < 0.94)
            )
            slim = (
                (widths < typical * 0.65)
                & (black > darkness + 7.0)
                & (extent > em * 0.18)
                & (affinity < 0.98)
            )
            evidence = (weak | slim) & selected
            # A single punctuation mark is not evidence of a mesh of strokes.
            # Avoid reducing the halo at a boundary with a black field.
            if (
                np.count_nonzero(evidence) >= 4
                and areas[evidence].sum() > 0.083 * em**2
                and ((g[inner] < 21) & ~core[inner]).mean() < 0.06
            ):
                core &= ~(weak | slim)[cc]
                anchors = (
                    fg
                    & ~core
                    & (
                        (weak | slim)
                        | (
                            (affinity < 0.28)
                            & (extent > em * 0.44)
                            & (areas > 0.012 * em**2)
                        )
                    )[cc]
                )
                protect_art = expand(anchors, max(1, em * 0.032)) & ~expand(
                    core, max(2, em * 0.042)
                )
    # Furigana sit outside the main stem distribution. Recover a small,
    # high-confidence neighbouring reading only if its local background is
    # light and it touches the type halo, not an arbitrary thin drawing.
    if (
        b.get("vertical")
        and not is_color
        and not reverse
        and b.get("kind") == "caption"
        and em < 0.087 * w
        and core.any()
    ):
        outer = expand(core, 0.39 * em)
        kana = (
            basic
            & (inside > 0.84)
            & (affinity > 0.62)
            & (extent < em * 0.58)
            & (extent > em * 0.08)
        )
        kana &= (sums(outer) / areas > 0.20) & (density > 0.11)
        light = cv.blur((g > 226).astype("float32"), (max(5, int(em * 0.27)),) * 2)
        kana &= sums(light) / areas > 0.30
        # Japanese readings form a compact vertical run on the right of a
        # main text track. Single speckles and long hatch marks do not.
        kana &= centers[:, 0] > np.percentile(np.nonzero(core)[1], 92) - 0.055 * em
        kana &= (
            (dw < 0.35 * em)
            & (dh < 0.41 * em)
            & (dw < dh * 1.98)
            & (sums(g) / areas > 60)
        )
        kana[0] = False
        idx = np.flatnonzero(kana)
        clustered = np.zeros_like(kana)
        if 1 < len(idx) <= 80:
            for i in idx:
                dist = np.abs(centers[idx] - centers[i])
                clustered[i] = (
                    (dist[:, 0] < 0.19 * em)
                    & (dist[:, 1] > 0.11 * em)
                    & (dist[:, 1] < 0.49 * em)
                ).any()
        core |= clustered[cc]
    if b.get("angle") and not is_color and not b.get("grouped"):
        # A thin cable coming from another direction shouldn't be erased as a
        # glyph just because it sits in the gap between angled characters.
        dt = cv.distanceTransform(fg.astype("uint8"), cv.DIST_L2, 5)
        widths = np.zeros(count)
        np.maximum.at(widths, cc.ravel(), dt.ravel())
        horizontal = (small > 0) & (extent > em * 0.19) & (areas > 0.008 * em**2)
        cable = horizontal & (
            (widths < em * 0.05) & (affinity < 0.88)
            | (widths < em * 0.072) & (affinity < 0.52)
        )
        core &= ~cable[cc]
    if (
        not b["vertical"]
        and not is_color
        and not b.get("grouped")
        and not b.get("angle")
        and int(b.get("lines", 1)) == 1
    ):
        # A single horizontal caption with generous vertical padding can
        # catch a bumper, sill or cable just above its baseline. Do not give
        # tilted fragments outside the line to the background model.
        anchor = selected & (inside > 0.92) & (dh > 0.48 * em) & (affinity > 0.76)
        if np.count_nonzero(anchor) >= 4:
            axis = float(np.median(centers[anchor, 1]))
            allowed = (np.abs(centers[:, 1] - axis) < 0.72 * em) | (inside > 0.985)
            core &= allowed[cc]
    # CTD predicts strokes rather than their keylines. Estimate a bounded
    # outer margin relative to original type, capped for large display faces.
    rim = max(2.1, min(em * 0.122, w * 0.0074))
    if is_color:
        rim = min(em * 0.188, w * 0.011) if not reverse else em * 0.050
    if b.get("grouped"):
        rim = max(1.6, em * 0.082)
    if b["surface"] == "paper" and b["density"] < 0.10:
        rim = max(1, em * 0.04)
    if b["face"] == "hand":
        rim = min(em * 0.153, 5.2 * w / 1096)
    if (
        not reverse
        and not is_color
        and not b.get("grouped")
        and 0.02 * w < em < 0.036 * w
    ):
        rim = em * 0.153
    # keep thin neighbouring drawing outside the native outline intact
    mask = expand(core, rim + 1)
    # Handle hollow counterforms and coloured inline lettering conservatively.
    if reverse or is_color:
        contours, _ = cv.findContours(
            core.astype(np.uint8), cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE
        )
        core = cv.drawContours(core.astype("uint8"), contours, -1, 1, -1).astype(bool)
        mask = expand(core, rim + 1)
    if reverse:
        # Include diacritics if they have the same warm bloom as the display type.
        warm = (rgb[:, :, 0].astype(float) - rgb[:, :, 2] > 43) & (rgb[:, :, 0] > 145)
        extra = (
            expand(core, em * 0.15)
            & near
            & (rgb.min(2) > 183)
            & (rgb[:, :, 0] > 226)
            & expand(warm, em * 0.09)
        )
        mask |= expand(extra, max(1, em * 0.033))
    if not is_color and not b.get("grouped"):
        # Ink can be wrapped in a white contour that is wider than the black
        # stem. Chase only local highlights, close tiny voids, preserve fences.
        high = g > 238
        fringe = (
            high
            & expand(core, max(4, min(0.26 * em, 0.011 * w)))
            & expand(~high, max(2, round(0.08 * em)))
        )
        mask |= expand(fringe, max(2, min(3, em * 0.061)))
        mask = close(mask, min(4, max(1, em * 0.068)))
        # Pinholes can leak letters into the model even if the outer edge is clear.
        nk, ids, st, _ = cv.connectedComponentsWithStats((~mask).astype(np.uint8))
        smallgaps = st[:, 4] < (em * 0.27) ** 2
        smallgaps[0] = False
        mask |= smallgaps[ids]
        mask &= ~fence
    if b["surface"] == "paper" and b["density"] < 0.10 and not reverse:
        mask = expand(core, max(2, min(4, 0.065 * em)))
    if b.get("grouped"):
        mask = expand(core, max(3, em * 0.123))
    mask &= ~protect_art
    support = (prob > 0.70) & fg & inner
    skipped = support & ~expand(core, 1)
    missed = float(skipped.sum() / max(1, int(support.sum())))
    full = np.zeros(shape, bool)
    full[at] = mask
    ink = np.zeros(shape, bool)
    ink[at] = core
    other = np.zeros(shape, bool)
    other[at] = skipped
    extra = dict(
        polarity=printmode,
        color=bool(is_color),
        rim=round(rim, 1),
        core=int(core.sum()),
        pixels=int(mask.sum()),
        uncovered=round(missed, 4),
        bbox=aabb(ink),
        components=int(np.count_nonzero(selected)),
    )
    return full, ink, other, extra


def masks(source, blocks, maps):
    size = source.shape[:2]
    result = np.zeros(size, bool)
    core = result.copy()
    miss = result.copy()
    table = {}
    each = {}
    protected = np.zeros(size, bool)
    for b in blocks:
        if not b["active"]:
            protected |= region(b, size)
    for b in blocks:
        if not b["active"]:
            continue
        g, c, d, info = run_ink(source, b, maps)
        info["protected"] = int((g & protected).sum())
        g &= ~protected
        c &= ~protected
        table[b["key"]] = info
        each[b["key"]] = (g, c)
        result |= g
        core |= c
        miss |= d
    # Flat infill (a predeclared title plate) outranks a broad neighbour mask.
    # Do not let a nearby caption redraw a line of already removed small type.
    flat = np.zeros(size, bool)
    for b in blocks:
        if b.get("grouped"):
            flat |= each[b["key"]][0]
    if flat.any():
        for b in blocks:
            k = b["key"]
            if k in each and not b.get("grouped"):
                m, c = each[k]
                table[k]["sharedPixels"] = int((m & flat).sum())
                m &= ~flat
                c &= ~flat
    return result, core, miss & ~result, table, each
