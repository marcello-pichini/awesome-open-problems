#!/usr/bin/env python3
"""screenshots/*.png for the README (light mode). Needs Playwright; Pillow, if present, shrinks the files."""
import sys
import pathlib

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from _serve import ROOT, serve  # noqa: E402

OUT = ROOT / "screenshots"
VIEWS = [("overview", "#overview"), ("catalog", "#problems"), ("entry", "#problems:riemann-hypothesis"),
         ("activity", "#activity")]


def shrink(path):
    try:
        from PIL import Image
    except ImportError:
        return
    with Image.open(path) as im:
        im.convert("RGB").quantize(colors=256, method=Image.Quantize.MEDIANCUT).save(path, optimize=True)


OUT.mkdir(exist_ok=True)
base = serve()
with sync_playwright() as p:
    b = p.chromium.launch()
    for name, frag in VIEWS:
        pg = b.new_page(viewport={"width": 1500, "height": 900}, device_scale_factor=1.25, color_scheme="light")
        pg.goto(base + frag)
        pg.wait_for_timeout(1200)
        f = OUT / f"{name}.png"
        pg.screenshot(path=str(f))
        pg.close()
        shrink(f)
        print(f"{f.relative_to(ROOT)} ({f.stat().st_size // 1024} KB)")
    b.close()
