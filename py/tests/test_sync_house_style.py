"""ops/sync_house_style.py (2026-12-07): copies the files of /house-style/ from house_style by a fixed
manifest, then records house_style's stamp/1 lock (tools/stamp.py sync); the publish check "stamps" reads it."""
import importlib.util
from pathlib import Path


REPO = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("sync_house_style", REPO / "ops" / "sync_house_style.py")
hs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hs)


def fake_source(root: Path) -> Path:
    """A house_style tree with every manifest file (text: its own path) and two private files."""
    for rel in hs.MANIFEST:
        f = root / "assets" / rel
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(rel)
    for rel in ("private/card.json", "exports/front.pdf", "assets/cards/front-85x55.pdf"):
        f = root / rel
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text("secret")
    (root / "stamp.json").write_text('{"format": "stamp/1", "source": "house-style"}')
    return root


def test_manifest_holds_only_public_assets():
    assert hs.MANIFEST, "empty manifest"
    for rel in hs.MANIFEST:
        assert not rel.startswith(("/", "..")) and ".." not in rel.split("/"), rel
        assert rel.split("/")[0] not in ("private", "exports", "cards", "templates"), rel


def test_dest_drops_the_format_folder():
    assert hs.dest_name("lockup/svg/lockup-single-navy.svg") == "lockup/lockup-single-navy.svg"
    assert hs.dest_name("lockup/png/lockup-single-navy-on-white-2048.png") == "lockup/lockup-single-navy-on-white-2048.png"
    assert hs.dest_name("guide/colour-cards.svg") == "guide/colour-cards.svg"
    assert len({hs.dest_name(r) for r in hs.MANIFEST}) == len(hs.MANIFEST), "two files land on one name"






def test_sync_refuses_a_missing_source_file(tmp_path):
    src = fake_source(tmp_path / "hs")
    (src / "assets" / hs.MANIFEST[0]).unlink()
    try:
        hs.sync(src, tmp_path / "out")
    except SystemExit as e:
        assert hs.MANIFEST[0] in str(e)
    else:
        raise AssertionError("no SystemExit")
    assert not (tmp_path / "out").exists()





def test_sync_refuses_a_symlink_out_of_assets(tmp_path):
    src = fake_source(tmp_path / "hs")
    f = src / "assets" / hs.MANIFEST[0]
    f.unlink()
    f.symlink_to(src / "private" / "card.json")
    try:
        hs.sync(src, tmp_path / "out")
    except SystemExit as e:
        assert "outside" in str(e)
    else:
        raise AssertionError("no SystemExit")
    assert not (tmp_path / "out").exists()


def test_a_failed_sync_keeps_the_old_copies(tmp_path, monkeypatch):
    src, dest = fake_source(tmp_path / "hs"), tmp_path / "out"
    hs.sync(src, dest)
    calls = {"n": 0}
    real = hs.shutil.copy2

    def flaky(a, b):
        calls["n"] += 1
        if calls["n"] == 3:
            raise OSError("disk full")
        return real(a, b)

    monkeypatch.setattr(hs.shutil, "copy2", flaky)
    (src / "assets" / hs.MANIFEST[0]).write_text("redrawn")
    try:
        hs.sync(src, dest)
    except OSError:
        pass
    assert (dest / hs.dest_name(hs.MANIFEST[0])).read_text() == hs.MANIFEST[0]
    assert len([p for p in dest.rglob("*") if p.is_file()]) == len(hs.MANIFEST)
    assert sorted(p.name for p in tmp_path.iterdir()) == ["hs", "out"]  # no half folder left beside it



def test_sync_copies_the_manifest_only(tmp_path):
    src, dest = fake_source(tmp_path / "hs"), tmp_path / "out"
    assert hs.sync(src, dest) == len(hs.MANIFEST)
    copied = sorted(p.relative_to(dest).as_posix() for p in dest.rglob("*") if p.is_file())
    assert copied == sorted(hs.dest_name(r) for r in hs.MANIFEST)
    assert not any("secret" in p.read_text() for p in dest.rglob("*") if p.is_file())


def test_main_copies_then_records_the_stamp(tmp_path, monkeypatch):
    src, dest, locks = fake_source(tmp_path / "hs"), tmp_path / "out", tmp_path / "stamps"
    tool = tmp_path / "stamp.py"
    tool.write_text("")
    monkeypatch.setattr(hs, "STAMP_TOOL", tool)
    calls = []
    monkeypatch.setattr(hs.subprocess, "run", lambda cmd, **k: calls.append(cmd))
    assert hs.main([str(src)], dest=dest, locks=locks) == 0
    assert calls == [[hs.sys.executable, str(tool), "sync", str(src / "stamp.json"), str(locks)]]
    assert (dest / hs.dest_name(hs.MANIFEST[0])).is_file()


def test_main_without_house_style_or_its_stamp(tmp_path, monkeypatch):
    assert hs.main([str(tmp_path / "nowhere")], dest=tmp_path / "out") == 2
    src = fake_source(tmp_path / "hs")
    (src / "stamp.json").unlink()
    monkeypatch.setattr(hs.subprocess, "run", lambda *a, **k: (_ for _ in ()).throw(AssertionError("ran")))
    try:
        hs.main([str(src)], dest=tmp_path / "out")
    except SystemExit as e:
        assert "stamp.json" in str(e)
    else:
        raise AssertionError("no SystemExit")
