import cv2 as cv
import numpy as np
import onnxruntime as rt
from functools import lru_cache


@lru_cache(maxsize=2)
def network(file):
    opts = rt.SessionOptions()
    opts.intra_op_num_threads = 6
    opts.inter_op_num_threads = 1
    return rt.InferenceSession(str(file), opts, providers=["CPUExecutionProvider"])


def predict(image, model):
    """Preserve source aspect ratio. Return independent ink and line channels, not boxed translations."""
    h, w = image.shape[:2]
    s = 1024 / max(h, w)
    a, b = round(w * s), round(h * s)
    arena = np.full((1024, 1024, 3), 114, np.uint8)
    arena[:b, :a] = cv.resize(
        image, (a, b), interpolation=cv.INTER_AREA if s < 1 else cv.INTER_CUBIC
    )
    x = np.ascontiguousarray(arena.transpose(2, 0, 1)[None]).astype(np.float32) / 255.0
    seg, lines = network(model).run(["seg", "det"], {"images": x})
    parts = np.dstack([seg[0, 0, :b, :a], lines[0, 0, :b, :a], lines[0, 1, :b, :a]])
    return np.clip(cv.resize(parts, (w, h), interpolation=cv.INTER_LINEAR), 0, 1)


def detect(image, model, local=True):
    h, w = image.shape[:2]
    raw = predict(image, model)
    if not local:
        return raw, None
    L = max(h, w)
    z = min(max(464, round(0.6125 * L)), L)
    yy = np.linspace(
        0, h - min(h, z), int(np.ceil(max(0, h - z) / (z * 0.78))) + 1
    ).astype(int)
    xx = np.linspace(
        0, w - min(w, z), int(np.ceil(max(0, w - z) / (z * 0.78))) + 1
    ).astype(int)
    localmap = np.zeros_like(raw)
    for y in yy:
        for x in xx:
            roi = image[y : y + z, x : x + z]
            hs, ws = roi.shape[:2]
            s = predict(roi, model)
            # Ignore low-context edge effects at interior tile borders.
            g = round(0.055 * z)
            if x > 0:
                s[:, :g] = 0
            if y > 0:
                s[:g] = 0
            if x + ws < w:
                s[:, -g:] = 0
            if y + hs < h:
                s[-g:] = 0
            localmap[y : y + hs, x : x + ws] = np.maximum(
                localmap[y : y + hs, x : x + ws], s
            )
    return raw, localmap


def encode(x):
    return np.rint(np.clip(x, 0, 1) * 255).astype("uint8")
