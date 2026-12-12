"""Publish check "images" (owner, 2026-12-12): a warning for each image over 300 KB that this publish adds or
changes; the images the live release already serves give one summary line, never a failure."""

from __future__ import annotations

from htb.publish import checks


def _file(root, rel: str, size: int) -> None:
    f = root / rel
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_bytes(b"\0" * size)


def _releases(tmp_path):
    """releases/<live> served by releases/current, and a new release beside it."""
    rel = tmp_path / "releases"
    live, new = rel / "20261211-000000", rel / "20261212-000000"
    for r in (live, new):
        _file(r, "posts/blood/old.JPG", 14_554_172)  # an old camera original, unchanged
        _file(r, "posts/blood/old2.jpg", 400 * 1024)
    _file(live, "posts/x/changed.webp", 350 * 1024)
    _file(new, "posts/x/changed.webp", 360 * 1024)  # same path, new bytes
    _file(new, "posts/leaving-ceb/trip.webp", 801_194)  # new in this publish
    _file(new, "posts/leaving-ceb/small.webp", 165_058)
    _file(new, "edge.png", 300 * 1024)  # exactly the limit: no warning
    _file(new, "docs/big.pdf", 2_000_000)  # not an image
    (rel / "current").symlink_to(live.name)
    return new


def test_names_new_images_and_sums_up_old_ones(tmp_path):
    new = _releases(tmp_path)
    ctx = checks.Context(inventory=tmp_path / "inv.txt")
    assert checks.check_images(new, ctx) == []
    assert ctx.warnings == [
        "images: /posts/leaving-ceb/trip.webp 782.4 KB, over 300 KB: make a smaller copy",
        "images: /posts/x/changed.webp 360.0 KB, over 300 KB: make a smaller copy",
        "images: 2 older image(s) over 300 KB already on the site (largest: /posts/blood/old.JPG 13.9 MB);"
        " list: releases/logs/20261212-000000-images.txt",
    ]
    listing = new.parent / "logs" / "20261212-000000-images.txt"
    assert listing.read_text().splitlines() == ["/posts/blood/old.JPG 13.9 MB", "/posts/blood/old2.jpg 400.0 KB"]


def test_no_live_release_gives_one_line(tmp_path):
    rel = tmp_path / "releases" / "20261212-000000"
    for i in range(5):
        _file(rel, f"p/{i}.jpg", 310 * 1024)
    lines, old = checks.image_warnings(rel, None)
    assert lines == ["5 older image(s) over 300 KB already on the site (largest: /p/0.jpg 310.0 KB)"] and len(old) == 5


def test_nothing_over_the_limit_writes_nothing(tmp_path):
    rel = tmp_path / "releases" / "20261212-000000"
    _file(rel, "a.webp", 1000)
    ctx = checks.Context(inventory=tmp_path / "inv.txt")
    assert checks.check_images(rel, ctx) == [] and ctx.warnings == []
    assert not (rel.parent / "logs").exists()


def test_registered_after_weight_and_never_fails_the_run(tmp_path):
    rel = tmp_path / "releases" / "20261212-000000"
    _file(rel, "a.jpg", 1_000_000)
    order = checks.run_order(checks.ALL)
    assert order.index("images") == order.index("weight") + 1
    ctx = checks.Context(inventory=tmp_path / "inv.txt")
    assert checks.run_all(rel, ctx, ["images"]) == {"images": []}
    assert len(ctx.warnings) == 1 and ctx.warnings[0].startswith("images: 1 older image(s)")
