"""Deploy one release folder to a Cloudflare Worker (static assets only).

    deploy(release)                 # wrangler deploy --config ops/wrangler.jsonc --assets <release>
    deploy(release, target="main")  # the same with ops/wrangler-main.jsonc

Two targets (crossover plan C1, R7, R8): "beta" is the Worker `htunteza-beta`
(beta.htunteza.com, behind Access), "main" the Worker `htunteza-main` (htunteza.com).
Main is off until switch day: every call for "main" raises MainOff unless HTB_MAIN_ENABLED
is 1 (true, yes, on) in the environment or in ~/.config/duck_station/web.env, so nothing
reaches the main Worker by mistake. run.publish then deploys beta only.

Publish calls it after the checks and before the records are committed; rollback calls it
before releases/current moves.

Early upload (owner-efficiency plan A5, 2026-12-05): a publish uploads the release while
the checks run and switches the Worker to it only after they pass:

    up = Upload(release)          # wrangler versions upload --assets <release> (in the background)
    vid = up.wait()               # the new Worker version id (not live yet)
    activate(vid, release)        # wrangler versions deploy <vid>@100% --yes: now it is live
    up.cancel()                   # checks failed: stop the upload; the version never goes live

wrangler 4.170 sends the same assets, _headers and _redirects for `versions upload` as for
`deploy` (both call syncAssets with the same assets options). Any failure in the two steps
falls back to deploy(), so the site never depends on the early path alone. A hung
upload counts as a failure after UPLOAD_TIMEOUT seconds of waiting (not the TIMEOUT of deploy()).
`versions upload` does not apply `workers_dev` / `preview_urls` (only `deploy` does): an
uploaded version of a release that failed its checks stays in the Worker's version list
but never gets traffic or a URL while ops/wrangler.jsonc keeps `preview_urls: false`.
Keep it false. Do not roll back to a version by hand in the dashboard: use `site rollback`. A failed deploy leaves the Worker on the release it served
before, so the site, the records and `current` stay together.

Auth: ~/.config/duck_station/cloudflare.env (mode 600, not in git; $HTB_CF_ENV overrides
the path) holds CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (Workers Scripts Write on
the account only; ops/cf_deploy_token.py makes it). The token goes to wrangler in its
environment, never on the command line, so `ps` never shows it.

Each release gets a `.assetsignore` with `now.json` (the symlink to fib's mirror; the site
reads now.htunteza.com). Wrangler itself never uploads `_headers`, `_redirects` and
`.assetsignore`; it sends the first two as the Worker's rules.

Network errors (DNS, reset, timeout, 5xx from the API) are retried with backoff
(BACKOFF seconds between tries); any other error fails at once. wrangler's output goes to
releases/logs/<release>.deploy.log.
"""

from __future__ import annotations

import os
import re
import signal
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Callable

from .checks import NICE, NODE, REPO

CF_ENV = Path.home() / ".config" / "duck_station" / "cloudflare.env"
WRANGLER = REPO / "web" / "node_modules" / "wrangler" / "bin" / "wrangler.js"
CONFIG = REPO / "ops" / "wrangler.jsonc"
WORKER = "htunteza-beta"
TARGETS = {
    "beta": {"config": CONFIG, "worker": WORKER, "log": ".deploy.log"},
    "main": {"config": REPO / "ops" / "wrangler-main.jsonc", "worker": "htunteza-main", "log": ".deploy-main.log"},
}
MAIN_FLAG = "HTB_MAIN_ENABLED"
ASSETS_IGNORE = "now.json\n.commit\n"
BACKOFF = (10, 30)  # seconds before the 2nd and 3rd try
TIMEOUT = 900
# the early upload's wait (v1 fixes, 2026-12-05): an upload takes about 5 s and has had the checks'
# time already, so a hung one falls back to deploy() after 2 minutes, not after TIMEOUT
UPLOAD_TIMEOUT = 120
NETWORK = re.compile(
    r"fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|network|"
    r"timed? ?out|\b50[0234]\b|Bad Gateway|Service Unavailable|Gateway Time-?out|Internal Server Error",
    re.IGNORECASE)
NEEDED = ("CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN")


class DeployError(RuntimeError):
    pass


class MainOff(DeployError):
    """A deploy to the main Worker while HTB_MAIN_ENABLED is not set."""


def main_enabled() -> bool:
    """HTB_MAIN_ENABLED from the environment, else from web.env (switch day: HTB_MAIN_ENABLED=1)."""
    from .run import web_env

    value = os.environ.get(MAIN_FLAG) or None  # empty = unset, as PocketBase's $os.getenv sees it
    if value is None:
        value = web_env().get(MAIN_FLAG, "")
    return value.strip().lower() in ("1", "true", "yes", "on")


def _target(target: str) -> dict:
    """The settings of one target; MainOff for "main" while the flag is off."""
    if target not in TARGETS:
        raise ValueError(f"unknown deploy target {target!r} (beta or main)")
    if target == "main" and not main_enabled():
        raise MainOff(f"main is off: {MAIN_FLAG} is not set (web.env), so nothing goes to htunteza-main")
    return TARGETS[target]


def deploy_log(release: Path, target: str = "beta") -> Path:
    return release.parent / "logs" / f"{release.name}{TARGETS[target]['log']}"


def cf_env(path: Path | None = None) -> dict[str, str]:
    """The CLOUDFLARE_* lines of cloudflare.env. Raises DeployError when the file or a key is missing."""
    from .run import web_env  # the same KEY=VALUE reader

    path = Path(path or os.environ.get("HTB_CF_ENV") or CF_ENV)
    if not path.is_file():
        raise DeployError(f"no deploy token: {path} is missing (ops/cf_deploy_token.py)")
    env = {k: v for k, v in web_env(path).items() if k.startswith("CLOUDFLARE_")}
    missing = [k for k in NEEDED if not env.get(k)]
    if missing:
        raise DeployError(f"{path} lacks {', '.join(missing)}")
    return env


def argv(release: Path, target: str = "beta") -> list[str]:
    """The wrangler command line. It never holds the token."""
    return [*NICE, NODE, str(WRANGLER), "deploy", "--config", str(TARGETS[target]["config"]), "--assets", str(release),
            "--message", f"release {release.name}"]


def prepare(release: Path) -> None:
    """Write the release's .assetsignore (keeps the now.json symlink out of the upload)."""
    ignore = release / ".assetsignore"
    if not ignore.is_file() or ignore.read_text(encoding="utf-8") != ASSETS_IGNORE:
        ignore.write_text(ASSETS_IGNORE, encoding="utf-8")


def deploy(release: Path, *, note: Callable[[str], None] | None = None, env_file: Path | None = None,
           run: Callable[..., subprocess.CompletedProcess] = subprocess.run,
           sleep: Callable[[float], None] = time.sleep, target: str = "beta") -> str:
    """Upload `release` to the target's Worker and make it the live version. Returns a short summary
    (the Worker version id when wrangler prints one). Raises DeployError on failure (MainOff for
    "main" while the flag is off; then wrangler never runs)."""
    release = Path(release)
    _target(target)
    if not release.is_dir():
        raise DeployError(f"release {release} is not on disk")
    env = _env(env_file)
    prepare(release)
    log = deploy_log(release, target)
    log.parent.mkdir(exist_ok=True)
    tries = len(BACKOFF) + 1
    output = ""
    for attempt in range(1, tries + 1):
        started = time.monotonic()
        try:
            p = run(argv(release, target), cwd=REPO / "ops", env=env, capture_output=True, text=True, timeout=TIMEOUT)
            code, output = p.returncode, (p.stdout or "") + (p.stderr or "")
        except subprocess.TimeoutExpired as exc:
            code, output = -1, f"timed out after {exc.timeout} s"
        with log.open("a", encoding="utf-8") as fh:
            fh.write(f"--- try {attempt} (exit {code}, {time.monotonic() - started:.0f} s)\n{output}\n")
        if code == 0:
            m = re.search(r"Current Version ID:\s*(\S+)", output)
            return f"version {m.group(1)}" if m else "deployed"
        last = _last_line(output, code)
        if attempt < tries and NETWORK.search(output):
            wait = BACKOFF[attempt - 1]
            if note:
                note(f"Upload failed (try {attempt} of {tries}): {last[:200]}; again in {wait} s")
            sleep(wait)
            continue
        raise DeployError(f"wrangler deploy failed (log {log}): {last[:300]}")
    raise DeployError(f"wrangler deploy failed (log {log})")  # not reached


def _env(env_file: Path | None) -> dict[str, str]:
    secrets = cf_env(env_file)
    return {k: v for k, v in os.environ.items() if not k.startswith("CLOUDFLARE_")} | secrets | {
        "WRANGLER_SEND_METRICS": "false", "CI": "1", "NO_COLOR": "1", "FORCE_COLOR": "0",
    }


def _last_line(output: str, code: int) -> str:
    return next((ln.strip() for ln in reversed(output.splitlines())
                 if ln.strip() and not ln.strip().startswith(("🪵", "Logs were written"))), f"exit {code}")


def upload_argv(release: Path, target: str = "beta") -> list[str]:
    return [*NICE, NODE, str(WRANGLER), "versions", "upload", "--config", str(TARGETS[target]["config"]),
            "--assets", str(release), "--message", f"release {release.name}"]


def activate_argv(version_id: str, release: Path, target: str = "beta") -> list[str]:
    return [*NICE, NODE, str(WRANGLER), "versions", "deploy", f"{version_id}@100%", "--yes",
            "--config", str(TARGETS[target]["config"]), "--message", f"release {release.name}"]


VERSION_ID = re.compile(r"Worker Version ID:\s*([0-9a-f-]{8,})")


class Upload:
    """`wrangler versions upload` of one release, started now and running in the background."""

    def __init__(self, release: Path, *, env_file: Path | None = None,
                 popen: Callable[..., subprocess.Popen] = subprocess.Popen, target: str = "beta"):
        self.release = Path(release)
        _target(target)
        if not self.release.is_dir():
            raise DeployError(f"release {self.release} is not on disk")
        env = _env(env_file)
        prepare(self.release)
        self.log = deploy_log(self.release, target)
        self.log.parent.mkdir(exist_ok=True)
        self.out = tempfile.TemporaryFile("w+", encoding="utf-8")
        self.started = time.monotonic()
        try:
            kw: dict[str, Any] = {}
            if popen is subprocess.Popen:
                kw["start_new_session"] = True
            self.p = popen(upload_argv(self.release, target), cwd=REPO / "ops", env=env, stdout=self.out,
                           stderr=subprocess.STDOUT, text=True, **kw)
        except BaseException:
            self.out.close()
            raise

    def _output(self) -> str:
        self.out.seek(0)
        return self.out.read()

    def wait(self, timeout: float = UPLOAD_TIMEOUT) -> str:
        """The uploaded version id. Raises DeployError when the upload failed or did not end
        within `timeout` seconds (then it is stopped; the caller falls back to deploy())."""
        try:
            code = self.p.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            self.cancel()
            raise DeployError(f"wrangler versions upload timed out after {timeout:.0f} s") from None
        output = self._output()
        with self.log.open("a", encoding="utf-8") as fh:
            fh.write(f"--- versions upload (exit {code}, {time.monotonic() - self.started:.0f} s)\n{output}\n")
        m = VERSION_ID.search(output)
        if code != 0 or not m:
            raise DeployError(f"wrangler versions upload failed (log {self.log}): {_last_line(output, code)[:300]}")
        return m.group(1)

    def cancel(self) -> None:
        """Stop the upload (the checks failed) and close it; safe to call twice. Its version,
        if any, never goes live: `versions deploy` never ran for it."""
        if self.out.closed:
            return
        stopped = self.p.poll() is None
        if stopped:
            pid = getattr(self.p, "pid", None)
            if isinstance(pid, int) and pid > 0:
                try:
                    os.killpg(pid, signal.SIGTERM)
                except OSError:
                    self.p.terminate()
            else:
                self.p.terminate()
            try:
                self.p.wait(timeout=10)
            except subprocess.TimeoutExpired:
                if isinstance(pid, int) and pid > 0:
                    try:
                        os.killpg(pid, signal.SIGKILL)
                    except OSError:
                        self.p.kill()
                else:
                    self.p.kill()
                self.p.wait()
            with self.log.open("a", encoding="utf-8") as fh:
                fh.write(f"--- versions upload stopped (the checks failed)\n{self._output()}\n")
        self.out.close()


def activate(version_id: str, release: Path, *, env_file: Path | None = None,
             run: Callable[..., subprocess.CompletedProcess] = subprocess.run, target: str = "beta") -> str:
    """Send 100 % of the traffic to an uploaded version. One try, no retry: on failure it raises
    DeployError and the caller runs deploy(), which retries network errors."""
    release = Path(release)
    _target(target)
    log = deploy_log(release, target)
    started = time.monotonic()
    try:
        p = run(activate_argv(version_id, release, target), cwd=REPO / "ops", env=_env(env_file),
                capture_output=True, text=True, timeout=300)
        code, output = p.returncode, (p.stdout or "") + (p.stderr or "")
    except subprocess.TimeoutExpired as exc:
        code, output = -1, f"timed out after {exc.timeout} s"
    log.parent.mkdir(exist_ok=True)
    with log.open("a", encoding="utf-8") as fh:
        fh.write(f"--- versions deploy {version_id} (exit {code}, {time.monotonic() - started:.0f} s)\n{output}\n")
    if code != 0:
        raise DeployError(f"wrangler versions deploy failed (log {log}): {_last_line(output, code)[:300]}")
    return f"version {version_id}"


class Staged:
    """The early-upload pair that cmd_publish hands to run.publish (start, activate), for one target."""

    def __init__(self, target: str = "beta"):
        self.target = target

    def start(self, release: Path) -> Upload:
        return Upload(release, target=self.target)

    def activate(self, version_id: str, release: Path, note: Callable[[str], None] | None = None) -> str:
        return activate(version_id, release, target=self.target)


def deployer(target: str) -> Callable[..., str]:
    """deploy() for one target, with the signature run.publish and rollback call: (release, note=...)."""
    if target == "beta":
        return deploy

    def go(release: Path, *, note: Callable[[str], None] | None = None) -> str:
        return deploy(release, note=note, target=target)

    go.target = target  # type: ignore[attr-defined]
    return go
