"""Headless check that the detail panel closes on an outside click. Usage: python3 scripts/test_drawer.py site <outdir>"""
import sys, threading, functools, http.server, socketserver
from playwright.sync_api import sync_playwright
SITE = sys.argv[1]
class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self): self.send_header('Cache-Control', 'no-cache'); super().end_headers()
    def log_message(self, *a): pass
srv = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(H, directory=SITE)); port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
errs, fails = [], []
def check(cond, msg): print(('PASS ' if cond else 'FAIL ') + msg); cond or fails.append(msg)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1500, 'height': 950})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'http://127.0.0.1:{port}/#problems'); pg.wait_for_timeout(700)
    pg.click('#pr-table tbody tr:nth-child(1) td.title'); pg.wait_for_timeout(300)
    check(pg.is_visible('#drawer'), 'row click opens panel')
    pg.click('#drawer h3 >> nth=0'); pg.wait_for_timeout(200)
    check(pg.is_visible('#drawer'), 'click inside panel keeps it open')
    pg.click('.panel-tab.active h1'); pg.wait_for_timeout(300)   # page heading, outside the panel
    check(pg.is_hidden('#drawer') and ':' not in pg.evaluate('location.hash'), 'click outside closes panel and clears the hash')
    pg.click('#pr-table tbody tr:nth-child(1) td.title'); pg.wait_for_timeout(300)
    second = pg.get_attribute('#pr-table tbody tr:nth-child(2)', 'data-id')
    pg.click('#pr-table tbody tr:nth-child(2) td.title'); pg.wait_for_timeout(300)
    check(pg.is_visible('#drawer') and second in pg.url, 'clicking another row switches the panel to it')
    box = pg.locator('#drawer p').first.bounding_box()
    pg.mouse.move(box['x'] + 5, box['y'] + 5); pg.mouse.down(); pg.mouse.move(200, 500); pg.mouse.up(); pg.wait_for_timeout(200)
    check(pg.is_visible('#drawer'), 'text selection dragged outside does not close panel')
    pg.click('#pr-table tbody tr:nth-child(4) button.star'); pg.wait_for_timeout(200)
    check(pg.is_visible('#drawer'), 'starring a row leaves panel open')
    pg.click('button[data-tab="activity"]'); pg.wait_for_timeout(300)
    pg.click('#ac-list .t >> nth=0'); pg.wait_for_timeout(300)
    check(pg.is_visible('#drawer'), 'timeline title opens panel')
    pg.click('.panel-tab.active .lead'); pg.wait_for_timeout(300)
    check(pg.is_hidden('#drawer'), 'outside click closes panel on activity tab')
    b.close()
check(not errs, f'no page errors {errs}'); sys.exit(1 if fails else 0)
