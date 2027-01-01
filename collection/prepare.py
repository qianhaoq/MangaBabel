"""Benchmark adapter for A. Drop all prompts, reviewer notes, page-specific hints."""

import os, json, hashlib, re
from pathlib import Path
import cv2 as cv
import numpy as np

cv.setNumThreads(2)
from PIL import Image

os.umask(0o077)


def write(f, data):
    Path(f).write_text(json.dumps(data, ensure_ascii=False, indent=2))


def read(f):
    return json.loads(Path(f).read_text())


def digest(f):
    return hashlib.sha256(Path(f).read_bytes()).hexdigest()


def gray(im):
    return cv.cvtColor(im, cv.COLOR_RGB2GRAY)


def imread(f):
    return np.array(Image.open(f).convert("RGB"))


def save(f, a):
    f = Path(f)
    f.parent.mkdir(exist_ok=True, parents=True)
    Image.fromarray(a).save(f, compress_level=3)


def pxbox(b, w, h):
    l, t, r, d = b["box"]
    return list(map(round, [l * w / 1000, t * h / 1000, r * w / 1000, d * h / 1000]))


def obox(b, shape):
    h, w = shape[:2]
    l, t, r, d = pxbox(b, w, h)
    return (
        (float(l + r) / 2, float(t + d) / 2),
        (float(r - l), float(d - t)),
        float(b.get("angle", 0)),
    )


def polygon(b, shape, grow=0):
    center, (w, h), angle = obox(b, shape)
    return np.rint(cv.boxPoints((center, (w + 2 * grow, h + 2 * grow), angle))).astype(
        np.int32
    )


def bounds(b, shape, grow=0):
    h, w = shape[:2]
    p = polygon(b, shape, grow)
    return (
        max(0, int(p[:, 0].min())),
        max(0, int(p[:, 1].min())),
        min(w, int(p[:, 0].max())),
        min(h, int(p[:, 1].max())),
    )


def region(b, shape, grow=0):
    res = np.zeros(shape[:2], np.uint8)
    cv.fillConvexPoly(res, polygon(b, shape, grow), 1)
    if b.get("locked") and b.get("sourceBox") is not None:
        # Protect both a relocated SFX gloss and the original lettering.
        art = {**b, "box": b["sourceBox"], "angle": 0}
        cv.fillConvexPoly(res, polygon(art, shape, grow), 1)
    return res > 0


def meaningful(s):
    return any(c.isalnum() for c in s)


def plan(blocks, paper, text_image=None):
    """Use only A's background and per-block properties. Hard solids explicitly marked by the user stay locked."""
    g = gray(paper)
    shape = g.shape
    result = []
    for src in blocks:
        b = src.copy()
        l, t, r, d = bounds(b, shape)
        q = g[t:d, l:r]
        density = (q < 235).mean()
        em = b["size"]
        risk = (
            meaningful(b["zh"])
            and not b.get("solid", False)
            and (b["surface"] == "tone" or (b["surface"] == "paper" and density > 0.10))
        )
        contact = 0.0
        if (
            text_image is not None
            and not b.get("solid")
            and b["surface"] == "paper"
            and meaningful(b["zh"])
        ):
            local = text_image[t:d, l:r]
            ink = (local[:, :, 3] > 155) & (local[:, :, :3].max(2) < 100)
            rad = max(1, round(em * 0.05))
            nb = cv.dilate(
                ink.astype("uint8"),
                cv.getStructuringElement(cv.MORPH_ELLIPSE, (2 * rad + 1,) * 2),
            )
            contact = np.sum((q < 100) * nb) / max(int(nb.sum()), 1)
            risk = risk or contact > 0.01
        b.update(
            risk=bool(risk and not b.get("locked")),
            contact=round(float(contact), 5),
            density=round(float(density), 4),
            screen=[l, t, r, d],
        )
        result.append(b)
    # Group oblique caption lines with a shared background if they touch a risky region.
    for b in result:
        b["active"] = b["risk"]
        b["grouped"] = False
        if (
            b.get("solid")
            and b.get("angle")
            and b.get("kind") == "caption"
            and not b.get("locked")
            and b.get("bg") != "#101010"
            and b.get("allowRegroup", False)
        ):
            a = region(b, shape, max(4, b["size"] * 0.48))
            if any(c["risk"] and (a & region(c, shape)).any() for c in result):
                b["active"] = b["grouped"] = True
    for b in result:
        b["retype"] = bool(
            not b["active"]
            and b["surface"] == "paper"
            and b.get("vertical")
            and not b.get("solid")
            and not b.get("angle")
            and not b.get("locked")
            and re.search(r"…[！？!?]", b["zh"])
        )
    return result
