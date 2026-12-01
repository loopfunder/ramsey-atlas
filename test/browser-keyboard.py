"""Optional local UI regression. Run with Python Playwright and an installed Chromium."""
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class StaticFiles(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check_viewport(page, url):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url, wait_until="networkidle")
    cards = page.locator(".graph-link")
    assert cards.count() >= 3
    cards.first.click()
    assert page.url.endswith("#r001")
    assert page.locator("#graph-title").is_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.locator("#mode-combined").click()
    assert page.locator("#panel-complement").is_hidden()
    page.locator("#mode-split").click()
    vertices = page.locator("#svg-complement .vertex")
    vertices.nth(2).focus()
    page.keyboard.press("Enter")
    assert "Vertex 2" in page.locator("#vertex-inspector").inner_text()
    assert vertices.nth(2).evaluate("e => e === document.activeElement"), "Activating a vertex dropped keyboard focus"
    page.keyboard.press("ArrowRight")
    assert vertices.nth(3).evaluate("e => e === document.activeElement"), "Focus failed to follow the selected vertex"
    page.keyboard.press("Escape")
    assert vertices.nth(3).evaluate("e => e === document.activeElement"), "Clearing focus left the keyboard on the page body"
    page.locator(".matrix-details summary").click()
    assert len(page.locator("#matrix-pre").inner_text().splitlines()) == 5
    page.locator("#next-graph").click()
    assert page.url.endswith("#r002")
    page.locator("#back").click()
    page.locator("#atlas").wait_for(state="visible")
    assert not errors, errors


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(StaticFiles, directory=ROOT)) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as runner:
                browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
                try:
                    for width, height in [(375, 812), (1280, 850)]:
                        context = browser.new_context(viewport={"width": width, "height": height})
                        try:
                            check_viewport(context.new_page(), f"http://127.0.0.1:{server.server_port}/")
                            print(f"{width} × {height} passed")
                        finally:
                            context.close()
                    assert not browser.contexts
                finally:
                    browser.close()
        finally:
            server.shutdown()
