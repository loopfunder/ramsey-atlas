"""Exercise the public catalogue with the generated registry in an isolated browser."""
import json
import os
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
index = json.loads((root / 'graphs/index.json').read_text())
entries = index['graphs']
open_items = index['open']
with ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=root)) as server, sync_playwright() as runner:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}/'
    browser = runner.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    for width, height in [(375, 812), (1440, 940)]:
        context = browser.new_context(viewport={'width': width, 'height': height}, permissions=['clipboard-read', 'clipboard-write'], reduced_motion='reduce', color_scheme='light')
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(url, wait_until='networkidle')
        assert page.get_by_role('button', name='Flip diagram').count() == 1, 'No interactive specimen on the landing page'
        plate = page.locator('#featured-diagram')
        before = plate.locator('line').count()
        page.get_by_role('button', name='Flip diagram').click()
        assert plate.locator('.edge--comp').count() > 0 and before > 0
        page.get_by_role('button', name='Flip diagram').click()
        assert len(entries) == page.locator('.graph-card').count()
        for tier in ('all', 'starter', 'standard', 'showcase'):
            page.locator('#slot-tier').select_option(tier)
            wanted = [i for i in open_items if tier == 'all' or i['detail']['tier'] == tier]
            assert page.locator('.slot-card').count() == len(wanted)
            for i, item in enumerate(wanted):
                card = page.locator('.slot-card').nth(i)
                detail = item['detail']
                assert detail['summary'] in card.inner_text()
                assert f"{detail['effort']['minutes']} min" in card.inner_text()
                assert card.locator('img').get_attribute('src') == './' + detail['preview']
                assert card.locator('.slot-link').get_attribute('href') == 'https://loopfunder.com/help-build/ramsey-atlas'
        for entry in entries:
            card = page.locator('.graph-card').filter(has=page.locator(f'[href="#{entry["id"]}"]'))
            assert entry['title'] in card.inner_text() and entry['author'] in card.inner_text()
            card.get_by_role('button', name='Copy link').click()
            assert page.evaluate('navigator.clipboard.readText()') == url + '#' + entry['id']
        assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
        page.evaluate('window.scrollTo(0,0)')
        if '--capture' in sys.argv:
            page.screenshot(path=root / f'scratch/catalogue-{width}.png', full_page=True)
        page.goto(url + '#' + entries[-1]['id'])
        page.locator('#graph-title').wait_for()
        page.get_by_role('button', name='Dark theme').click()
        assert page.evaluate('getComputedStyle(document.documentElement).colorScheme') == 'dark'
        assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
        if '--capture' in sys.argv:
            page.screenshot(path=root / f'scratch/specimen-{width}.png', full_page=True)
        page.route('**/graphs/index.json', lambda route: route.fulfill(json={'graphs': []}))
        page.goto(url)
        page.reload(wait_until='networkidle')
        page.get_by_role('heading', name='The first drawer is open').wait_for()
        assert not page.locator('.graph-card').count() and not page.locator('#feature').is_visible()
        assert not errors, errors
        context.close()
        print(f'{width} × {height} passed')
    browser.close()
