"""The publish check "exhibition" (owner, 2026-12-09; decisions.md "Exhibition data and switches"):
warnings only, never a failure. Missing labels, labels over 18 characters, duplicate labels and
crowded periods (EXHIBITION_LIMITS: phone capacity at 390 px in duck_exhibition tools/verify.mjs)."""

from htb.publish import checks


def work(i: int, date: str, label: str = "", short: str = "", title: str = "") -> dict:
    return {"id": f"w{i}", "url": f"/works/journal/w{i}/", "date": f"{date} 00:00:00.000Z",
            "exhibition_label": label, "short_title": short, "title": title or f"Title {i}"}


def test_clean_works_give_no_warning(tmp_path):
    ctx = checks.Context(inventory=tmp_path / "inv.txt",
                         works=[work(1, "2015-01-01", "Dental school"), work(2, "2020-06-01", "Thesis")])
    assert checks.check_exhibition(tmp_path, ctx) == []
    assert ctx.warnings == []


def test_one_line_per_work_without_a_label(tmp_path):
    ctx = checks.Context(inventory=tmp_path / "inv.txt",
                         works=[work(1, "2020-01-01", short="Short one"), work(2, "2021-01-01", "Has label"),
                                work(3, "2022-01-01", "  ", title="Plain title")])
    assert checks.check_exhibition(tmp_path, ctx) == []
    assert ctx.warnings == [
        "exhibition: /works/journal/w1/: no exhibition label; the poster shows “Short one”",
        "exhibition: /works/journal/w3/: no exhibition label; the poster shows “Plain title”",
    ]


def test_long_and_duplicate_labels():
    lines = checks.exhibition_warnings([
        work(1, "2020-01-01", "A label of nineteen"),  # 19 characters
        work(2, "2020-02-01", "Same"), work(3, "2021-02-01", "same"),
        work(4, "2021-03-01", "Eighteen chars ok!"),  # 18 characters
    ])
    assert lines == [
        "/works/journal/w1/: label “A label of nineteen” has 19 characters; the poster holds 18",
        "label “Same” is on 2 works: /works/journal/w2/, /works/journal/w3/",
    ]


def test_a_fallback_label_over_18_counts_too():
    lines = checks.exhibition_warnings([work(1, "2020-01-01", short="A short title that is long")])
    assert lines[1] == "/works/journal/w1/: label “A short title that is long” has 26 characters; the poster holds 18"


def test_crowded_periods_and_their_borders():
    assert checks.EXHIBITION_LIMITS == {"yangon": 6, "bangkok": 20, "trondheim": 8}
    yangon = [work(i, "2018-12-31", f"Y{i}") for i in range(7)]  # 7 > 6, the last day before Bangkok
    bangkok = [work(100 + i, "2019-01-01" if i == 0 else "2026-12-31", f"B{i}") for i in range(20)]  # 20 = the limit
    trondheim = [work(200 + i, "2027-01-01", f"T{i}") for i in range(9)]  # 9 > 8
    lines = checks.exhibition_warnings(yangon + bangkok + trondheim)
    assert lines == ["yangon: 7 works; the poster holds 6 on a phone", "trondheim: 9 works; the poster holds 8 on a phone"]
    lines = checks.exhibition_warnings(bangkok + [work(999, "2023-05-05", "One more")])
    assert lines == ["bangkok: 21 works; the poster holds 20 on a phone"]


def test_works_without_a_date_are_not_on_the_poster():
    w = work(1, "2020-01-01")
    w["date"] = ""
    assert checks.exhibition_warnings([w]) == []


def test_the_check_is_registered_and_runs_after_stamps():
    assert "exhibition" in checks.ALL
    order = checks.run_order(checks.ALL)
    assert order.index("exhibition") == order.index("stamps") + 1
