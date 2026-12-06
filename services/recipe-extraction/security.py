"""Hardening helpers for the extraction API (see docs/specs/deploy.md):
private-address blocking for outbound downloads, a per-IP rate limiter,
transcript/OCR text cleaning, video length limits and the sweep that removes
abandoned files from the shared-videos folder.
"""

import ipaddress
import logging
import math
import os
import socket
import subprocess
import threading
import time
import unicodedata
from pathlib import Path
from typing import Callable, Dict, Iterable, List, Optional, Tuple

logger = logging.getLogger(__name__)


def env_int(name: str, fallback: int) -> int:
    """A positive integer from the environment, or `fallback`."""
    try:
        value = int(os.getenv(name, ""))
    except ValueError:
        return fallback
    return value if value > 0 else fallback


# ---- SSRF: outbound downloads may only reach public addresses. ----


def is_public_address(address: str) -> bool:
    """False for loopback, private, link-local (cloud metadata), multicast,
    reserved, unspecified and carrier-grade NAT addresses, including IPv4
    addresses wrapped in IPv6."""
    try:
        ip = ipaddress.ip_address(address.split("%", 1)[0])
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


def resolve_host_addresses(hostname: str) -> List[str]:
    """Every address `hostname` resolves to (IPv4 and IPv6)."""
    return sorted({info[4][0] for info in socket.getaddrinfo(hostname, 443, proto=socket.IPPROTO_TCP)})


def assert_public_host(
    hostname: str, resolve: Callable[[str], Iterable[str]] = resolve_host_addresses
) -> None:
    """Raises ValueError unless `hostname` resolves only to public addresses."""
    try:
        addresses = list(resolve(hostname))
    except OSError as error:
        raise ValueError("The download host could not be resolved.") from error
    if not addresses or not all(is_public_address(address) for address in addresses):
        raise ValueError("The download host is not a public address.")


# ---- Per-IP rate limit (fixed window, in memory, one process). ----


class RateLimiter:
    """Counts requests per key within a fixed window."""

    def __init__(self, limit: int, window_seconds: float, max_keys: int = 50_000):
        self.limit = limit
        self.window = window_seconds
        self.max_keys = max_keys
        self._windows: Dict[str, Tuple[int, float]] = {}
        self._lock = threading.Lock()

    def hit(self, key: str, now: Optional[float] = None) -> Optional[int]:
        """Counts one request. Returns None when allowed, otherwise the
        seconds until the window resets."""
        now = time.monotonic() if now is None else now
        with self._lock:
            count, reset_at = self._windows.get(key, (0, 0.0))
            if reset_at <= now:
                if len(self._windows) >= self.max_keys:
                    self._windows = {k: v for k, v in self._windows.items() if v[1] > now}
                    if len(self._windows) >= self.max_keys:
                        self._windows.clear()
                count, reset_at = 0, now + self.window
            count += 1
            self._windows[key] = (count, reset_at)
        if count > self.limit:
            return max(1, math.ceil(reset_at - now))
        return None


# ---- Untrusted text from transcription and OCR. ----

MAX_TRANSCRIPT_CHARS = 50_000
MAX_OCR_TEXT_CHARS = 500


def sanitize_text(value: str, max_chars: int) -> str:
    """NFKC-normalizes, removes control and format characters (keeping
    newlines and tabs as spaces), collapses whitespace and truncates."""
    normalized = unicodedata.normalize("NFKC", value)
    kept = "".join(
        " " if char in "\t\r\n" else char
        for char in normalized
        if char in "\t\r\n" or unicodedata.category(char)[0] != "C"
    )
    return " ".join(kept.split())[:max_chars]


# ---- Video length. ----


def video_duration_seconds(path: Path) -> Optional[float]:
    """The container duration from ffprobe, or None if ffprobe is not
    installed. Raises ValueError when the file is not a readable video."""
    try:
        probe = subprocess.run(
            [
                "ffprobe", "-v", "error", "-select_streams", "v:0",
                "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1", str(path),
            ],
            check=True, capture_output=True, text=True, timeout=15,
        )
    except FileNotFoundError:
        return None
    except (subprocess.SubprocessError, OSError) as error:
        raise ValueError("The file is not a readable video.") from error
    try:
        duration = float(probe.stdout.strip().splitlines()[0])
    except (ValueError, IndexError) as error:
        raise ValueError("The file is not a readable video.") from error
    if not math.isfinite(duration) or duration <= 0:
        raise ValueError("The file is not a readable video.")
    return duration


# ---- Shared-videos sweep. ----


def sweep_shared_dir(directory: Path, max_age_seconds: float, now: Optional[float] = None) -> int:
    """Deletes regular files in `directory` older than `max_age_seconds`
    (by modification time). Returns how many were removed. Never follows
    symlinks or descends into folders."""
    now = time.time() if now is None else now
    removed = 0
    try:
        entries = list(directory.iterdir())
    except FileNotFoundError:
        return 0
    for entry in entries:
        try:
            if entry.is_symlink() or not entry.is_file():
                continue
            if now - entry.stat().st_mtime > max_age_seconds:
                entry.unlink(missing_ok=True)
                removed += 1
        except OSError:
            logger.warning("shared_video_sweep_failed file=%s", entry.name)
    return removed


def start_sweeper(directory: Path, max_age_seconds: float, interval_seconds: float) -> threading.Event:
    """Runs sweep_shared_dir every `interval_seconds` on a daemon thread.
    Set the returned event to stop it."""
    stop = threading.Event()

    def loop() -> None:
        while not stop.is_set():
            removed = sweep_shared_dir(directory, max_age_seconds)
            if removed:
                logger.info("shared_video_sweep removed=%d", removed)
            stop.wait(interval_seconds)

    threading.Thread(target=loop, name="shared-video-sweeper", daemon=True).start()
    return stop
