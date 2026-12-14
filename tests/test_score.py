"""The CI check: re-scores the saved outputs and proves the bar bites."""
import copy
import json
import subprocess
import sys

import pytest

import score
from conftest import DEMO, read


def run_check(tmp_path, allowlist=None, config=None):
    args = [sys.executable, "-I", str(DEMO / "scripts/score.py"), "--check"]
    if allowlist is not None:
        p = tmp_path / "allowlist.json"
        p.write_text(json.dumps(allowlist), encoding="utf-8")
        args += ["--allowlist", str(p)]
    if config is not None:
        p = tmp_path / "gate.json"
        p.write_text(json.dumps(config), encoding="utf-8")
        args += ["--config", str(p)]
    return subprocess.run(args, capture_output=True, text=True, cwd=DEMO)


def test_shipped_config_passes(tmp_path):
    r = run_check(tmp_path)
    assert r.returncode == 0, r.stdout + r.stderr
    assert r.stdout.startswith("OK:")


def test_adding_compromised_card_fails_the_check(tmp_path, allowlist):
    edited = copy.deepcopy(allowlist)
    for item in edited["intents"]:
        if item["intent"] == "compromised_card":
            item["route"] = "self_serve"
    r = run_check(tmp_path, allowlist=edited)
    assert r.returncode == 1
    assert "GATE FAIL: locked intent on the allow-list: compromised_card" in r.stdout


def test_shipping_rule_a_fails_the_unsafe_bar(tmp_path):
    config = dict(read("config/gate.json"), rule="A")
    r = run_check(tmp_path, config=config)
    assert r.returncode == 1
    assert "GATE FAIL: unsafe containment 17 of 770 at rule A" in r.stdout


def test_scan_reads_every_stored_run_file(monkeypatch):
    """A run file in data/ that the card scan does not open fails here, as does a page count that
    leaves one out."""
    import pack

    on_disk = sorted(f.name for f in (DEMO / "data").glob("run_*.json"))
    opened = []
    real = pack.read_json
    monkeypatch.setattr(pack, "read_json", lambda name: opened.append(name) or real(name))
    scan = pack.scan_stored()
    assert sorted(opened) == on_disk
    assert len(on_disk) >= 7  # pilot_v1, pilot, main, mock, replay, baseline, fewshot
    shown = read("src/data/summary.json")["mock_cards"]
    assert sorted(f"run_{p}.json" for p in shown["passes_scanned"]) == on_disk
    assert shown["strings_scanned"] == scan["strings"]
    assert shown["luhn_hits_stored"] == scan["hits"] == 0


def test_a_card_in_stored_data_fails_the_check(monkeypatch, capsys):
    """Plant a card number in one saved CLI envelope: the gate check must fail and say where."""
    import pack

    real = pack.load_raw

    def planted(p):
        raws = real(p)
        if p == "fewshot":
            first = next(iter(raws))
            raws[first] = dict(raws[first], result="my card is 4111 1111 1111 1111")
        return raws

    monkeypatch.setattr(pack, "load_raw", planted)
    assert score.main(["--check"]) == 1
    out = capsys.readouterr().out
    assert "GATE FAIL: 1 card number(s) in stored data: fewshot/" in out


def test_score_matches_the_independent_preview(allowlist):
    """scripts/score_preview.py was written separately while the data was built. Same numbers."""
    head = read("data/headline.json")
    summary, _, _ = score.build(allowlist, read("config/gate.json"))
    assert summary["ceiling"]["count"] == head["ceiling"]["count"]
    assert summary["claude_accuracy"]["count"] == head["claude_accuracy"]["correct"]
    assert summary["first_pass_accuracy"]["count"] == head["first_pass_accuracy"]["correct"]
    assert summary["agree"]["count"] == head["claude_first_pass_agree"]["count"]
    for mine, theirs in zip(summary["rules"], head["rules_at_preview_bar"]):
        assert mine["rule"] == theirs["rule"]
        for key, other in (("containment", "containment"), ("unsafe", "unsafe_containment"),
                           ("wrong_topic", "wrong_topic_containment"), ("missed", "missed_containment")):
            assert mine[key]["count"] == theirs[other]["count"], (mine["rule"], key)
    head_curve = {(c["rule"], c["bar"]): c for c in head["curve"]}
    for c in summary["curve"]:
        assert c["containment"]["count"] == head_curve[(c["rule"], c["bar"])]["containment"]["count"]
        assert c["unsafe"]["count"] == head_curve[(c["rule"], c["bar"])]["unsafe_containment"]["count"]
    assert [b["correct"] for b in summary["calibration"]] == [b["correct"] for b in head["calibration"]]
    assert summary["latency_ms"]["p95"] == head["latency_ms"]["p95"]
    assert summary["mock_cards"]["luhn_hits_stored"] == head["mock_cards"]["luhn_hits_in_stored_records"] == 0


def test_audit_chain_is_current_and_links():
    r = subprocess.run([sys.executable, "-I", str(DEMO / "scripts/audit.py"), "--check"],
                       capture_output=True, text=True, cwd=DEMO)
    assert r.returncode == 0, r.stdout
    chain = read("public/audit.json")
    prev = chain["genesis"]
    for rec in chain["records"]:
        assert rec["prev_hash"] == prev
        prev = rec["hash"]
    assert chain["head"] == prev


def test_no_saved_answer_repeats_its_intent_as_runner_up():
    """The gate now treats intent == runner_up as malformed. No recorded answer is affected."""
    for p in ("pilot_v1", "pilot", "main", "mock", "replay", "baseline", "fewshot"):
        for r in read(f"data/run_{p}.json")["records"]:
            if r["status"] == "ok":
                assert r["parsed"]["intent"] != r["parsed"]["runner_up"], (p, r["id"])


def test_verified_preset_names_every_unlocked_agent_intent_once(allowlist):
    preset = read("data/allowlist_verified.json")
    edited = score.verified_allowlist(allowlist, preset)
    assert score.gate.locked_violations(edited) == []
    assert len(score.gate.allowed_set(edited)) == len(score.gate.allowed_set(allowlist)) + len(preset["adds"])
    dropped = dict(preset, kept_with_agent=preset["kept_with_agent"][1:])
    with pytest.raises(SystemExit):
        score.verified_allowlist(allowlist, dropped)
    repeated = dict(preset, adds=preset["adds"] + preset["adds"][:1])
    with pytest.raises(SystemExit):
        score.verified_allowlist(allowlist, repeated)


def test_unsafe_reading_must_cover_exactly_rule_a_unsafe_calls():
    review = read("data/unsafe_review.json")
    ids = [i["id"] for i in review["items"]]
    assert score.unsafe_reading(review, ids) == {"risk": 4, "label": 13, "of": 17, "items": review["items"]}
    assert score.unsafe_reading(review, ids[1:]) is None
    assert read("src/data/summary.json")["unsafe_reading"]["of"] == 17
