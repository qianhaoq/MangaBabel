"""Keep the model context and the actual edit aperture separate."""

import numpy as np
from prepare import gray, bounds
from segments import expand, roi


def limit_writes(source, bg, blocks, each, table):
    combined = np.zeros(bg.shape[:2], bool)
    luminance = gray(source)
    estimate = gray(bg)
    w = source.shape[1]
    for b in blocks:
        if not b["active"]:
            continue
        k = b["key"]
        q = table[k]
        if q["mode"] == "keep":
            continue
        m, c = each[k]
        at = roi(bounds(b, m.shape, max(b["size"] * 0.73, w * 0.032)))
        hole = m[at]
        em = b["size"]
        write = hole
        # Display type on a dark sky carries a broad antialiased outline.
        # A halo narrower than the original can leave a thin readable ghost.
        if (
            q["mode"] == "art"
            and not q["color"]
            and q["polarity"] == "dark"
            and em <= 0.080 * w
            and b["vertical"]
        ):
            core = c[at]
            g = luminance[at]
            # Restore original texture/lines under the halo wherever the
            # original pixel could not have been black type or a white rim.
            anchors = expand(core, max(2, em * 0.048))
            light = (g > 221) & hole
            halo = expand(light, 1)
            # Black artwork behind a white halo may leave a one-pixel pale
            # fringe. Never restore a lighter original against near-black ink.
            # White islands in the background are reserved for paper recovery.
            local = estimate[at]
            ink = (g < 153) & (local.astype("int16") > g.astype("int16") + 9)
            dark_context = (local > 41) & (local < 235) & (g < 169)
            protect = ~anchors & ~halo & (ink | dark_context)
            protect &= (g < 110) | (local > g)
            marked = hole & ~protect
            # Keep the small holes around fine stems and the surrounding
            # half-tones outside the near-white edge. These often contain
            # the contour that acted as a cue to the inpainting model.
            # An uninterrupted grey wash is not line art. In the absence
            # of dark anchors around the edge, even a thin line of recovered
            # mid-grey pixels can trace the outline of the old lettering.
            witness = expand(hole, max(3, em * 0.085)) & ~hole
            if witness.any() and (g[witness] < 90).mean() > 0.025:
                # A grey field with a strong, narrow mode may carry a
                # one-pixel echo just outside the white outline. Wherever
                # both the intact field and the repair agree on its tone,
                # keep the reconstruction. Retain genuinely dark contours.
                counts = np.bincount(g[witness], minlength=256)
                window = np.convolve(counts[61:200], np.ones(9), mode="valid")
                if window.max() > 0.31 * witness.sum():
                    level = int(window.argmax() + 65)
                    uniform = (np.abs(local.astype("int16") - level) < 12) & (
                        g > 0.49 * level
                    )
                    marked |= hole & uniform
                write = marked
        combined[at] |= write
        q["writePixels"] = int(write.sum())
        q["contextPixels"] = int(hole.sum())
    out = source.copy()
    out[combined] = bg[combined]
    return out, combined
