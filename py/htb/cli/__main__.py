"""Entry point of the `site` CLI.

Every command writes editable fields and sets pending=true. Only `site publish`
(also run by the Publish page, Task 11) copies pending records into their snapshots.

    site status
    site work add --doi 10.xxxx/yyy [--pmid 12345678] [--pdf paper.pdf]
    site tile add clock --size small
    site versions backfill
    site i18n missing mm
    site rollback 20261203-073120 [--target main]
    site promote
    site schedule run [--dry-run]
    site profile migrate [--dry-run | --write]
    site why <id> [--json] [--all]      (read-only: why an item is not on the site)
    site weight [--json]                (read-only: page weight of the live release)
"""

from __future__ import annotations

import argparse
import sys
from typing import TextIO

from htb import preview
from htb.pbclient import PB, PBError
from htb.publish import promote, rollback, schedule, versions
from htb.publish import run as publish

from . import cv, files, i18n, posts, profile, status, tiles, urls, weight, why, works
from .common import CLIError


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="site", description="Edit htunteza.com beta content as pending drafts.")
    sub = p.add_subparsers(dest="command", required=True)
    for mod in (status, works, posts, tiles, cv, files, urls, i18n, profile, publish, rollback, promote, versions, schedule, preview, why, weight):
        mod.register(sub)
    return p


def main(argv: list[str] | None = None, pb: PB | None = None,
         out: TextIO | None = None, err: TextIO | None = None) -> int:
    out = out or sys.stdout
    err = err or sys.stderr
    parser = build_parser()
    try:
        args = parser.parse_args(argv)
    except SystemExit as exc:  # argparse error or --help
        return int(exc.code or 0)
    own = pb is None
    try:
        if own and getattr(args, "from_commit", False):
            # publish and preview build from an export of HEAD, never the working tree (htb.buildsrc)
            from htb import buildsrc

            try:
                buildsrc.enter(sys.argv[1:] if argv is None else list(argv))
            except buildsrc.ExportError as exc:
                raise CLIError(f"cannot export the committed code: {exc}") from None
        if own and not getattr(args, "no_pb", False):
            pb = PB.from_env()
        args.func(pb, args, out)
        return 0
    except CLIError as exc:
        err.write(f"site: {exc}\n")
        return 1
    except PBError as exc:
        err.write(f"site: PocketBase refused: {exc}\n")
        return 1
    except FileNotFoundError as exc:
        err.write(f"site: {exc}\n")
        return 1
    finally:
        if own and pb is not None:
            pb.close()


if __name__ == "__main__":
    sys.exit(main())
