#!/usr/bin/env python3
"""Blush Notes: apre Blush Note Studio in una finestra tutta sua (modalità app di Brave/Chromium)."""
import functools, shutil, subprocess, sys, threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import urlopen

DIST = Path(__file__).resolve().parent / "dist"
PORT = 4173  # sempre la stessa: le note sono legate a questo indirizzo
URL = f"http://localhost:{PORT}/"
PROFILE = Path.home() / ".config" / "blush-notes-app"  # archivio dati dell'app (le note)
BROWSERS = ("brave-browser", "brave", "brave-browser-stable", "chromium", "chromium-browser", "google-chrome", "google-chrome-stable")


class Handler(SimpleHTTPRequestHandler):
    # tipi di file espliciti: alcune versioni di Python non conoscono .mjs (serve al lettore PDF)
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff": "font/woff", ".woff2": "font/woff2", ".json": "application/json", ".pfb": "application/octet-stream", ".bcmap": "application/octet-stream", ".ttf": "font/ttf", ".wasm": "application/wasm"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")  # mai versioni vecchie in cache
        super().end_headers()

    def log_message(self, *args):
        pass


def already_serving():
    try:
        return "Petal Notes" in urlopen(URL, timeout=2).read().decode("utf-8", "ignore")
    except Exception:
        return False


def main():
    browser = next((shutil.which(b) for b in BROWSERS if shutil.which(b)), None)
    if not browser:
        sys.exit("Non trovo Brave né Chromium. Installa Brave e riprova.")

    if not already_serving():
        try:
            srv = ThreadingHTTPServer(("127.0.0.1", PORT), functools.partial(Handler, directory=str(DIST)))
        except OSError:
            sys.exit(f"La porta {PORT} è occupata da un altro programma. Chiudilo e riprova.")
        threading.Thread(target=srv.serve_forever, daemon=True).start()

    PROFILE.mkdir(parents=True, exist_ok=True)
    # Finché la finestra resta aperta questo comando aspetta; alla chiusura il server si spegne.
    subprocess.run([
        browser, f"--user-data-dir={PROFILE}", f"--app={URL}", "--class=blush-notes",
        "--no-first-run", "--no-default-browser-check", "--window-size=1280,820",
    ])


if __name__ == "__main__":
    main()
