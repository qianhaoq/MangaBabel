"""Private offline worker. Only accept spool directory names on standard input."""

import json
from pathlib import Path
import re
import sys
import time
import traceback

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image
from prepare import read, write, region, save, imread
from engine import page, check_assets


def validate(data, raster, meta):
    """An independent pass over the committed pixels, without trusting the mask alone."""
    old = imread(data["inputs"]["A"])
    new = raster["result"]
    if old.shape != new.shape or old.shape[:2] != (data["height"], data["width"]):
        raise ValueError("Invalid page dimensions")
    changed = (new != old).any(2)
    counts = dict(
        changed=int(changed.sum()), changedOutside=0, protectedHits=0, textRegions=0
    )
    # An automatically anchored brush sound requires a verified in-place
    # gloss. Never expose the temporary cover if there was no safe fit.
    for block in data["blocks"]:
        if (
            block.get("inset")
            and meta["guards"].get(block["key"], {}).get("mode") != "inset-note"
        ):
            raise ValueError("No safe space for an interior gloss")
    guarded = raster["guards"]
    all_guards = guarded > 0
    if all_guards.any():
        for b in data["blocks"]:
            entry = meta["guards"].get(b["key"])
            if entry:
                mask = guarded == int(b["key"])
                if b.get("manual") or b.get("original") or b.get("graphic"):
                    raise ValueError("Edited locked plate")
                margin = {
                    "restore-edge": 0,
                    "inset-note": 0,
                    "paper-rule": 1.3,
                    "slanted-panel": 2.3,
                    "small-bubble": 2.92,
                }[entry["mode"]]
                if (mask & ~region(b, guarded.shape, margin * b["size"])).any():
                    raise ValueError("Exceeded paper repair boundary")
            elif (region(b, guarded.shape) & all_guards).any():
                raise ValueError("Touched adjacent plate")
    counts["paperRegions"] = len(meta.get("guards", {}))
    if meta["skip"]:
        if (changed & ~all_guards).any():
            raise ValueError("Changed a skipped page")
        return counts
    alpha = raster["letters"][:, :, 3:].astype(np.uint16)
    rebuilt = (
        raster["canvas"] * (255 - alpha) + raster["letters"][:, :, :3] * alpha + 127
    ) // 255
    if not np.array_equal(rebuilt, new):
        raise ValueError("Composite mismatch")
    del alpha, rebuilt
    boundary = np.zeros(old.shape[:2], bool)
    frozen = boundary.copy()
    for b in data["blocks"]:
        k = b["key"]
        layout = meta["layout"].get(k)
        if layout is None:
            frozen |= region(b, frozen.shape)
            continue
        tokens = "".join(t["text"] for t in layout["tokens"])
        if (
            b.get("locked")
            or layout["script"] != b["zh"]
            or "".join(tokens.split()) != "".join(b["zh"].split())
            or layout["collisionPixels"]
        ):
            raise ValueError("Inconsistent lettering")
        for t in layout["tokens"]:
            if t["text"].isspace():
                continue
            x, y = t["center"]
            radius = layout["em"] * 0.51
            if not raster["letters"][
                max(0, round(y - radius)) : round(y + radius),
                max(0, round(x - radius)) : round(x + radius),
                3,
            ].any():
                raise ValueError("Lost a glyph")
        counts["textRegions"] += 1
        ext = meta.get("extensions", {}).get(k)
        check_box = b
        if ext:
            # The only additional authority is a bounded, vertical tail on
            # the same axis, with measured print. Never extend an edited box.
            box = ext["box"]
            if (
                b.get("fixedBox")
                or b.get("angle")
                or not b.get("vertical")
                or ext["original"] != b["box"]
                or ext["anchorCount"] < 2
                or box[:3] != ext["original"][:3]
                or not 0
                < (box[3] - b["box"][3]) * frozen.shape[0] / 1000
                <= 2.51 * b["size"]
            ):
                raise ValueError("Invalid column continuation")
            check_box = {**b, "box": box}
        boundary |= region(check_box, frozen.shape, max(12, 0.53 * b["size"]))
    counts.update(
        changedOutside=int((changed & ~boundary & ~all_guards).sum()),
        protectedHits=int((changed & frozen & ~all_guards).sum()),
    )
    if counts["protectedHits"] or counts["changedOutside"]:
        raise ValueError("Exceeded the independent edit boundary")
    return counts


def render(work, weights, cache):
    data = read(work / "request.json")
    if len(data["blocks"]) > 100 or len({b["key"] for b in data["blocks"]}) != len(
        data["blocks"]
    ):
        raise ValueError("Ambiguous text")
    data["inputs"] = {
        k: str(work / (k + ".png")) for k in ("src", "A", "paper", "text")
    }
    for name in data["inputs"].values():
        with Image.open(name) as image:
            if image.size != (data["width"], data["height"]):
                raise ValueError("Invalid layer size")
    if not re.fullmatch(r"[0-9a-f]{24}", data["book"]):
        raise ValueError("Unknown book")
    cache = cache / data["book"]
    started = time.monotonic()
    raster, meta = page(data, weights, cache)
    meta["checks"] = validate(data, raster, meta)
    from coverage_check import unboxed
    from engine import get_maps

    src = imread(data["inputs"]["src"])
    meta["unboxed"] = unboxed(src, data["blocks"], get_maps(src, weights, cache))
    if "paper" not in raster:
        raster["paper"] = imread(data["inputs"]["paper"])
    for tag in ("result", "paper"):
        save(work / ("out-" + tag + ".png"), raster[tag])
    # A test harness can opt into inspecting the transient layers. The application
    # only persists the finished image, clean background and non-textual metadata.
    if data.get("audit"):
        for tag, im in raster.items():
            if tag not in ("result", "paper"):
                save(work / ("out-" + tag + ".png"), im)
    meta["seconds"] = round(time.monotonic() - started, 3)
    write(work / "meta.json", meta)


def main():
    weights = Path(sys.argv[1]).resolve()
    spool = Path.cwd()
    check_assets(weights)
    for raw in sys.stdin:
        name = raw.strip()
        if not re.fullmatch(r"page-[a-zA-Z0-9_-]{6,64}", name):
            raise ValueError("Invalid spool identifier")
        work = spool / name
        try:
            if work.resolve().parent != spool:
                raise ValueError("Bad work directory")
            render(work, weights, spool / "features")
            message = dict(id=name, ok=True)
        except Exception as error:
            # Diagnostics must not contain OCR, credentials or absolute locations.
            where = traceback.extract_tb(error.__traceback__)[-1]
            message = dict(
                id=name,
                ok=False,
                error=type(error).__name__,
                stage=where.name,
                line=where.lineno,
            )
        print(json.dumps(message), flush=True)


if __name__ == "__main__":
    main()
