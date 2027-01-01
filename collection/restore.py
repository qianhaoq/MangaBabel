"""Crop-wise CPU inpainting. The model never writes beyond the explicit mask."""

from functools import lru_cache
import numpy as np
import cv2 as cv
from prepare import gray


@lru_cache(maxsize=1)
def load(path):
    import torch

    torch.set_num_threads(6)
    return torch.jit.load(str(path), map_location="cpu").eval()


def restore_piece(im, mask, path):
    import torch

    net = load(path)
    h, w = mask.shape
    ph, pw = (-h) % 8, (-w) % 8
    im = cv.copyMakeBorder(im, 0, ph, 0, pw, cv.BORDER_REFLECT)
    m = cv.copyMakeBorder(mask.astype("uint8"), 0, ph, 0, pw, cv.BORDER_REFLECT)
    imt = (
        torch.from_numpy(np.ascontiguousarray(im.transpose(2, 0, 1)[None]))
        .float()
        .mul_(1.0 / 255.0)
    )
    mt = torch.from_numpy(m[None, None]).float()
    with torch.inference_mode():
        pred = (
            net(imt, mt)[0]
            .mul(255.0)
            .permute(1, 2, 0)
            .clamp_(0.0, 255.0)
            .round_()
            .byte()
            .numpy()
        )
    return pred[:h, :w]


def groups(mask):
    h, w = mask.shape
    pad = max(9, round(w * 0.023))
    binary = cv.dilate(
        mask.astype(np.uint8), np.ones((pad * 2 + 1, pad * 2 + 1), np.uint8)
    )
    count, ids, stats, _ = cv.connectedComponentsWithStats(binary)
    for idx, (x, y, u, v, _) in enumerate(stats[1:], 1):
        box = (ids == idx) & mask
        if not box.any():
            continue
        border = max(round(w * 0.076), min(round(w * 0.194), round(max(u, v) * 0.38)))
        at = np.s_[
            max(0, y - border) : min(h, y + v + border),
            max(0, x - border) : min(w, x + u + border),
        ]
        yield at, box[at]


def repair(image, mask, weights):
    out = image.copy()
    mono = np.array_equal(image[:, :, 0], image[:, :, 1]) and np.array_equal(
        image[:, :, 0], image[:, :, 2]
    )
    for at, region in groups(mask):
        source = image[at]
        restored = restore_piece(source, mask[at], weights)
        if mono:
            restored = cv.cvtColor(gray(restored), cv.COLOR_GRAY2RGB)
        out[at][region] = restored[region]
    return out
