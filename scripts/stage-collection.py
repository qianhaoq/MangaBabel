"""Build an offline macOS arm64 runtime from a dedicated, pinned venv.
No package installation or model downloads happen during application startup.
"""

import argparse
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import sysconfig

root = Path(__file__).resolve().parents[1]
source = root / "collection"
parser = argparse.ArgumentParser()
parser.add_argument("weights", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
if (
    sys.platform != "darwin"
    or platform.machine() != "arm64"
    or sys.version_info[:2] != (3, 12)
):
    parser.error("Use the portable arm64 macOS build of CPython 3.12")
if sys.base_prefix == sys.prefix:
    parser.error("Activate a clean venv with collection/requirements.txt first")
if args.output.exists():
    parser.error("Destination must be new")
os.umask(0o077)
pins = json.loads((source / "assets.lock.json").read_text())
for name, sha in pins.items():
    if hashlib.sha256((args.weights / name).read_bytes()).hexdigest() != sha:
        raise ValueError("Model or font mismatch " + name)
needed = {}
for line in (source / "requirements.txt").read_text().splitlines():
    name, version = line.split("==")
    needed[name] = version
    if importlib.metadata.version(name) != version:
        raise ValueError("Package version mismatch " + name)
actual = {d.name.lower().replace("_", "-") for d in importlib.metadata.distributions()}
if actual - needed.keys() - {"pip", "wheel"}:
    raise ValueError("Use a fresh environment " + str(actual - needed.keys()))
out = args.output.resolve()
weights = out / "weights"
py = out / "python"
base = Path(sys.base_prefix)
(py / "bin").mkdir(parents=True)
weights.mkdir()
for name in pins:
    shutil.copy2(args.weights / name, weights / name)
shutil.copy2(base / "bin/python3.12", py / "bin/python3.12")
ignore = shutil.ignore_patterns(
    "__pycache__", "*.pyc", "*.pyo", "site-packages", "pkgconfig", "*.a"
)
shutil.copytree(base / "lib", py / "lib", ignore=ignore, symlinks=True)
site = Path(sysconfig.get_paths()["purelib"])
shutil.copytree(
    site,
    py / "lib/python3.12/site-packages",
    symlinks=True,
    ignore=shutil.ignore_patterns(
        "__pycache__",
        "*.pyc",
        "*.pyo",
        "pip",
        "pip-*.dist-info",
        "_virtualenv*",
        "*.pth",
        "*.a",
    ),
)
for link in out.rglob("*"):
    if link.is_symlink() and (
        not link.resolve().is_relative_to(out) or not link.exists()
    ):
        raise ValueError("External or dangling link " + str(link))
subprocess.run(
    [
        py / "bin/python3.12",
        "-IB",
        "-c",
        "import cv2, numpy, scipy.optimize, PIL.Image, onnxruntime, torch, fontTools.ttLib; print('Runtime ready')",
    ],
    check=True,
    env={"PATH": "/usr/bin:/bin", "HOME": os.environ["HOME"]},
)
(out / "runtime.json").write_text(
    json.dumps(
        dict(
            os="darwin", arch="arm64", python=platform.python_version(), packages=needed
        ),
        indent=2,
    )
)
