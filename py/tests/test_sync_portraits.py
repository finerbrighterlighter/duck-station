"""ops/sync_portraits.py (docs/plans/done/2026-12-05-portrait-tile.md P1, P6): only the allow list is
copied, manifest paths must stay inside the kit, and a failed copy leaves the old folder."""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

OPS = Path(__file__).resolve().parents[2] / "ops" / "sync_portraits.py"


@pytest.fixture()
def sync(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location("sync_portraits", OPS)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    root = tmp_path / "repo"
    (root / "web" / "src" / "lib").mkdir(parents=True)
    (root / "admin").mkdir()
    monkeypatch.setattr(mod, "ROOT", root)
    return mod, root


def make_kit(kit: Path, names: dict[str, tuple[int, int]], bad: dict[str, str] | None = None) -> None:
    portraits: dict = {}
    for name, (w, h) in names.items():
        for style in ("engraving", "engraving_bold", "halftone"):
            for master in ("transparent", "transparent_dark", "station"):
                rel = f"{name}/{style}/{name}_{style}_{master}.svg"
                (kit / rel).parent.mkdir(parents=True, exist_ok=True)
                (kit / rel).write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}"><path d="M0 0h1"/></svg>')
                portraits.setdefault(name, {}).setdefault(style, {})[master] = {"file": rel, "gzip_kb": 1}
    for name, rel in (bad or {}).items():
        portraits[name]["engraving"]["transparent"]["file"] = rel
    (kit / "manifest.json").write_text(json.dumps({"palettes": {}, "portraits": portraits}))


def test_allow_list_only(sync, tmp_path, monkeypatch):
    mod, root = sync
    kit = tmp_path / "kit"
    make_kit(kit, {"closeup": (1000, 1333), "hood": (1000, 750), "scrubs": (1000, 1333), "egg": (1000, 1333)})
    monkeypatch.setattr("sys.argv", ["sync_portraits.py", str(kit)])
    assert mod.main() == 0
    for dest in (root / "web" / "public" / "portraits", root / "admin" / "public" / "portraits"):
        files = sorted(str(p.relative_to(dest)) for p in dest.rglob("*.svg"))
        # the kit's other photos (scrubs, egg), styles (halftone) and palettes (station) never land
        assert files == sorted(f"{s}/{n}.svg" for s in ("engraving", "engraving-dark", "engraving_bold", "engraving_bold-dark") for n in ("closeup", "hood"))
    listed = json.loads((root / "web" / "src" / "lib" / "portraits.json").read_text())
    assert listed == [{"name": "closeup", "aspect": 0.7502}, {"name": "hood", "aspect": 1.3333}]


def test_path_outside_the_kit_is_skipped(sync, tmp_path):
    mod, root = sync
    kit = tmp_path / "kit"
    secret = tmp_path / "private.svg"
    secret.write_text('<svg viewBox="0 0 10 10"/>')
    make_kit(kit, {"closeup": (1000, 1333), "hood": (1000, 750)}, bad={"closeup": "../private.svg"})
    files, listed = mod.plan(kit)
    assert [r["name"] for r in listed] == ["hood"]
    assert all(p.resolve().is_relative_to(kit.resolve()) for p in files.values())
    # a missing file or a non-SVG is skipped too
    make_kit(kit, {"closeup": (1000, 1333)}, bad={"closeup": "closeup/engraving/none.svg"})
    assert mod.plan(kit)[1] == []


def test_failed_copy_keeps_the_old_folder(sync, tmp_path, monkeypatch):
    mod, root = sync
    kit = tmp_path / "kit"
    make_kit(kit, {"closeup": (1000, 1333)})
    old = root / "web" / "public" / "portraits" / "engraving" / "old.svg"
    old.parent.mkdir(parents=True)
    old.write_text("old")

    def boom(*_a, **_k):
        raise OSError("disk full")

    monkeypatch.setattr(mod.shutil, "copyfile", boom)
    monkeypatch.setattr("sys.argv", ["sync_portraits.py", str(kit)])
    with pytest.raises(OSError):
        mod.main()
    assert old.read_text() == "old"


def test_manifest_viewbox_wins(sync, tmp_path):
    """A manifest that carries `_viewbox` gives the aspect; the SVG is not read for it."""
    mod, _root = sync
    kit = tmp_path / "kit"
    make_kit(kit, {"closeup": (1000, 1333)})
    m = json.loads((kit / "manifest.json").read_text())
    m["portraits"]["closeup"]["_viewbox"] = [800, 1000]
    m["portraits"]["closeup"]["_source"] = {"photo": "x.jpg"}
    (kit / "manifest.json").write_text(json.dumps(m))
    assert mod.plan(kit)[1] == [{"name": "closeup", "aspect": 0.8}]


def test_a_name_copies_only_files_in_its_own_folder(sync, tmp_path):
    """The manifest cannot publish another photo's file (for example a left-out one) under a public name."""
    mod, _root = sync
    kit = tmp_path / "kit"
    make_kit(kit, {"closeup": (1000, 1333), "scrubs": (1000, 1333)}, bad={"closeup": "scrubs/engraving/scrubs_engraving_transparent.svg"})
    assert mod.plan(kit)[1] == []
