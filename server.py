#!/usr/bin/env python3
"""
Local static + API HTTP server for @paaek bio site.
Zero third-party dependencies (Python stdlib only).
"""

from __future__ import annotations

import argparse
import html
import json
import mimetypes
import os
import platform
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any


ROOT_DIR = Path(__file__).resolve().parent
ASSETS_DIR = ROOT_DIR / "assets"
AUDIO_DIR = ROOT_DIR / "audio"
START_TIME = time.time()

MAX_AUDIO_UPLOAD_BYTES = 64 * 1024 * 1024  # 64 MB

MIME_OVERRIDES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".flac": "audio/flac",
}

TRACK_DEFINITIONS = [
    {
        "id": "smoke-it-off",
        "title": "SMOKE IT OFF! (Slowed + Reverb)",
        "artist": "Lumi Athena & jnhygs",
        "cover": "./assets/covers/smoke-it-off.jpg",
        "preview": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview221/v4/99/57/fb/9957fb42-cc3e-f32b-67ae-002963a99f13/mzaf_14742031256355465287.plus.aac.p.m4a",
        "keywords": ("smoke", "lumi"),
        "nativeSlowed": False,
    },
    {
        "id": "machine",
        "title": "machine",
        "artist": "auratoshi",
        "cover": "./assets/covers/machine.jpg",
        "preview": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview221/v4/ac/dd/62/acdd623e-c78d-114c-1dd6-0342041f5f27/mzaf_7148939070374650443.plus.aac.p.m4a",
        "keywords": ("machine", "auratoshi"),
        "nativeSlowed": False,
    },
    {
        "id": "stressed-out",
        "title": "Stressed Out",
        "artist": "twenty one pilots",
        "cover": "./assets/covers/stressed-out.jpg",
        "preview": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview221/v4/a9/74/e8/a974e8f2-0693-9371-bb6c-87047a486254/mzaf_1898989387861959316.plus.aac.p.m4a",
        "keywords": ("stressed", "twenty", "pilots"),
        "nativeSlowed": False,
    },
]

VALID_TRACK_IDS = {item["id"] for item in TRACK_DEFINITIONS}
AUDIO_EXTENSIONS = {".mp3", ".m4a", ".ogg", ".wav", ".flac", ".aac"}
USERNAME_RE = re.compile(r"^[a-zA-Z0-9_-]{1,39}$")
OG_IMAGE_RE = re.compile(
    r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)["\']',
    re.IGNORECASE,
)
GH_TD_RE = re.compile(r"<td\b([^>]*)>", re.IGNORECASE)
GH_TOOLTIP_RE = re.compile(
    r'<tool-tip[^>]*\bfor=["\']([^"\']+)["\'][^>]*>(.*?)</tool-tip>',
    re.IGNORECASE | re.DOTALL,
)
GH_TOTAL_RE = re.compile(
    r"([\d,]+)\s+contributions?\s+in\s+the\s+last\s+year",
    re.IGNORECASE,
)

_AVATAR_CACHE: dict[str, tuple[float, str, bytes]] = {}
_AVATAR_LOCK = threading.Lock()
_CONTRIB_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_CONTRIB_LOCK = threading.Lock()
CACHE_TTL = 900.0
CONTRIB_CACHE_TTL = 30.0


def guess_mime(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in MIME_OVERRIDES:
        return MIME_OVERRIDES[ext]
    guessed, _ = mimetypes.guess_type(str(path))
    return guessed or "application/octet-stream"


def find_local_audio(track_id: str, keywords: tuple[str, ...]) -> str | None:
    if not AUDIO_DIR.exists():
        return None
    entries = [
        e for e in sorted(AUDIO_DIR.iterdir())
        if e.is_file() and e.suffix.lower() in AUDIO_EXTENSIONS
    ]
    for entry in entries:
        if entry.stem.lower() == track_id:
            return "./audio/" + urllib.parse.quote(entry.name)
    for entry in entries:
        low = entry.name.lower()
        if any(kw in low for kw in keywords):
            return "./audio/" + urllib.parse.quote(entry.name)
    return None


def build_tracks_payload() -> list[dict[str, Any]]:
    tracks: list[dict[str, Any]] = []
    for item in TRACK_DEFINITIONS:
        local_src = find_local_audio(item["id"], item["keywords"])
        tracks.append(
            {
                "id": item["id"],
                "title": item["title"],
                "artist": item["artist"],
                "cover": item["cover"],
                "src": local_src or item["preview"],
                "isLocal": bool(local_src),
                "nativeSlowed": item["nativeSlowed"],
            }
        )
    return tracks


def fetch_url_bytes(url: str, headers: dict[str, str] | None = None, timeout: float = 8.0) -> tuple[str, bytes]:
    req_headers = {"User-Agent": "Mozilla/5.0"}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, headers=req_headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        ct = resp.headers.get("Content-Type", "application/octet-stream")
        return ct, resp.read()


def resolve_telegram_avatar(username: str) -> tuple[str, bytes, str]:
    key = username.lower()
    now = time.time()
    with _AVATAR_LOCK:
        cached = _AVATAR_CACHE.get(key)
        if cached and (now - cached[0]) < CACHE_TTL:
            return cached[1], cached[2], "memory-cache"

    try:
        _, page_bytes = fetch_url_bytes(
            f"https://t.me/{username}",
            headers={"User-Agent": "TelegramBot (like TwitterBot)"},
            timeout=6.0,
        )
        page_html = page_bytes.decode("utf-8", errors="replace")
        match = OG_IMAGE_RE.search(page_html)
        if match:
            og_url = html.unescape(match.group(1))
            if og_url.startswith("http") and "telegram.org/img/t_logo" not in og_url:
                ct, img_bytes = fetch_url_bytes(og_url, timeout=8.0)
                if img_bytes:
                    with _AVATAR_LOCK:
                        _AVATAR_CACHE[key] = (now, ct, img_bytes)
                    return ct, img_bytes, "t.me-og"
    except Exception:
        pass

    try:
        ct, img_bytes = fetch_url_bytes(
            f"https://unavatar.io/telegram/{urllib.parse.quote(username)}",
            timeout=8.0,
        )
        if img_bytes:
            with _AVATAR_LOCK:
                _AVATAR_CACHE[key] = (now, ct, img_bytes)
            return ct, img_bytes, "unavatar"
    except Exception:
        pass

    local_avatar = ASSETS_DIR / "avatar.jpg"
    if key == "paaek" and local_avatar.is_file():
        return "image/jpeg", local_avatar.read_bytes(), "local-fallback"

    raise FileNotFoundError(f"Avatar not available for {username}")


def resolve_github_contributions(username: str, force_fresh: bool = False) -> dict[str, Any]:
    key = username.lower()
    now = time.time()
    if not force_fresh:
        with _CONTRIB_LOCK:
            cached = _CONTRIB_CACHE.get(key)
            if cached and (now - cached[0]) < CONTRIB_CACHE_TTL:
                return cached[1]

    # 1. Parse directly from github.com/users/<username>/contributions
    try:
        _, raw_html = fetch_url_bytes(
            f"https://github.com/users/{urllib.parse.quote(username)}/contributions",
            headers={"User-Agent": "Mozilla/5.0"},
            timeout=10.0,
        )
        page = raw_html.decode("utf-8", errors="replace")

        tooltip_counts: dict[str, int] = {}
        for tid, body in GH_TOOLTIP_RE.findall(page):
            txt = html.unescape(body).strip()
            num_m = re.match(r"^(\d+)\s+contribution", txt, re.I)
            tooltip_counts[tid] = int(num_m.group(1)) if num_m else 0

        items: list[dict[str, Any]] = []
        for attrs in GH_TD_RE.findall(page):
            if "ContributionCalendar-day" not in attrs:
                continue
            date_m = re.search(r'data-date=["\'](\d{4}-\d{2}-\d{2})["\']', attrs)
            level_m = re.search(r'data-level=["\'](\d+)["\']', attrs)
            id_m = re.search(r'id=["\']([^"\']+)["\']', attrs)
            if not date_m or not level_m:
                continue
            cid = id_m.group(1) if id_m else ""
            level = int(level_m.group(1))
            count = tooltip_counts.get(cid, level)
            items.append({"date": date_m.group(1), "count": count, "level": level})

        if items:
            items.sort(key=lambda x: x["date"])
            total_m = GH_TOTAL_RE.search(page)
            total = int(total_m.group(1).replace(",", "")) if total_m else sum(x["count"] for x in items)
            payload = {
                "username": username,
                "source": "github.com",
                "total": total,
                "contributions": items,
            }
            with _CONTRIB_LOCK:
                _CONTRIB_CACHE[key] = (now, payload)
            return payload
    except Exception:
        pass

    # 2. Fallback to public contributions JSON API
    try:
        _, raw_json = fetch_url_bytes(
            f"https://github-contributions-api.jogruber.de/v4/{urllib.parse.quote(username)}?y=last",
            timeout=8.0,
        )
        parsed = json.loads(raw_json.decode("utf-8"))
        contribs = parsed.get("contributions") or []
        total_dict = parsed.get("total") or {}
        total = total_dict.get("lastYear") or sum(c.get("count", 0) for c in contribs)
        if contribs:
            payload = {
                "username": username,
                "source": "contributions-api",
                "total": total,
                "contributions": contribs,
            }
            with _CONTRIB_LOCK:
                _CONTRIB_CACHE[key] = (now, payload)
            return payload
    except Exception:
        pass

    # 3. Local snapshot fallback for ItsFLoweS
    snap = ASSETS_DIR / "contributions.json"
    if key == "itsflowes" and snap.is_file():
        parsed = json.loads(snap.read_text(encoding="utf-8"))
        contribs = parsed.get("contributions") or []
        total_dict = parsed.get("total") or {}
        return {
            "username": username,
            "source": "local-snapshot",
            "total": total_dict.get("lastYear") or 0,
            "contributions": contribs,
        }

    raise FileNotFoundError(f"Contributions not available for {username}")


class BioSiteHandler(BaseHTTPRequestHandler):
    server_version = "PaaekBioPython/1.2"

    def log_message(self, format: str, *args: Any) -> None:
        timestamp = time.strftime("%H:%M:%S")
        sys.stdout.write(f"[{timestamp}] {self.address_string()} - {format % args}\n")

    def send_cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, HEAD, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Range, Content-Type, X-Filename")

    def send_json(self, payload: dict[str, Any], status: int = HTTPStatus.OK) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(raw)

    def do_OPTIONS(self) -> None:
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_cors_headers()
        self.end_headers()

    def do_HEAD(self) -> None:
        self.handle_get_or_head()

    def do_GET(self) -> None:
        self.handle_get_or_head()

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/api/audio/"):
            track_id = parsed.path[len("/api/audio/"):].strip("/")
            if track_id not in VALID_TRACK_IDS:
                self.send_json({"error": "Unknown track id"}, HTTPStatus.BAD_REQUEST)
                return

            content_len = int(self.headers.get("Content-Length", "0") or "0")
            if content_len <= 0 or content_len > MAX_AUDIO_UPLOAD_BYTES:
                self.send_json({"error": "Invalid file size"}, HTTPStatus.BAD_REQUEST)
                return

            raw_name = urllib.parse.unquote(self.headers.get("X-Filename", "")).strip()
            ext = Path(raw_name).suffix.lower()
            if ext not in AUDIO_EXTENSIONS:
                ext = ".mp3"

            AUDIO_DIR.mkdir(parents=True, exist_ok=True)
            for old_ext in AUDIO_EXTENSIONS:
                old_file = AUDIO_DIR / f"{track_id}{old_ext}"
                if old_file.exists():
                    old_file.unlink()

            dest = AUDIO_DIR / f"{track_id}{ext}"
            remaining = content_len
            with dest.open("wb") as fh:
                while remaining > 0:
                    chunk = self.rfile.read(min(65536, remaining))
                    if not chunk:
                        break
                    fh.write(chunk)
                    remaining -= len(chunk)

            self.send_json({"ok": True, "id": track_id, "src": f"./audio/{dest.name}"})
            return

        self.send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)

    def handle_get_or_head(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if path == "/api/health":
            self.send_json(
                {
                    "ok": True,
                    "python": platform.python_version(),
                    "uptime_sec": round(time.time() - START_TIME, 1),
                    "tracks": len(TRACK_DEFINITIONS),
                }
            )
            return

        if path == "/api/tracks":
            self.send_json({"backend": True, "tracks": build_tracks_payload()})
            return

        if path == "/api/github/contributions":
            raw_user = (query.get("user") or ["ItsFLoweS"])[0].strip()
            force_fresh = (query.get("fresh") or ["0"])[0] == "1"
            if not USERNAME_RE.match(raw_user):
                self.send_json({"error": "Invalid GitHub username"}, HTTPStatus.BAD_REQUEST)
                return
            try:
                payload = resolve_github_contributions(raw_user, force_fresh=force_fresh)
            except FileNotFoundError:
                self.send_json({"error": "Contributions not found"}, HTTPStatus.NOT_FOUND)
                return
            self.send_json(payload)
            return

        if path == "/api/telegram/avatar":
            raw_user = (query.get("user") or ["paaek"])[0].lstrip("@").strip()
            if not USERNAME_RE.match(raw_user):
                self.send_json({"error": "Invalid Telegram username"}, HTTPStatus.BAD_REQUEST)
                return
            try:
                content_type, data, source = resolve_telegram_avatar(raw_user)
            except FileNotFoundError:
                self.send_json({"error": "Avatar not found"}, HTTPStatus.NOT_FOUND)
                return

            self.send_response(HTTPStatus.OK)
            self.send_cors_headers()
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "public, max-age=600")
            self.send_header("X-Avatar-Source", source)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(data)
            return

        self.serve_static(path)

    def serve_static(self, url_path: str) -> None:
        rel = urllib.parse.unquote(url_path.lstrip("/"))
        if not rel:
            rel = "index.html"

        target = (ROOT_DIR / rel).resolve()
        try:
            is_inside = os.path.commonpath([str(ROOT_DIR), str(target)]) == str(ROOT_DIR)
        except ValueError:
            is_inside = False

        if not is_inside:
            self.send_error(HTTPStatus.FORBIDDEN, "Access denied")
            return

        if target.is_dir():
            target = target / "index.html"

        if not target.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, "File not found")
            return

        if target.name == Path(__file__).name:
            self.send_error(HTTPStatus.FORBIDDEN, "Forbidden")
            return

        file_size = target.stat().st_size
        mime = guess_mime(target)
        range_header = self.headers.get("Range")

        if range_header and range_header.startswith("bytes="):
            spec = range_header[6:].split(",")[0].strip()
            start_str, _, end_str = spec.partition("-")
            try:
                if start_str == "":
                    suffix = int(end_str)
                    start = max(0, file_size - suffix)
                    end = file_size - 1
                else:
                    start = int(start_str)
                    end = int(end_str) if end_str else file_size - 1
            except ValueError:
                self.send_error(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                return

            if start >= file_size or end < start:
                self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                self.send_header("Content-Range", f"bytes */{file_size}")
                self.end_headers()
                return

            end = min(end, file_size - 1)
            length = end - start + 1

            self.send_response(HTTPStatus.PARTIAL_CONTENT)
            self.send_cors_headers()
            self.send_header("Content-Type", mime)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
            self.send_header("Content-Length", str(length))
            self.end_headers()

            if self.command != "HEAD":
                with target.open("rb") as fh:
                    fh.seek(start)
                    remaining = length
                    while remaining > 0:
                        chunk = fh.read(min(65536, remaining))
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        remaining -= len(chunk)
            return

        self.send_response(HTTPStatus.OK)
        self.send_cors_headers()
        self.send_header("Content-Type", mime)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(file_size))
        self.end_headers()

        if self.command != "HEAD":
            with target.open("rb") as fh:
                while True:
                    chunk = fh.read(65536)
                    if not chunk:
                        break
                    self.wfile.write(chunk)


def main() -> None:
    parser = argparse.ArgumentParser(description="Host @paaek bio website locally with Python")
    parser.add_argument("--host", default=os.environ.get("HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8080")))
    args = parser.parse_args()

    httpd = ThreadingHTTPServer((args.host, args.port), BioSiteHandler)
    print(f"Serving @paaek bio site at http://{args.host}:{args.port}")
    print("API: /api/health, /api/tracks, /api/telegram/avatar, /api/github/contributions")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server...")
        httpd.server_close()


if __name__ == "__main__":
    main()
