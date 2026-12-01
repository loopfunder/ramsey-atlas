"""Local headless QA. Serve only files in the Pages artifact, under a project prefix."""
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import unquote, urlsplit
import argparse
import mimetypes

ROOT = Path(__file__).resolve().parents[1]
PREFIX = '/ramsey-atlas/'
PUBLIC = {'src', 'graphs', 'thumbs', 'shots', 'index.html', 'LICENSE', 'LICENSE-GRAPHS', 'NOTICE'}


class PagesFiles(BaseHTTPRequestHandler):
    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        key = path[len(PREFIX):] or 'index.html'
        if not path.startswith(PREFIX) or key not in self.server.assets:
            return self.send_error(404)
        data = self.server.assets[key]
        self.send_response(200)
        self.send_header('Content-Type', mimetypes.guess_type(key)[0] or 'application/octet-stream')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


@contextmanager
def pages():
    # Snapshot the Pages layout, so a viewer dependency on an unpackaged repository
    # file fails even when the test runs inside a complete checkout.
    assets = {}
    for name in PUBLIC:
        path = ROOT / name
        for file in path.rglob('*') if path.is_dir() else [path]:
            if file.is_file() and not file.name.startswith('.'):
                assets[file.relative_to(ROOT).as_posix()] = file.read_bytes()
    with ThreadingHTTPServer(('127.0.0.1', 0), PagesFiles) as server:
        server.assets = assets
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield f'http://127.0.0.1:{server.server_port}{PREFIX}'
        finally:
            server.shutdown()


def browser_options():
    parser = argparse.ArgumentParser()
    parser.add_argument('--chromium')
    parser.add_argument('--single-process', action='store_true')
    parser.add_argument('--capture', action='store_true')
    args = parser.parse_args()
    flags = ['--single-process', '--in-process-gpu', '--disable-gpu', '--no-zygote'] if args.single_process else []
    return dict(headless=True, executable_path=args.chromium, args=flags)
