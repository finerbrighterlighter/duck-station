"""ops/sync_private_assets.py: the assets that git does not carry are copied in when a source
exists, and a missing source is a note, never an error (a public clone builds without them)."""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

OPS = Path(__file__).resolve().parents[2] / "ops"


@pytest.fixture()
def mod(monkeypatch, tmp_path):
    spec = importlib.util.spec_from_file_location("sync_private_assets", OPS / "sync_private_assets.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    monkeypatch.setenv("HTB_PORTRAIT_KIT", str(tmp_path / "no-kit"))
    monkeypatch.delenv("HTB_PRIVATE_ASSETS", raising=False)
    monkeypatch.delenv("HTB_ROOT", raising=False)
    return m


def tree(root: Path, admin: bool = True) -> Path:
    (root / "web" / "public").mkdir(parents=True)
    (root / "ops").mkdir()
    (root / "ops" / "sync_portraits.py").write_text((OPS / "sync_portraits.py").read_text())
    if admin:
        (root / "admin" / "public").mkdir(parents=True)
    return root


def test_missing_sources_are_notes(mod, tmp_path):
    dest = tree(tmp_path / "dest")
    notes = mod.install(dest, tmp_path / "empty-repo")
    assert len(notes) == 3 and all("not found" in n for n in notes)
    assert not (dest / "web" / "public" / "fonts").exists()
    assert not (dest / "web" / "src" / "lib" / "portraits.json").exists()


def test_assets_dir_copies(mod, tmp_path, monkeypatch):
    assets = tmp_path / "assets"
    (assets / "fonts").mkdir(parents=True)
    (assets / "sounds").mkdir()
    (assets / "fonts" / "ThitSarShweSi.woff2").write_bytes(b"font")
    (assets / "sounds" / "duck_quack.mp3").write_bytes(b"mp3")
    monkeypatch.setenv("HTB_PRIVATE_ASSETS", str(assets))
    dest = tree(tmp_path / "dest", admin=False)  # a build export: web/ only
    mod.install(dest, tmp_path / "repo")
    assert (dest / "web/public/fonts/ThitSarShweSi.woff2").read_bytes() == b"font"
    assert (dest / "web/public/sounds/duck_quack.mp3").read_bytes() == b"mp3"
    assert not (dest / "admin").exists()


def test_portraits_from_kit_and_from_earlier_sync(mod, tmp_path, monkeypatch):
    kit = tmp_path / "kit"
    portraits: dict = {}
    for style in ("engraving", "engraving_bold"):
        for master in ("transparent", "transparent_dark"):
            rel = f"closeup/{style}/{master}.svg"
            (kit / rel).parent.mkdir(parents=True, exist_ok=True)
            (kit / rel).write_text('<svg viewBox="0 0 80 100"></svg>')
            portraits.setdefault("closeup", {}).setdefault(style, {})[master] = {"file": rel}
    (kit / "manifest.json").write_text(json.dumps({"portraits": portraits}))
    monkeypatch.setenv("HTB_PORTRAIT_KIT", str(kit))
    repo = tree(tmp_path / "repo")
    mod.install(repo, repo)
    assert json.loads((repo / "web/src/lib/portraits.json").read_text()) == [{"name": "closeup", "aspect": 0.8}]
    # no kit now: an export takes the repo's earlier sync
    monkeypatch.setenv("HTB_PORTRAIT_KIT", str(tmp_path / "gone"))
    dest = tree(tmp_path / "dest")
    notes = mod.install(dest, repo)
    assert "earlier sync" in notes[0]
    assert (dest / "web/public/portraits/engraving-dark/closeup.svg").is_file()
