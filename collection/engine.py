"""On-device A enhancement. Treat the model as a background-only compositor.
The CLI operates on immutable source and previously rendered local layers.
"""

import time, hashlib, argparse, os, tempfile, zipfile
from contextlib import contextmanager
from pathlib import Path
import numpy as np
from PIL import Image
from prepare import plan, read, save, write, digest, imread, region
from segments import masks
from paper import classify, finish
from restore import repair
from detect import detect, encode

from functools import lru_cache

PINS = {
    "LXGWWenKai-Medium.woff2": "9a6cd44ef6d45c2e31b370fbb48989a2ecc43804816ea23741aa62a0ec54011c",
    "NotoSansSC-VF.ttf": "d68bafcb48a2707749396aa12bbbd833cb70401f3a9a689fd2902c7e0d295964",
    "NotoSerifSC-VF.ttf": "5326cfb097e3ab26fcb39329752b5c0a439bf8d5c4649520e4b492939c352a09",
    "anime-manga-big-lama.pt": "479d3afdcb7ed2fd944ed4ebcc39ca45b33491f0f2e43eb1000bd623cfb41823",
    "ctd.onnx": "1a86ace74961413cbd650002e7bb4dcec4980ffa21b2f19b86933372071d718f",
}


@lru_cache(8)
def checked(asset):
    # Only load the exact files used in this run, in particular TorchScript.
    if asset.name not in PINS or digest(asset) != PINS[asset.name]:
        raise ValueError("Missing or changed asset: " + asset.name)
    return asset


def check_assets(weights, background=False):
    for f in PINS:
        if background and not f.endswith((".pt", ".onnx")):
            continue
        checked(weights / f)


def sha(a):
    h = hashlib.sha256(str((a.shape, a.dtype.str)).encode())
    h.update(np.ascontiguousarray(a))
    return h.hexdigest()


@contextmanager
def stage(path):
    """A force-quit can discard a computation, never publish half a file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(
        dir=path.parent, suffix=path.suffix, delete=False
    ) as stream:
        tmp = Path(stream.name)
    try:
        yield tmp
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def get_maps(image, weights, cache):
    checked(weights / "ctd.onnx")
    cache.mkdir(exist_ok=True, parents=True)
    path = cache / (sha(image) + "_ctd2.npz")
    if path.exists():
        try:
            with np.load(path, allow_pickle=False) as data:
                a, b = data["a"], data["b"]
                if a.shape == b.shape == image.shape and a.dtype == b.dtype == np.uint8:
                    return a, b
        except (OSError, ValueError, KeyError, EOFError, zipfile.BadZipFile, TypeError):
            pass
    a, b = map(encode, detect(image, weights / "ctd.onnx"))
    with stage(path) as tmp:
        np.savez_compressed(tmp, a=a, b=b)
    return a, b


def infer(image, mask, weights, cache):
    if not mask.any():
        return image.copy()
    path = cache / (sha(image) + "-" + sha(mask) + "_m1.png")
    if path.exists():
        try:
            result = imread(path)
            if result.shape == image.shape:
                return result
        except (ValueError, OSError, SyntaxError):
            pass
    result = repair(image, mask, checked(weights / "anime-manga-big-lama.pt"))
    with stage(path) as tmp:
        save(tmp, result)
    return result


def inputs(row):
    for k, f in row["inputs"].items():
        if digest(f) != row["sha"][k]:
            raise ValueError("Changed input " + k)
    images = {k: imread(row["inputs"][k]) for k in ["src", "A", "paper"]}
    images["text"] = np.array(Image.open(row["inputs"]["text"]).convert("RGBA"))
    shape = images["src"].shape
    if not all(i.shape[:2] == shape[:2] for i in images.values()):
        raise ValueError("Page size changed")
    return images


def clean(images, blocks, weights, cache):
    src = images["src"]
    base = images["paper"]
    maps = get_maps(src, weights, cache)
    from align import extend_columns

    extend_columns(src, blocks, maps)
    mask, core, miss, table, each = masks(src, blocks, maps)
    modes, extra, required, pred = classify(src, base, blocks, each)
    canvas = src
    # Feed pre-cleaned labels to the illustration pass. The original pixels
    # under each blocked letter are never used to complete a neighbour.
    if any(q == "paper-note" for q in modes.values()):
        premodes = {k: ("keep" if q == "art" else q) for k, q in modes.items()}
        canvas, _ = finish(src, src, blocks, each, premodes, pred)
    raw = infer(canvas, required, weights, cache)
    clean, used = finish(src, raw, blocks, each, modes, pred)
    if np.any((clean != src).any(2) & ~used):
        raise RuntimeError("unmasked background edits")
    for b in blocks:
        k = b["key"]
        if k not in table:
            continue
        table[k].update(mode=modes[k], **extra[k])
        if modes[k] == "keep":
            b["active"] = False
    from commit import limit_writes

    clean, limited = limit_writes(src, clean, blocks, each, table)
    if (limited & ~used).any():
        raise RuntimeError("wrote outside context mask")
    return clean, limited, table, each


def page(row, weights, cache, only_paper=False):
    layers = inputs(row)
    src = layers["src"]
    shape = src.shape[:2]
    from cleanroom import intervene

    blocks = plan(row["blocks"], layers["paper"], layers["text"])
    guards, attribution = intervene(
        layers, blocks, lambda: get_maps(src, weights, cache)
    )
    blocks = plan(blocks, layers["paper"], layers["text"])
    output = layers["A"].copy()
    if not any(b["active"] or b["retype"] for b in blocks):
        images = (
            {"paper": layers["paper"], "mask": np.zeros(shape, np.uint8)}
            if only_paper
            else {"result": output, "paper": layers["paper"], "guards": attribution}
        )
        return images, dict(blocks={}, guards=guards, total=len(blocks), skip=True)
    has_background_job = any(b["active"] for b in blocks)
    if has_background_job:
        check_assets(weights, only_paper)
        bg, mask, table, each = clean(layers, blocks, weights, cache)
    else:
        bg, mask, table, each = src, np.zeros(shape, bool), {}, {}
        for file in PINS:
            if not only_paper and file.endswith((".ttf", ".woff2")):
                checked(weights / file)
    # A clean speech bubble with a misplaced punctuation group only needs
    # new type. Retain the old ink-free art byte for byte.
    typography = np.zeros(shape, bool)
    for b in blocks:
        if not b["retype"]:
            continue
        k = b["key"]
        ink = (
            region(b, shape)
            & (layers["text"][:, :, 3] > 127)
            & (layers["text"][:, :, 0] < 120)
        )
        if not ink.any():
            raise ValueError("No text layer for " + k)
        table[k] = dict(
            mode="retype",
            color=False,
            polarity="dark",
            core=0,
            pixels=0,
            writePixels=0,
            contextPixels=0,
        )
        each[k] = (np.zeros(shape, bool), ink)
        typography |= region(b, shape, max(2, b["size"] * 0.12)) & (
            layers["text"][:, :, 3] > 0
        )
        b["active"] = True
    # Remove *previous* A paint separately from writing new background.
    # Preserve all inactive blocks and their text regardless of location.
    old = (layers["A"] != src).any(2)
    protected = np.zeros(shape, bool)
    reset = np.zeros(shape, bool)
    for b in blocks:
        if b["active"] and b["retype"]:
            continue
        if b["active"]:
            reset |= region(b, shape, max(8, b["size"] * 0.39))
        else:
            protected |= region(b, shape)
    reset &= old & ~protected
    # A later gradient expansion can outgrow the initial mask. Respect the
    # protected polygons even when a neighbouring block owns the expansion.
    mask &= ~protected
    written = reset | mask
    output[written] = bg[written]
    typography &= ~protected & ~written
    output[typography] = layers["paper"][typography]
    info = dict(
        total=len(blocks),
        guards=guards,
        extensions={
            b["key"]: b["extension"] for b in blocks if "extension" in b and b["active"]
        },
        blocks=table,
        skip=False,
        resetPixels=int(reset.sum()),
        maskPixels=int(mask.sum()),
    )
    paper_only = layers["paper"].copy()
    paper_only[written] = bg[written]
    out = {"paper": paper_only, "mask": mask.astype("uint8") * 255}
    if only_paper:
        return out, info
    from typefit import compose

    result, text_layer, layout = compose(
        output, blocks, each, table, weights, src, protected
    )
    text_covered = text_layer[:, :, 3] > 0
    changed = (result != layers["A"]).any(2)
    allowed = written | text_covered | typography
    if np.any(((layers["paper"] != paper_only).any(2)) & ~written):
        raise RuntimeError("background changed outside permitted reset area")
    if np.any(changed & ~allowed):
        raise RuntimeError("changed outside support")
    if np.any(changed & protected):
        raise RuntimeError("touched protected block")
    if np.any(text_covered & protected):
        raise RuntimeError("ink touched protected block")
    info.update(
        layout=layout,
        retired=int(typography.sum()),
        changed=int(changed.sum()),
        overlap=int((protected & text_covered).sum()),
    )
    # Independent layers enable both text correction without redrawing the art
    # and exact byte-for-byte reconstruction of the exported composite.
    oldink = layers["text"]
    alpha = oldink[:, :, 3:].astype(np.uint16)
    current = (
        (
            paper_only.astype(np.uint16) * (255 - alpha)
            + oldink[:, :, :3].astype(np.uint16) * alpha
            + 127
        )
        // 255
    ).astype(np.uint8)
    ablation = layers["A"].copy()
    ablation[written] = current[written]
    out.update(
        result=result,
        guards=attribution,
        letters=text_layer,
        allowed=allowed.astype("uint8") * 255,
        baseLetters=ablation,
        canvas=output,
        restore=written.astype("uint8") * 255,
        retired=typography.astype("uint8") * 255,
    )
    return out, info


def run(manifest, dest, weights, cache, bg=False, verbose=True):
    row = read(manifest)
    k = manifest.stem
    start = time.monotonic()
    outputs, meta = page(row, weights, cache, bg)
    meta.update(seconds=round(time.monotonic() - start, 3))
    if verbose:
        print(
            k,
            meta["seconds"],
            " ".join(key + "=" + b["mode"] for key, b in meta["blocks"].items())
            if not meta["skip"]
            else "same",
            flush=True,
        )
    for folder, raster in outputs.items():
        save(dest / folder / (k + ".png"), raster)
    (dest / "records").mkdir(exist_ok=True, parents=True)
    write(dest / "records" / (k + ".json"), meta)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("job", nargs="+", type=Path)
    ap.add_argument("--dest", type=Path, default=Path("run/local"))
    ap.add_argument("--weights", type=Path, default=Path("assets"))
    ap.add_argument("--cache", type=Path, default=Path("run/cache"))
    ap.add_argument("--background", action="store_true")
    opt = ap.parse_args()
    for f in opt.job:
        run(f, opt.dest, opt.weights, opt.cache, opt.background)
