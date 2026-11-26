# awesome-open-problems. Every target is offline unless it says otherwise.
PY ?= python3
PORT ?= 8765

.PHONY: build check serve refresh og shots test

build:           ## validate data/ and write site/data.json, catalog.csv, feed.xml and the README list
	$(PY) scripts/build.py

check: build     ## fail if the build changed a tracked generated file (run before committing)
	git diff --exit-code --stat -- README.md site/catalog.csv site/feed.xml

serve:           ## the static site on loopback only
	$(PY) -m http.server $(PORT) --bind 127.0.0.1 --directory site

refresh:         ## NETWORK: stale entries and a link check, report in reports/
	$(PY) scripts/refresh.py

test:            ## headless checks of the site (needs Playwright)
	$(PY) scripts/smoke.py site /tmp/big-problems-smoke
	$(PY) scripts/test_bookmarks.py site /tmp/big-problems-smoke
	$(PY) scripts/test_drawer.py site /tmp/big-problems-smoke

og:              ## site/og.png social preview (needs Playwright)
	$(PY) scripts/og_image.py

shots:           ## screenshots/*.png for the README (needs Playwright)
	$(PY) scripts/screenshots.py
