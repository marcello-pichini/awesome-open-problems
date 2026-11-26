#!/usr/bin/env python3
"""site/og.png: the social preview image (1200x630), the Overview tab in light mode. Needs Playwright."""
import sys
import pathlib

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from _serve import ROOT, serve  # noqa: E402

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 1200, "height": 630}, color_scheme="light")
    pg.goto(serve() + "#overview")
    pg.wait_for_timeout(1200)
    pg.screenshot(path=str(ROOT / "site/og.png"))
    b.close()
print("wrote site/og.png")
