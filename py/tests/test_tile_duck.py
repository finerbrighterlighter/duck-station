"""Tile duck option (2026-12-04): `duck` and `duck_variant` in the CLI (check_options; web
lib/tile-options.ts duckOptions and the "duck" kind against web/src/lib/kit-ducks.json)."""

from __future__ import annotations

import pytest

from htb.cli import tiles as T
from htb.cli.common import CLIError
from htb.cli.tiles import check_options, schema_of


@pytest.fixture
def real_registry(monkeypatch):
    monkeypatch.delenv("HTB_TILE_REGISTRY", raising=False)


def test_schema(real_registry):
    keys = {o["key"]: o for o in schema_of("Listening")}
    assert keys["duck"] == {"key": "duck", "kind": "bool", "label": "Duck", "default": False}
    assert keys["duck_variant"]["when"] == {"duck": "true"} and keys["duck_variant"]["default"] == "auto"
    assert [o["key"] for o in schema_of("Duck")] == ["duck_variant"]
    assert not {"duck", "duck_variant"} & {o["key"] for o in schema_of("Name")}


def test_values(real_registry):
    assert check_options("Posts", {"duck": "on", "duck_variant": "viking"}) == {"duck": True, "duck_variant": "viking"}
    assert check_options("Duck", {"duck_variant": "auto"}) == {"duck_variant": "auto"}
    with pytest.raises(CLIError, match="not a kit duck"):
        check_options("Posts", {"duck_variant": "dragon"})
    assert {"headphones", "book", "duck"} <= T.kit_ducks()
