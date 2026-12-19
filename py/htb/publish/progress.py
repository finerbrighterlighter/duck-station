"""Live progress of one publish run, written into its `publishes` row.

Fields (migration 1700000006): `step` (a step key below), `progress` (0-100) and
`log` (the last LOG_LINES lines as {time, text}). The admin Publish screen polls them.

    step      seconds  what runs
    collect     0.2    read the pending records
    cv          1      CV PDFs (WeasyPrint)
    build       3      astro build
    urls        0.1    check_urls.py
    pdfs        0.1    pdf_path files exist
    burmese     0.1    Myanmar line breaks on every page
    headers     0.1    _headers has a CSP
    weight      0.5    HTML+CSS+JS gzip of every page within PAGE_BUDGETS (estimate, not measured)
    layout      0.5    ops/check_layout.js (7 widths, 4 at once); runs at the same time as a11y,
                       so its own share is small and a11y carries the pair's time
    a11y        4      ops/a11y.js (pa11y at 390 and 1440 px, 7 pages at once)
    deploy      3      make the early upload live (htb.publish.deploy; not with --no-deploy)
    deploy_main 3      the same on the main Worker (only when main is on and beta worked)
    commit      0.2    copy the built fields into `published`
    swap        0.2    point the target links (current-beta, current-main) at the new release, prune

SECONDS are measured (2026-12-05): medians of 60 `publishes` rows for collect, cv, build,
commit and swap; the check pipeline on a copy of releases/current after plan A1-A4 for the
checks; deploy is the expected `versions deploy` time (A5; a full upload took 7 s).
WEIGHTS (2 per second, at least 1) set each step's share of the bar.

Each step starts at the summed weight of the steps before it (in checks.run_order), scaled
over the steps this run has (skipped checks, no CV, no upload drop out). `progress` reaches
100 only in done(). Throttle: at most one write per `every` seconds (default 1 s); a
change inside that second is written when the second ends (a timer), so a long
step never shows the step before it. done() and failed() always write at once.
"""

from __future__ import annotations

import threading
import time
from datetime import datetime, timezone

SECONDS = {
    "collect": 0.2, "cv": 1, "build": 3,
    "urls": 0.1, "pdfs": 0.1, "burmese": 0.1, "headers": 0.1, "stamps": 0.1, "exhibition": 0.1, "weight": 0.5, "images": 0.1, "layout": 0.5, "a11y": 4,
    "deploy": 3, "deploy_main": 3, "commit": 0.2, "swap": 0.2,
}
WEIGHTS = {k: max(1, round(v * 2)) for k, v in SECONDS.items()}
LABELS = {
    "collect": "Collect changes", "cv": "Build CV PDFs", "build": "Astro build",
    "urls": "Check: old addresses", "layout": "Check: tile layout", "pdfs": "Check: PDFs",
    "burmese": "Check: Burmese line breaks", "a11y": "Check: accessibility (phone and desktop)",
    "headers": "Check: security headers", "stamps": "Check: synced sources",
    "exhibition": "Check: exhibition labels",
    "weight": "Check: page weight", "images": "Check: image sizes", "deploy": "Upload to Cloudflare",
    "deploy_main": "Upload to the main site",
    "commit": "Save published state", "swap": "Swap release", "done": "Done", "rollback": "Roll back", "promote": "Promote beta to main",
    "lock": "Another publish", "only": "Selected changes",
}
LOG_LINES = 50
WRITE_EVERY = 1.0  # seconds; tests set 0 to see every write


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.000Z")


class Progress:
    def __init__(self, pb, row_id: str, steps: list[str], every: float | None = None):
        self.pb, self.row_id = pb, row_id
        self.every = WRITE_EVERY if every is None else every
        total = sum(WEIGHTS[s] for s in steps) or 1
        self.starts: dict[str, int] = {}
        acc = 0
        for s in steps:
            self.starts[s] = acc * 100 // total
            acc += WEIGHTS[s]
        self.step_key, self.percent, self.log = "", 0, []
        self._last = float("-inf")
        self._timer: threading.Timer | None = None
        self._lock = threading.Lock()
        self._closed = False

    # --- what the run reports

    def step(self, key: str, text: str | None = None) -> None:
        """Enter a step: its start percent, and a log line."""
        self.step_key = key
        self.percent = max(self.percent, self.starts.get(key, self.percent))
        self.note(text or LABELS.get(key, key))

    def note(self, text: str) -> None:
        self._add(text)
        self._save()

    def fields(self) -> dict:
        return {"step": self.step_key, "progress": self.percent, "log": self.log}

    def done(self, extra: dict, text: str = "Published") -> None:
        """Success: 100 %, step "done", plus `extra` (finished, ok, checks), written now."""
        self.step_key, self.percent = "done", 100
        self._add(text)
        self._final(extra)

    def failed(self, key: str, text: str, extra: dict) -> None:
        """Failure at step `key`: the bar stays at that step's start; written now."""
        self.step_key = key
        self.percent = min(self.starts.get(key, self.percent), 99)
        self._add(text)
        self._final(extra)

    # --- writes

    def _add(self, text: str) -> None:
        self.log = (self.log + [{"time": _now(), "text": text}])[-LOG_LINES:]

    def _write(self) -> None:
        self._last = time.monotonic()
        try:
            self.pb.update("publishes", self.row_id, self.fields())
        except Exception:  # noqa: BLE001 - progress is best effort; the final write decides
            pass

    def _save(self) -> None:
        with self._lock:
            if self._closed:
                return
            wait = self._last + self.every - time.monotonic()
            if wait <= 0:
                self._cancel()
                self._write()
            elif self._timer is None:
                self._timer = threading.Timer(wait, self._flush)
                self._timer.daemon = True
                self._timer.start()

    def _flush(self) -> None:
        with self._lock:
            self._timer = None
            if not self._closed:
                self._write()

    def _cancel(self) -> None:
        if self._timer is not None:
            self._timer.cancel()
            self._timer = None

    def _final(self, extra: dict) -> None:
        with self._lock:
            self._cancel()
            self._closed = True
            self._last = time.monotonic()
            self.pb.update("publishes", self.row_id, self.fields() | extra)
