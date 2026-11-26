import sys, threading, functools, http.server, socketserver
from playwright.sync_api import sync_playwright
SITE, OUT = sys.argv[1], sys.argv[2]
class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self): self.send_header('Cache-Control', 'no-cache'); super().end_headers()
    def log_message(self, *a): pass
srv = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(H, directory=SITE))
port = srv.server_address[1]; threading.Thread(target=srv.serve_forever, daemon=True).start()
errs = []
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1500, 'height': 950}, device_scale_factor=1.3)
    pg.on('console', lambda m: m.type == 'error' and errs.append(m.text)); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'http://127.0.0.1:{port}/'); pg.wait_for_timeout(800)
    for t in ['overview', 'problems', 'prizes', 'activity', 'catalogs', 'about']:
        pg.click(f'button[data-tab="{t}"]'); pg.wait_for_timeout(500)
        info = pg.evaluate("() => ({active: document.querySelector('.panel-tab.active')?.dataset.panel, rows: document.querySelectorAll('.panel-tab.active tbody tr').length, li: document.querySelectorAll('.panel-tab.active .timeline li').length, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth})")
        print(t, info); pg.screenshot(path=f'{OUT}/shot_{t}.png')
    # interactions: filter + row click + drawer
    pg.click('button[data-tab="problems"]'); pg.wait_for_timeout(300)
    sel = pg.query_selector('#pr-table select[data-f="status"]')
    if sel:
        opts = sel.eval_on_selector_all('option', 'os => os.map(o => o.value)')
        sel.select_option(opts[-1]); pg.wait_for_timeout(200)
        print('after status filter:', pg.inner_text('#pr-meta'))
    pg.click('#pr-clear'); pg.wait_for_timeout(200)
    pg.click('#pr-table tbody tr'); pg.wait_for_timeout(400)
    print('drawer open:', pg.is_visible('#drawer'), pg.url)
    pg.screenshot(path=f'{OUT}/shot_drawer.png')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300); print('drawer closed:', not pg.is_visible('#drawer'))
    pg.click('#theme-toggle'); pg.wait_for_timeout(200); pg.click('button[data-tab="overview"]'); pg.wait_for_timeout(300)
    pg.screenshot(path=f'{OUT}/shot_overview_dark.png')
    b.close()
print('console errors:', errs); sys.exit(1 if errs else 0)
