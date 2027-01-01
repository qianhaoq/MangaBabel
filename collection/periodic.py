"""Recover stationary screentones by phase, with a spatial holdout.
No tile names, page ids, text, or known ground truth enter this estimator.
"""

import cv2 as cv
import numpy as np
from scipy.optimize import minimize
from segments import aabb


def screen(g, mask, all_holes, em):
    l, t, r, d = aabb(mask)
    pad = max(18, round(0.96 * em))
    at = np.s_[
        max(0, t - pad) : min(g.shape[0], d + pad),
        max(0, l - pad) : min(g.shape[1], r + pad),
    ]
    y, x = np.indices(g[at].shape)
    h, w = x.shape
    if min(h, w) < 42:
        return {}, None
    near = ~all_holes[at]
    z = g[at].astype(np.float64)
    if near.sum() < 1300 or np.std(z[near]) < 10:
        return {}, None
    # Never fit and score on the same coordinates. Use complete unseen
    # texture squares as well as a withheld strip close to the restore zone.
    stride = max(9, round(em * 0.41))
    hold = near & (((x // stride + 3 * (y // stride)) % 5) == 0)
    learn = near & ~hold
    if hold.sum() < 180 or learn.sum() < 920:
        return {}, None
    if np.mean(z[learn] < 14) > 0.13 or np.mean(z[learn] > 245) > 0.50:
        return {}, None
    yy = (y - h * 0.5) / h
    xx = (x - w * 0.5) / w
    yy *= 2 * np.pi
    xx *= 2 * np.pi

    # Dense observation of the unmasked region, bounded sample for refinement.
    def thin(test, cap=6700):
        ind = np.flatnonzero(test)
        return (
            ind
            if len(ind) <= cap
            else ind[np.floor(np.arange(cap) * len(ind) / cap).astype(np.int64)]
        )

    rows = thin(learn, 5600)
    qa = thin(hold, 4200)

    def coordinates(t):
        return t.ravel()[rows]

    X, Y, Z = map(coordinates, (xx, yy, z))

    def fit(freq, test):
        xf, yf = xx.ravel()[test], yy.ravel()[test]
        a = [np.ones_like(xf), xf, yf]
        for fx, fy in freq:
            ph = fx * xf + fy * yf
            a.extend((np.cos(ph), np.sin(ph)))
        return np.column_stack(a)

    def weights(freq):
        return np.linalg.lstsq(fit(freq, rows), Z, rcond=1.0e-6)[0]

    initial = weights([])
    base = initial[0] + initial[1] * xx + initial[2] * yy
    signal = z - base
    std = np.std(signal[learn])
    if std < 10:
        return {}, None
    weightZ = signal * learn
    padH, padW = cv.getOptimalDFTSize(h * 2), cv.getOptimalDFTSize(w * 2)
    a = np.abs(np.fft.rfft2(weightZ, s=(padH, padW))) / learn.sum()
    fx = np.fft.rfftfreq(padW)
    fy = np.fft.fftfreq(padH)
    speed = (fx[None, :] ** 2 + fy[:, None] ** 2) ** 0.5
    a[(speed < 0.055) | (speed > 0.53)] = 0.0
    energy = float(a.max() / std)
    meta = dict(periodicity=round(energy, 3))
    if energy < 0.132:
        return meta, None
    maxima = (a >= cv.dilate(a, np.ones((7, 7), np.uint8))) & (a / std > 0.051)
    iy, ix = np.where(maxima)
    ranked = np.argsort(-a[iy, ix])
    if not len(ranked):
        return meta, None
    # Estimate sub-pixel frequency by maximizing the residual periodogram.
    # A repeat is accepted only if it predicts genuinely unseen original dots.
    freq = []
    for i in ranked[:9]:
        f0 = np.array([fx[ix[i]] * w, fy[iy[i]] * h])
        if any(
            np.linalg.norm(f0 - u) < 1.6 or np.linalg.norm(f0 + u) < 1.6 for u in freq
        ):
            continue
        v = weights(freq)
        residual = Z - fit(freq, rows) @ v

        def obj(f):
            angle = f[0] * X + f[1] * Y
            cos = np.cos(angle) * residual
            sin = np.sin(angle) * residual
            u = cos.mean()
            v = sin.mean()
            g = -2.0 * (v * cos - u * sin)
            return -(u**2 + v**2), np.array([(g * X).mean(), (g * Y).mean()])

        opt = minimize(
            obj,
            f0,
            jac=True,
            method="L-BFGS-B",
            bounds=[(u - 0.46, u + 0.46) for u in f0],
            options={"maxiter": 14, "ftol": 1e-10},
        )
        if -opt.fun < max(1.0, (std * 0.038) ** 2):
            continue
        freq.append(opt.x)
        val = fit(freq, qa) @ weights(freq)
        err = np.abs(val.clip(0, 255) - z.ravel()[qa])
        if err.mean() < 2.25:
            break
    if not freq:
        return meta, None
    v = weights(freq)
    vpred = (fit(freq, qa) @ v).clip(0, 255)
    err = np.abs(vpred - z.ravel()[qa])
    baseline = np.abs(base.ravel()[qa] - z.ravel()[qa]).mean()
    meta.update(heldMAE=round(float(err.mean()), 3), heldN=len(qa), waves=len(freq))
    if err.mean() > min(6.0, 0.22 * baseline) or np.quantile(err, 0.96) > 18.0:
        return meta, None
    # The support may not bridge a line-art edge, even when most of the
    # other pixels have a wonderful screentone fit.
    if np.mean(err > 32) > 0.008:
        return meta, None
    test = mask[at]
    restored = np.rint(fit(freq, test.ravel()) @ v).clip(0, 255).astype(np.uint8)
    meta["periodsPx"] = [round(float(1.0 / np.hypot(j / w, i / h)), 3) for j, i in freq]
    return meta, restored
