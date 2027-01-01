"""Font-based Chinese typesetting for a transparent, independently editable layer.
An em grid keeps vertical CJK punctuation on axis. Measurements use source pixels.
"""

from functools import lru_cache
import math, re
import cv2 as cv
import numpy as np
from PIL import ImageFont
from fontTools.ttLib import TTFont
from prepare import obox, gray, bounds
from segments import roi, expand, disk
from scipy import ndimage as nd

FONTS = {
    "sans": "NotoSansSC-VF.ttf",
    "serif": "NotoSerifSC-VF.ttf",
    "hand": "LXGWWenKai-Medium.woff2",
}
TOKENS = re.compile(r"[！!？?]{1,3}|…{1,2}|—{1,2}|[0-9０-９]{1,2}|.", re.S)
BIG = 352
SS = 4


@lru_cache(maxsize=12)
def face(file, weight):
    ft = ImageFont.truetype(str(file), BIG)
    if weight:
        ft.set_variation_by_axes([weight])
    return ft


@lru_cache(maxsize=4)
def coverage(file):
    with TTFont(str(file)) as f:
        return set(f.getBestCmap().keys())


@lru_cache(maxsize=1024)
def glyph(file, weight, c):
    if ord(c) not in coverage(file):
        raise ValueError("Missing glyph " + c + " in " + str(file))
    font = face(file, weight)
    raw = font.getmask(c, mode="L")
    left, top, right, bottom = raw.getbbox()
    return (
        np.asarray(raw, dtype=np.uint8)
        .reshape(raw.size[::-1])[top:bottom, left:right]
        .copy()
    )


def units(token, vertical):
    if token.isspace():
        return 0.5
    if token[0] == "…":
        return 1.29 if len(token) == 2 else 0.90
    if token[0] == "—":
        return 1.61 if len(token) == 2 else 0.98
    if token[0] in "！？!?":
        return 1.02 if vertical else 0.485 * len(token)
    if token in "。，、：；,.":
        return 0.41 if vertical else 0.47
    if token in "（）《》「」":
        return 0.61
    if all(ch.isdigit() for ch in token):
        return 1.00 if vertical else 0.574 * len(token)
    return 1.0


def box_metrics(core, b):
    """Robust source glyph extents in a deskewed coordinate system."""
    (cx, cy), (w, h), ang = obox(b, core.shape)
    a = math.radians(ang)
    c, s = math.cos(a), math.sin(a)
    ys, xs = np.where(core)
    x = (xs - cx) * c + (ys - cy) * s + w * 0.5
    y = (ys - cy) * c - (xs - cx) * s + h * 0.5
    if len(x) < 8:
        return (w * 0.1, h * 0.1, w * 0.9, h * 0.9), [], 0.0
    xlo, xhi = np.quantile(x, [0.006, 0.994])
    ylo, yhi = np.quantile(y, [0.004, 0.996])
    keep = (x >= -w * 0.05) & (x < 1.05 * w) & (y > -0.1 * h) & (y < h * 1.1)
    tracks = []
    if b["vertical"]:
        xx = x[keep].round().astype(int)
        yy = y[keep]
        proj = np.bincount(xx.clip(0, int(w)), minlength=int(w) + 1)
        valid = nd.binary_closing(
            proj >= max(1, round(h * 0.006)), np.ones(max(2, round(0.057 * b["size"])))
        )
        pieces = nd.find_objects(nd.label(valid)[0])
        for (piece,) in pieces[::-1]:
            q = (xx >= piece.start) & (xx < piece.stop)
            if q.sum() and piece.stop - piece.start > b["size"] * 0.31:
                tracks.append(
                    [
                        piece.start,
                        piece.stop,
                        float(np.quantile(yy[q], 0.017)),
                        float(np.quantile(yy[q], 0.985)),
                    ]
                )
        # A low-density gutter sometimes disappears after two keylines touch.
        # Reconstruct missing axes ONLY if each column has genuine support.
        num = int(b.get("lines", 1))
        if b.get("angle") and num > 1 and len(tracks) < num and len(xx):
            u = np.linspace(xlo, xhi, num + 1)
            bins = []
            for a1, a2 in reversed(list(zip(u, u[1:]))):
                q = (xx >= a1) & (xx < a2)
                if q.sum() > 0.04 * len(xx):
                    bins.append(
                        [
                            round(a1),
                            round(a2),
                            float(np.quantile(yy[q], 0.02)),
                            float(np.quantile(yy[q], 0.982)),
                        ]
                    )
            if len(bins) == num:
                tracks = bins
    raw = core[roi(bounds(b, core.shape, b["size"] * 0.1))]
    dt = cv.distanceTransform(raw.astype(np.uint8), cv.DIST_L2, 5)
    mx = dt[(dt == cv.dilate(dt, np.ones((3, 3), np.uint8))) & (dt > 1.1)]
    stem = (2 * np.percentile(mx, 57) - 0.65) / b["size"] if len(mx) > 8 else 0.087
    return tuple(map(float, (xlo, ylo, xhi, yhi))), tracks, float(stem)


def design(b, info, core, factor=1.0):
    wpage = core.shape[1]
    ((cx, cy), (w, h), angle) = obox(b, core.shape)
    vertical = b["vertical"]
    metrics, tracks, stem = box_metrics(core, b)
    l, t, r, d = metrics
    lines = [
        TOKENS.findall(line.strip()) for line in b["zh"].splitlines() if line.strip()
    ]
    if not lines or not all(lines):
        raise ValueError("empty text")
    if "".join("".join("".join(row) for row in lines).split()) != "".join(
        b["zh"].split()
    ):
        raise ValueError("script changed")
    n = len(lines)
    source = max(1, b["size"])
    title = vertical and n == 1 and b.get("bold") and source > wpage * 0.092
    caption = b.get("kind") == "caption"
    grouped = info["mode"] == "paper-note"
    reverse = info["polarity"] == "light"
    outlined_color = info["color"] and not reverse
    retype = info["mode"] == "retype"
    paper = info["mode"] in ("paper", "retype")
    hand = b.get("face") == "hand"
    serif = b.get("face") == "mincho" or (reverse and w / h < 4.8)
    family = "hand" if hand else "serif" if serif else "sans"
    if hand:
        weight = 0
    elif title:
        weight = 893
    elif outlined_color:
        weight = 900
    elif reverse:
        weight = 790 if serif else 930
    elif serif:
        weight = 570
    elif grouped:
        weight = 735 if b.get("bold") else 595
    elif b.get("bold"):
        weight = (768 if not vertical else 815) if caption or paper else 717
    else:
        weight = int(np.clip(450 + 1450 * stem, 535, 696))
    weight = min(900, weight)
    keyline = 0.038 if title else 0.078 if serif else 0.100 if hand else 0.088
    if paper or grouped or reverse:
        keyline = 0.0
    if vertical and keyline and n > 1 and b.get("bold") and not outlined_color:
        keyline = 0.079
    if not vertical and not grouped and not reverse:
        keyline = 0.089
    if info["mode"] == "gradient" and b["size"] < wpage * 0.04:
        keyline = 0.116
    # A locked line break in the reviewed text is binding. All lines share
    # one weight and one em, including punctuation and the long dash.
    tracking = 0.005 if title else 0.034 if grouped else 0.025 if vertical else 0.025
    raw_units = [sum(units(a, vertical) for a in line) for line in lines]
    linegap = 1.26 if vertical else 1.18
    linegap = 1.255 if serif else linegap
    if grouped:
        linegap = 1.215
    uv, across = (h, w) if vertical else (w, h)
    lengths = [q + tracking * (len(line) - 1) for q, line in zip(raw_units, lines)]
    u_fit = uv * 0.96 / (max(lengths) + keyline * 1.85)
    v_fit = across * 0.97 / (1 + (n - 1) * linegap + keyline * 1.68)
    # Keep a large title close to the original footprint, choose dialogue
    # type proportionally to an observed column where enough evidence exists.
    observed = 0.0
    if vertical and len(tracks) == b.get("lines", 0):
        observed = float(np.median([b1 - a1 for a1, b1, _, _ in tracks]))
    if title:
        cap = min(0.995 * uv / len(lines[0]), source * 1.18)
    elif grouped:
        cap = source * 1.08
    elif reverse or outlined_color:
        cap = source * 1.20
    elif not vertical:
        cap = source * 1.10
    elif hand:
        cap = source * 1.03
    elif n == 1 and len(lines[0]) <= 2 and b.get("bold"):
        cap = source * 1.36
    elif observed:
        cap = float(np.clip(observed * 1.27, source * 0.86, source * 1.12))
    else:
        cap = source * 1.03
    if retype:
        cap = source
    if outlined_color:
        cap = source * 1.055
    if title:
        cap = source * 1.094
    if not vertical and reverse and not serif:
        cap = 0.91 * u_fit
    em = min(u_fit, v_fit, cap) * factor
    if em < 8:
        raise ValueError("too small to typeset with confidence")
    if not vertical and reverse and not serif:
        stretch = min(1.23, h * 0.78 / em)
    else:
        stretch = 1.0
    if vertical and n > 1:
        linegap = float(
            np.clip(
                ((r - l) / em - 1.0) / (n - 1),
                1.20,
                min(1.51, (across * 0.98 / em - 1 - keyline * 1.8) / (n - 1)),
            )
        )
    # Increase the distance between characters in a short translation only a little.
    if max(lengths) > 1 and factor > 0.999 and not retype:
        track = (
            min(uv * 0.95, (d - t) if vertical else (r - l)) / em - max(lengths)
        ) / max(1, max(len(x) for x in lines) - 1)
        tracking += min(
            0.087 if vertical else 0.143 if reverse else 0.062, max(0, track)
        )
    lengths = [q + tracking * (len(line) - 1) for q, line in zip(raw_units, lines)]
    maxlen = max(lengths) * em
    across_extent = (1 + (n - 1) * linegap) * em
    Vspace = max(0, (across - across_extent) / 2)
    if vertical:
        ideal = (l + r) / 2
        if n == 1 and len(tracks) == 1:
            ideal = (tracks[0][0] + tracks[0][1]) / 2
    else:
        ideal = (t + d) / 2
    shift_v = float(np.clip(ideal - across / 2, -Vspace * 0.65, Vspace * 0.65))
    if grouped:
        shift_v = 0.0
    Uspace = max(0, uv - maxlen)
    start = t if vertical else l
    center = (t + d) / 2 if vertical else (l + r) / 2
    if not vertical or title or n == 1:
        origin = float(np.clip(center - maxlen / 2, Uspace * 0.14, Uspace * 0.86))
    else:
        origin = float(
            np.clip(
                (start - 0.02 * em) * 0.8 + Uspace * 0.13, Uspace * 0.18, Uspace * 0.70
            )
        )
    if grouped or retype:
        origin = Uspace * 0.5
    if reverse:
        origin = Uspace * 0.5
    # Offset two columns only on asymmetric oblique display text. The
    # source projection decides which starts lower. Do not move regular speech.
    starts = [origin] * n
    if vertical and n > 1 and angle and caption:
        if len(tracks) == n:
            for j, track in enumerate(tracks):
                inset = em * (0.13 if outlined_color else 0.077)
                target = 0.5 * (track[2] + track[3] - em * lengths[j])
                if j == n - 1 and track[2] > uv * 0.12:
                    target = track[3] - em * (lengths[j] - 0.04)
                elif j == 0 and track[2] < uv * 0.21:
                    target = min(target, 0.6 * track[2] + 0.12 * uv)
                starts[j] = float(
                    np.clip(target, inset, max(inset, uv - em * lengths[j] - inset))
                )
        elif Uspace > em * 1.8:
            for j in range(n):
                starts[j] = 0.14 * em + Uspace * 0.78 * j / (n - 1)
    if retype and n > 1 and all(len(row) > 1 for row in lines):
        starts = [Uspace * 0.42] * n
    if not vertical and n > 1:
        starts = [origin + 0.5 * (maxlen - s * em) for s in lengths]
    outline = max(1.55, min(wpage * 0.0067, em * keyline)) if keyline else 0.0
    return dict(
        angle=angle,
        w=w,
        h=h,
        cx=cx,
        cy=cy,
        em=em,
        family=family,
        weight=weight,
        vertical=vertical,
        lines=lines,
        across=across,
        shift_v=shift_v,
        linegap=linegap,
        starts=starts,
        tracking=tracking,
        stretch=stretch,
        title=title,
        outlined_color=outlined_color,
        grouped=grouped,
        reverse=reverse,
        outline=outline,
        stem=stem,
        tracks=tracks,
        uv=uv,
        lengths=lengths,
    )


def paste(dest, src, x, y):
    h, w = src.shape
    l, t = round(x - w / 2), round(y - h / 2)
    if l < 0 or t < 0 or l + w > dest.shape[1] or t + h > dest.shape[0]:
        raise ValueError("clipped glyph")
    v = dest[t : t + h, l : l + w]
    np.maximum(v, src, out=v)


def lettermask(file, weight, c, em, kx=1.0, ky=1.0):
    if ord(c) not in coverage(file):
        file = file.parent / FONTS["sans"]
        weight = 600
    a = glyph(file, weight, c)
    h, w = a.shape
    return cv.resize(
        a,
        (max(1, round(w * em * kx / BIG)), max(1, round(h * em * ky / BIG))),
        interpolation=cv.INTER_AREA if em < BIG else cv.INTER_CUBIC,
    )


def add_glyph(dest, file, weight, token, cx, cy, size, vertical, stretch, title=False):
    if token.isspace():
        return
    if token[0] in "…—":
        v = units(token, vertical) * size
        if token[0] == "…":
            n = max(3, len(token) * 3)
            for q in np.linspace(-v * 0.425, v * 0.425, n):
                center = (cx, cy + q) if vertical else (cx + q, cy)
                cv.circle(
                    dest,
                    tuple(map(round, center)),
                    max(2, round(size * 0.068)),
                    255,
                    -1,
                    cv.LINE_AA,
                )
        else:
            span = v * 0.49
            a = (cx, cy - span) if vertical else (cx - span, cy)
            b = (cx, cy + span) if vertical else (cx + span, cy)
            cv.line(
                dest,
                tuple(map(round, a)),
                tuple(map(round, b)),
                255,
                max(2, round(size * 0.064)),
                cv.LINE_AA,
            )
    elif token[0] in "！？!?":
        n = len(token)
        pitch = (0.43 if n == 2 else 0.296) * size if vertical else size * 0.445
        for k, c in enumerate(token):
            scale = 0.86 if n == 3 else 0.96
            g = lettermask(
                file,
                weight,
                c,
                size,
                scale * (0.86 if n == 3 else 1),
                scale * (0.91 if stretch > 1.04 else stretch),
            )
            if n >= 2 and (vertical or stretch > 1.04):
                shear = -0.19
                gh, gw = g.shape
                ext = round(abs(shear) * gh)
                g = cv.warpAffine(
                    g,
                    np.float32([[1.0, shear, ext], [0.0, 1.0, 0.0]]),
                    (gw + ext, gh),
                    flags=cv.INTER_CUBIC,
                )
            paste(dest, g, cx + (k - (n - 1) * 0.5) * pitch, cy)
    elif token in "。，、,.":
        g = lettermask(file, weight, token, size)
        paste(
            dest,
            g,
            cx + size * (0.17 if vertical else -0.04),
            cy + size * (0 if vertical else 0.31),
        )
    elif all(c.isdigit() for c in token):
        for k, c in enumerate(token):
            g = lettermask(
                file,
                weight,
                c,
                size,
                0.83 if vertical and len(token) == 2 else 1.0,
                0.88 if vertical else 1.0,
            )
            paste(
                dest,
                g,
                cx + (k - (len(token) - 1) / 2) * size * (0.48 if vertical else 0.58),
                cy + size * 0.03,
            )
    else:
        g = lettermask(file, weight, token, size, 1.0, stretch)
        paste(dest, g, cx, cy)


def grow(a, r):
    n = int(round(r))
    if n <= 0:
        return a
    return cv.dilate(
        a, cv.getStructuringElement(cv.MORPH_ELLIPSE, (2 * n + 1, 2 * n + 1))
    )


def match_stem(phrase, font, em, source_em, fraction):
    # Sample the actual Chinese glyphs at 2x because a thin kana or numeral
    # is not a reliable proxy for the weight of a dense CJK ideograph.
    chars = [ch for ch in phrase if ch.isalnum()][:10]
    if not chars:
        return 860, None
    target = float(np.clip(source_em * fraction, 0.104 * em, 0.159 * em))
    trials = []
    for wt in (740, 765, 795, 820, 845, 865, 890):
        widths = []
        for ch in chars:
            scaled = lettermask(font, wt, ch, em * 2)
            raster = np.pad(grow(scaled, em * 2 * 0.0026) > 160, 3)
            d = cv.distanceTransform(raster.astype("uint8"), cv.DIST_L2, 5)
            peaks = d[(d == cv.dilate(d, disk(1))) & (d > 0.035 * em)]
            if len(peaks):
                widths.append(float(np.median(peaks)))
        if widths:
            estimate = float(np.median(widths))
            score = abs(estimate - target) + 0.0012 * abs(wt - 855)
            trials.append((score, wt, estimate))
    if not trials:
        return 860, None
    _, wt, approx = min(trials)
    return wt, dict(
        target=round(target, 2), estimate=round(approx, 2), candidates=len(trials)
    )


def localize(p, px, py):
    u = math.radians(p["angle"])
    x = px - p["w"] / 2
    y = py - p["h"] / 2
    return [
        round(p["cx"] + x * math.cos(u) - y * math.sin(u), 2),
        round(p["cy"] + x * math.sin(u) + y * math.cos(u), 2),
    ]


def emphasis(b, info, src):
    # A single strongly outlined reversed character can be transferred if
    # its identity and source position are unambiguous in both scripts.
    if (
        b["vertical"]
        or not info["color"]
        or info["polarity"] != "light"
        or b.get("angle")
    ):
        return None
    phrase = "".join(s for s in b["text"] if s.isalnum())
    if len(phrase) < 2:
        return None
    target = b["zh"]
    mask = region_for_frame(b, src)
    count, labels, stats, _ = cv.connectedComponentsWithStats(mask.astype("uint8"))
    l, t, r, d = info["bbox"]
    em = b["size"]
    hits = []
    for i, (x, y, w, h, area) in enumerate(stats[1:], 1):
        if not (
            0.64 * em < w < 1.4 * em
            and 1.08 * em < h < 1.75 * em
            and area > 0.49 * w * h
        ):
            continue
        tile = labels[y : y + h, x : x + w] == i
        e = max(1, round(min(w, h) * 0.065))
        edge = sorted(
            x.mean() for x in (tile[:e], tile[-e:], tile[:, :e], tile[:, -e:])
        )
        if edge[0] < 0.42 or edge[1] < 0.86:
            continue
        order = (x + w * 0.5 - l) / max(1, r - l) * len(phrase) - 0.5
        if abs(round(order) - order) > 0.38 or not 0 <= round(order) < len(phrase):
            continue
        ch = phrase[round(order)]
        if phrase.count(ch) == target.count(ch) == 1:
            hits.append(ch)
    return hits[0] if len(hits) == 1 else None


def region_for_frame(b, src):
    from prepare import region

    return region(b, src.shape) & (src.min(2) > 235)


def underline(b, src):
    if not b.get("grouped") or not b.get("bold") or b["vertical"]:
        return None
    (cx, cy), (w, h), angle = obox(b, src.shape)
    margin = round(0.79 * h)
    tr = cv.getRotationMatrix2D((cx, cy), angle, 1.0)
    tr[:, 2] += [w * 0.5 + margin - cx, h * 0.5 + margin - cy]
    local = cv.warpAffine(
        gray(src), tr, (int(w + 2 * margin), int(h + 2 * margin)), borderValue=255
    )
    a = int(margin + h * 0.92)
    solid = local[a:, :] < 114
    rule = cv.morphologyEx(
        solid.astype("uint8"), cv.MORPH_OPEN, np.ones((1, round(0.27 * w)), np.uint8)
    )
    _, _, stats, _ = cv.connectedComponentsWithStats(rule)
    choices = []
    for x, y, dx, dy, n in stats[1:]:
        if dx < w * 0.37 or dy > h * 0.22 or dx > w * 1.07:
            continue
        choices.append((float(dx), float(x + dx / 2 - margin), float(y + a - margin)))
    if not choices:
        return None
    return max(choices)


def paper_zones(b, base):
    # A contour that caps a large white field is probably an obstacle.
    # Penalise actual ink/outline collisions with dark ink in the last em.
    if (
        b.get("angle")
        or not b.get("vertical")
        or b.get("bold")
        or b["surface"] != "paper"
        or len(b["zh"].splitlines()) < 2
    ):
        return None
    x, y, r, d = bounds(b, base.shape)
    g = gray(base[y:d, x:r])
    if (g > 230).mean() < 0.71:
        return None
    return dict(white=round(float((g > 230).mean()), 3), bounds=[x, y, r, d])


def risk_pt(zone, data, element, at, base):
    x, y, r, d = zone["bounds"]
    em = data["em"]
    b = at[0].start
    ink = element[:, :, 3] > 0.34
    ys, xs = np.where(ink)
    if not len(ys):
        return 0.0
    near = ink & (np.arange(len(ink))[:, None] > ys.max() - 1.18 * em)
    dark = gray(base[at]) < 145
    dark = cv.dilate(dark.astype("uint8"), disk(max(2, em * 0.065))).astype(bool)
    crossings = (near & dark).sum() / max(1, em**2)
    gap = max(0.0, 0.32 - (d - ys.max() - b) / em)
    return float(crossings) + gap * 0.36


def render_block(
    b, info, core, assets, accent=None, factor=1.0, position=0.0, rule=None
):
    p = design(b, info, core, factor)
    if rule:
        width, center, row = rule
        length = max(p["lengths"]) * p["em"]
        if width >= length * 0.72:
            start = float(np.clip(center - 0.5 * length, 0, p["uv"] - length))
            p["starts"] = [start] * len(p["starts"])
    if position:
        em0 = p["em"]
        for j, v in enumerate(p["starts"]):
            lim = p["uv"] - p["lengths"][j] * em0
            p["starts"][j] = float(np.clip(v + position * em0, 0.0, max(0.0, lim)))
    em = p["em"]
    w, h = p["w"], p["h"]
    file = assets / FONTS[p["family"]]
    weight = p["weight"]
    vertical = p["vertical"]
    calibration = None
    if p["title"]:
        weight, calibration = match_stem(b["zh"], file, em, b["size"], p["stem"])
    margin = round(em * 0.66 + 14)
    W = round(w + 2 * margin)
    H = round(h + 2 * margin)
    ink = np.zeros((H * SS, W * SS), np.uint8)
    letters = []
    badge = None
    for i, line in enumerate(p["lines"]):
        axis = (
            p["across"] / 2
            + p["shift_v"]
            + ((len(p["lines"]) - 1) * 0.5 - i)
            * (1 if vertical else -1)
            * p["linegap"]
            * em
        )
        along = p["starts"][i]
        for token in line:
            size = units(token, vertical) * em
            mid = along + size * 0.5
            x, y = (axis, mid) if vertical else (mid, axis)
            if accent and token == accent:
                plate = np.zeros_like(ink)
                glyphs = np.zeros_like(ink)
                i0, j0 = (x + margin) * SS, (y + margin) * SS
                dx, dy = em * SS * 0.424, em * SS * 0.631
                cv.rectangle(
                    plate,
                    (round(i0 - dx), round(j0 - dy)),
                    (round(i0 + dx), round(j0 + dy)),
                    255,
                    -1,
                )
                paste(
                    glyphs,
                    lettermask(
                        assets / FONTS["sans"], 900, token, em * SS, 0.62, 0.935
                    ),
                    i0,
                    j0,
                )
                ink = np.maximum(ink, plate)
                badge = glyphs
            else:
                add_glyph(
                    ink,
                    file,
                    weight,
                    token,
                    (x + margin) * SS,
                    (y + margin) * SS,
                    em * SS,
                    vertical,
                    p["stretch"],
                    p["title"],
                )
            letters.append(
                dict(
                    text=token, line=i, center=localize(p, x, y), advance=round(size, 3)
                )
            )
            along += size + p["tracking"] * em
    if p["title"]:
        ink = grow(ink, em * SS * 0.0026)
    if p["outlined_color"]:
        ink = grow(ink, em * SS * 0.012)

    def down(z):
        return (
            cv.resize(z, (W, H), interpolation=cv.INTER_AREA).astype(np.float32) / 255.0
        )

    mix = np.zeros((H, W, 4), np.float32)
    ink_color = [11, 11, 11] if p["grouped"] else [4, 4, 4]

    def paint(weightmap, color):
        alpha = np.clip(weightmap, 0, 1)
        mix[:, :, :] *= (1.0 - alpha)[:, :, None]
        mix[:, :, :3] += alpha[:, :, None] * np.array(color, np.float32)[None, None, :]
        mix[:, :, 3] += alpha

    if p["reverse"]:
        halo = down(grow(ink, 0.067 * em * SS))
        paint(cv.GaussianBlur(halo, (0, 0), max(0.1, em * 0.106)) * 1.28, [198, 51, 20])
        paint(down(grow(ink, em * 0.022 * SS)) * 0.83, [203, 57, 28])
        paint(down(ink), [255, 254, 247])
        if badge is not None:
            paint(down(badge), [184, 43, 16])
    elif p["outlined_color"]:
        paint(down(grow(ink, em * 0.134 * SS)), [255, 255, 255])
        paint(down(grow(ink, em * 0.068 * SS)), [46, 25, 24])
        paint(down(ink), [255, 255, 255])
    else:
        if p["outline"] > 0:
            paint(down(grow(ink, p["outline"] * SS)), [255, 255, 255])
        paint(down(ink), ink_color)
    angle = p["angle"]
    cx, cy = p["cx"], p["cy"]
    patch = roi(bounds(b, core.shape, margin + 2))
    left, top = patch[1].start, patch[0].start
    pw, ph = patch[1].stop - left, patch[0].stop - top
    pivot = (W * 0.5, H * 0.5)
    tr = cv.getRotationMatrix2D(pivot, -angle, 1.0)
    tr[0, 2] += cx - left - W * 0.5
    tr[1, 2] += cy - top - H * 0.5
    if angle or (abs(tr[:, 2] - np.rint(tr[:, 2])) > 0.01).any():
        if not angle:
            tr[:, 2] = np.rint(tr[:, 2])
    rendered = cv.warpAffine(mix, tr, (pw, ph), flags=cv.INTER_LINEAR)
    inkzone = rendered[:, :, 3] > 0.01
    rows, cols = np.where(inkzone)
    if not len(rows):
        raise ValueError("no ink")
    q = lambda t: round(float(t), 3)
    data = dict(
        text="".join(u["text"] for u in letters),
        script=b["zh"],
        tokens=letters,
        accent=accent,
        underline=rule,
        face=p["family"],
        weight=weight,
        calibration=calibration,
        em=q(em),
        tracking=q(p["tracking"]),
        leading=q(p["linegap"]),
        rim=q(p["outline"]),
        angle=q(p["angle"]),
        stem=q(p["stem"]),
        sourceLines=len(p["tracks"]),
        box=[
            int(cols.min() + left),
            int(rows.min() + top),
            int(cols.max() + 1 + left),
            int(rows.max() + 1 + top),
        ],
        style="glow"
        if p["reverse"]
        else "outline"
        if p["outlined_color"]
        else "title"
        if p["title"]
        else "note"
        if p["grouped"]
        else "body",
    )
    if "".join(data["text"].split()) != "".join(b["zh"].split()):
        raise ValueError("letter lost")
    return patch, rendered, data


def compose(base, blocks, each, table, assets, src, protected):
    h, w = base.shape[:2]
    combined = np.zeros((h, w, 4), np.float32)
    layout = {}
    for b in sorted(blocks, key=lambda t: not t.get("grouped")):
        if not b["active"]:
            continue
        k = b["key"]
        badge = emphasis(b, table[k], src)
        rule = underline(b, src)
        zone = paper_zones(b, base)
        occupied = expand(
            (combined[:, :, 3] > 0.02) | protected, max(2, b["size"] * 0.06)
        )
        options = sorted(
            (
                (round(1 - scale, 2), pos)
                for scale in (0, 0.04, 0.08, 0.12, 0.16, 0.20)
                for pos in (0, 0.12, -0.12, 0.26, -0.26, 0.44, -0.44, 0.66, -0.66)
            ),
            key=lambda q: (1 - q[0]) * 4 + abs(q[1]),
        )
        tried = set()
        if zone:
            initial_options = [
                (1.0, 0.0),
                (0.965, -0.03),
                (0.936, -0.05),
                (0.902, -0.07),
                (0.873, -0.085),
                (0.869, -0.18),
                (0.86, -0.26),
            ]
            options = initial_options + [q for q in options if q not in initial_options]
        best = None
        initialRisk = 0.0
        for scale, pos in options:
            at, element, data = render_block(
                b, table[k], each[k][1], assets, badge, scale, pos, rule
            )
            extent = tuple(data["box"])
            if extent in tried:
                continue
            tried.add(extent)
            overlap = int((occupied[at] & (element[:, :, 3] > 0.002)).sum())
            if len(tried) == 1:
                initial = overlap
            if overlap:
                continue
            risk = risk_pt(zone, data, element, at, base) if zone else 0.0
            if len(tried) == 1:
                initialRisk = risk
            cost = risk + (1.0 - scale) * 0.79 + abs(pos) * 0.136
            if best is None or cost < best[0]:
                best = (cost, at, element, data, scale, pos, risk)
            if not zone or risk < 0.018 or scale <= 0.86:
                break
        if best is None:
            raise ValueError("No collision-free placement for " + str(k))
        _, at, element, data, scale, pos, risk = best
        data.update(
            collisionPixels=0,
            collisionBefore=initial,
            fitScale=scale,
            fitShift=pos,
            softPressure=round(risk, 4),
            initialPressure=round(initialRisk, 4),
        )
        v = combined[at]
        v *= 1.0 - element[:, :, 3, None]
        v += element
        layout[k] = data
    alpha = combined[:, :, 3:]
    # Store unpremultiplied transparent ink. Use exactly the same eight-bit alpha
    # to render both the viewer raster and the standalone verification fixture.
    rgb = np.clip(
        np.rint(combined[:, :, :3] / np.maximum(1.0e-8, alpha)), 0, 255
    ).astype(np.uint8)
    a = np.rint(alpha * 255).astype(np.uint8)
    front = np.concatenate([rgb, a], axis=2)
    result = (
        (base.astype(np.uint16) * (255 - a) + rgb.astype(np.uint16) * a + 127) // 255
    ).astype(np.uint8)
    return result, front, layout
