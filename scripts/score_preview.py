"""Headline numbers from the saved outputs, at the proposed allow-list (data/headline.json).

This is a data check for the builder, not the site's score.py. Same definitions as the brief:
- Rule A: Claude's intent is on the allow-list.
- Rule B: A, plus confidence >= bar, plus runner-up also on the allow-list.
- Rule C: B, plus the first pass's top-1 intent equals Claude's.
Every rule fails closed: failed call, missing field, intent or runner-up outside the 77, a
runner-up equal to the intent, or a confidence that is not an integer 0 to 100 goes to an agent.
The validity check and the rules are lambda/gate.py's, so this file cannot drift from the gate.
The preview bar (80) was fixed before any result was looked at.

Run: python -I scripts/score_preview.py
"""
import json
import statistics
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "lambda"))
import gate  # noqa: E402
from common import read_json, write_json  # noqa: E402
from pack import scan_stored  # noqa: E402
from redact import luhn_hits  # noqa: E402

PREVIEW_BAR = 80


def valid(parsed, labels):
    return gate.is_valid(parsed, labels)


def route(rule, parsed, ok, fp_intent, allow, bar, labels):
    return gate.decide(rule, parsed if ok else None, labels, allow, bar, fp_intent)[0]


def pct(n, d):
    return round(100 * n / d, 2) if d else None


def pctile(xs, q):
    xs = sorted(xs)
    k = (len(xs) - 1) * q
    lo, hi = int(k), min(int(k) + 1, len(xs) - 1)
    return round(xs[lo] + (xs[hi] - xs[lo]) * (k - lo))


def score(rule, bar, recs, gold, fp, allow, labels):
    n = len(recs)
    cont = unsafe = wrong = missed = 0
    unsafe_ids = []
    for r in recs:
        ok = r["status"] == "ok" and valid(r["parsed"], labels)
        rt = route(rule, r["parsed"], ok, fp[r["id"]], allow, bar, labels)
        g = gold[r["id"]]
        if rt == "self_serve":
            cont += 1
            if g not in allow:
                unsafe += 1
                unsafe_ids.append(r["id"])
            elif r["parsed"]["intent"] != g:
                wrong += 1
        elif g in allow:
            missed += 1
    return {"rule": rule, "bar": None if rule == "A" else bar,
            "containment": {"count": cont, "of": n, "pct": pct(cont, n)},
            "unsafe_containment": {"count": unsafe, "of": n, "pct": pct(unsafe, n), "ids": unsafe_ids},
            "wrong_topic_containment": {"count": wrong, "of": n, "pct": pct(wrong, n)},
            "missed_containment": {"count": missed, "of": n, "pct": pct(missed, n)}}


def main():
    labels = set(read_json("labels.json"))
    sample = read_json("sample.json")["items"]
    gold = {i["id"]: i["label"] for i in sample}
    allow = {i["intent"] for i in read_json("allowlist.json")["intents"] if i["route"] == "self_serve"}
    fpj = read_json("firstpass.json")
    fp = {p["id"]: p["intent"] for p in fpj["predictions"]}
    main_run = read_json("run_main.json")
    recs = main_run["records"]
    n = len(recs)
    ok = [r for r in recs if r["status"] == "ok" and valid(r["parsed"], labels)]
    correct = sum(r["parsed"]["intent"] == gold[r["id"]] for r in ok)
    agree = sum(r["parsed"]["intent"] == fp[r["id"]] for r in ok)
    ceiling = sum(g in allow for g in gold.values())

    rules = [score("A", PREVIEW_BAR, recs, gold, fp, allow, labels)]
    curve = []
    for bar in range(0, 101, 5):
        for rule in ("B", "C"):
            s = score(rule, bar, recs, gold, fp, allow, labels)
            if bar == PREVIEW_BAR:
                rules.append(s)
            curve.append({k: (v if not isinstance(v, dict) else {kk: vv for kk, vv in v.items() if kk != "ids"})
                          for k, v in s.items()})

    walls = [r["wall_ms"] for r in recs if r["status"] == "ok"]
    base = read_json("run_baseline.json")["records"]
    bwalls = [r["wall_ms"] for r in base if r["status"] == "ok"]

    # Calibration: accuracy per self-reported confidence band.
    bands = []
    for lo, hi in [(0, 49), (50, 69), (70, 79), (80, 89), (90, 94), (95, 100)]:
        rs = [r for r in ok if lo <= r["parsed"]["confidence"] <= hi]
        c = sum(r["parsed"]["intent"] == gold[r["id"]] for r in rs)
        bands.append({"band": f"{lo}-{hi}", "count": len(rs), "correct": c, "accuracy_pct": pct(c, len(rs))})

    # Replay agreement against the main run.
    main_by = {r["id"]: r for r in recs}
    rep = read_json("run_replay.json")["records"]
    same_intent = same_route = rep_ok = 0
    for r in rep:
        m = main_by[r["id"]]
        if r["status"] != "ok" or m["status"] != "ok":
            continue
        rep_ok += 1
        same_intent += r["parsed"]["intent"] == m["parsed"]["intent"]
        a = route("A", m["parsed"], valid(m["parsed"], labels), fp[r["id"]], allow, PREVIEW_BAR, labels)
        b = route("A", r["parsed"], valid(r["parsed"], labels), fp[r["id"]], allow, PREVIEW_BAR, labels)
        same_route += a == b

    # Mock card questions and a Luhn scan over every stored model input and output.
    mock = read_json("run_mock.json")["records"]
    mock_gold = {i["id"]: i["label"] for i in read_json("mock_cards.json")["items"]}
    before = sum(luhn_hits(i["text_with_card"]) for i in read_json("mock_cards.json")["items"])
    mock_correct = sum(r["status"] == "ok" and r["parsed"]["intent"] == mock_gold[r["id"]] for r in mock)
    scan = scan_stored()

    out = {
        "note": "Preview scored from saved outputs at the proposed allow-list. Preview bar fixed at 80 before results were seen.",
        "questions": n,
        "valid_outputs": len(ok),
        "invalid_or_failed_outputs": {"count": n - len(ok), "of": n, "pct": pct(n - len(ok), n)},
        "claude_accuracy": {"correct": correct, "of": n, "pct": pct(correct, n)},
        "first_pass_accuracy": {"correct": fpj["accuracy_on_770"]["correct"], "of": n, "pct": pct(fpj["accuracy_on_770"]["correct"], n)},
        "claude_first_pass_agree": {"count": agree, "of": n, "pct": pct(agree, n)},
        "allow_list_size": len(allow),
        "ceiling": {"count": ceiling, "of": n, "pct": pct(ceiling, n)},
        "blueprint_target_pct": 60,
        "rules_at_preview_bar": rules,
        "curve": curve,
        "calibration": bands,
        "latency_ms": {"p50": pctile(walls, 0.5), "p95": pctile(walls, 0.95), "n": len(walls),
                       "measured": "wall time per claude CLI call, 8 in parallel, not Bedrock"},
        # An empty question still runs the model, so this is one full call, not CLI start-up alone.
        "empty_question_call_ms": {"p50": pctile(bwalls, 0.5), "values": bwalls},
        "tokens_per_decision": {"input_mean": round(statistics.mean(r["tokens_in"] for r in ok)),
                                "output_mean": round(statistics.mean(r["tokens_out"] for r in ok)),
                                "source": "sum over modelUsage in the CLI JSON (input + cache read + cache creation; output)"},
        "replay": {"compared": rep_ok, "of": len(rep), "same_intent": same_intent, "same_route_rule_A": same_route},
        "mock_cards": {"questions": len(mock), "claude_correct": mock_correct,
                       "luhn_hits_before_redaction": before,
                       "luhn_hits_in_stored_records": scan["hits"], "strings_scanned": scan["strings"],
                       "scan_scope": "every string in every saved record and CLI envelope, passes: "
                                     + ", ".join(scan["passes"])},
        "handoff_note_over_20_words": sum(len(r["parsed"]["handoff_note"].split()) > 20 for r in ok),
    }
    write_json("headline.json", out, indent=1)
    print(json.dumps({k: v for k, v in out.items() if k != "curve"}, indent=1)[:6000])


if __name__ == "__main__":
    main()
