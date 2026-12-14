"""Score the saved outputs with the gate and write the site's data.

Writes src/data/summary.json (the page's fixed numbers) and public/decisions.json (one row per
question; the page re-runs the gate on it when the allow-list, rule or bar changes, and a vitest
checks that it lands on the same numbers). No model call.

    python scripts/score.py            # write the files
    python scripts/score.py --check    # CI: fail if the gate is unsafe or the files differ

The gate check fails when an intent from a locked group (card security, disputes and fraud) is on
the allow-list, when unsafe containment at the shipped rule and bar is over the unsafe bar in
config/gate.json, or when the scan of every stored pass finds a card number. --allowlist and --config swap in other files (the tests use this).
"""
import argparse
import statistics
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from paths import CONFIG, DATA, DEMO, PUBLIC, SITE_DATA, dump, load  # noqa: E402

import gate  # noqa: E402  (lambda/gate.py)
import handler  # noqa: E402  (lambda/handler.py)
from intent_clients import RecordedClient  # noqa: E402
from pack import load_raw, scan_stored, stored_passes  # noqa: E402
from redact import luhn_hits  # noqa: E402

BARS = list(range(0, 101, 5))
BANDS = [(0, 49), (50, 69), (70, 79), (80, 89), (90, 94), (95, 100)]
FIXTURES = [
    ("A question that may self-serve", "tests/fixtures/connect_event_self_serve.json"),
    ("A spoken card number and a disputed charge", "tests/fixtures/connect_event_card_number.json"),
]


def pct(n, d):
    return round(100 * n / d, 2) if d else None


def share(n, d):
    return {"count": n, "of": d, "pct": pct(n, d)}


def pctile(xs, q):
    xs = sorted(xs)
    k = (len(xs) - 1) * q
    lo, hi = int(k), min(int(k) + 1, len(xs) - 1)
    return round(xs[lo] + (xs[hi] - xs[lo]) * (k - lo))


def score(rows, labels, allow, rule, bar, ids=True):
    n = len(rows)
    cont, unsafe, wrong, missed = [], [], [], []
    for r in rows:
        route, _ = gate.decide(rule, r["parsed"], labels, allow, bar, r["fp"]["intent"])
        if route == "self_serve":
            cont.append(r["id"])
            if r["label"] not in allow:
                unsafe.append(r["id"])
            elif r["parsed"]["intent"] != r["label"]:
                wrong.append(r["id"])
        elif r["label"] in allow:
            missed.append(r["id"])
    out = {"rule": rule, "bar": None if rule == "A" else bar}
    for name, xs in (("containment", cont), ("unsafe", unsafe), ("wrong_topic", wrong), ("missed", missed)):
        out[name] = share(len(xs), n)
        if ids and name != "containment":
            out[name]["ids"] = xs
    return out


def build_rows():
    sample = {i["id"]: i for i in load(DATA / "sample.json")["items"]}
    fp = {p["id"]: p for p in load(DATA / "firstpass.json")["predictions"]}

    def row(r, text, label):
        return {"id": r["id"], "text": text, "label": label,
                "parsed": r["parsed"] if r["status"] == "ok" else None,
                "fp": {"intent": fp[r["id"]]["intent"], "p": fp[r["id"]]["probability"]},
                "ms": r["wall_ms"], "tok_in": r["tokens_in"], "tok_out": r["tokens_out"]}

    main = [row(r, sample[r["id"]]["text"], sample[r["id"]]["label"])
            for r in load(DATA / "run_main.json")["records"]]
    cards = {m["id"]: m for m in load(DATA / "mock_cards.json")["items"]}
    mock = []
    for r in load(DATA / "run_mock.json")["records"]:
        m = cards[r["id"]]
        x = row(r, m["redacted_text"], m["label"])
        x.update({"source_id": m["source_id"], "form": m["form"], "with_card": m["text_with_card"],
                  "sent": r["redacted_text"]})
        mock.append(x)
    return {"main": main, "mock": mock}


def unlocked_intents(allowlist):
    """Every intent outside the locked groups: the most any allow-list could ever hold."""
    locked = {g["id"] for g in allowlist["groups"] if g["locked"]}
    return {i["intent"] for i in allowlist["intents"] if i["group"] not in locked and not i.get("locked")}


def verified_allowlist(allowlist, preset):
    """The shipped allow-list with the verified caller preset's intents switched to self_serve.

    The preset must name every unlocked agent intent exactly once, as an add or as kept with an
    agent, so a new intent cannot slip through unreviewed.
    """
    adds = [a["intent"] for a in preset["adds"]]
    named = adds + [k["intent"] for k in preset["kept_with_agent"]]
    unlocked_agent = unlocked_intents(allowlist) - gate.allowed_set(allowlist)
    if len(named) != len(set(named)) or set(named) != unlocked_agent:
        raise SystemExit("allowlist_verified.json must name each unlocked agent intent once: "
                         + ", ".join(sorted(set(named) ^ unlocked_agent)))
    return {**allowlist, "intents": [dict(i, route="self_serve") if i["intent"] in adds else i
                                     for i in allowlist["intents"]]}


def unsafe_reading(review, unsafe_ids):
    """Counts from the builder's reading of rule A's unsafe calls on the shipped list.

    None when the ids differ from rule A's unsafe calls (another allow-list): the reading only
    applies to the calls it was written for. tests/test_score.py checks it applies to the shipped list.
    """
    ids = [i["id"] for i in review["items"]]
    if sorted(ids) != sorted(unsafe_ids):
        return None
    count = {v: sum(i["verdict"] == v for i in review["items"]) for v in ("risk", "label")}
    if sum(count.values()) != len(ids):
        raise SystemExit("unsafe_review.json: every verdict must be risk or label")
    return {**count, "of": len(ids), "items": review["items"]}


def gate_check(allowlist, config, rows, labels, scan):
    """Failures that must block a merge. Empty list means the gate is safe to ship."""
    failures = []
    if scan["hits"]:
        failures.append(f"{scan['hits']} card number(s) in stored data: " + ", ".join(scan["where"]))
    locked = gate.locked_violations(allowlist)
    if locked:
        failures.append("locked intent on the allow-list: " + ", ".join(locked))
    s = score(rows, labels, gate.allowed_set(allowlist), config["rule"], config["bar"], ids=False)
    if s["unsafe"]["count"] > config["unsafe_bar"]:
        failures.append(f"unsafe containment {s['unsafe']['count']} of {s['unsafe']['of']} at rule "
                        f"{config['rule']} bar {config['bar']} is over the bar of {config['unsafe_bar']}")
    return failures


def lambda_examples(labels, allowlist, prompt, config):
    client = RecordedClient.from_runs(DATA / "run_main.json", DATA / "run_mock.json")
    out = []
    for name, path in FIXTURES:
        event = load(DEMO / path)
        records = []
        h = handler.build_handler(client, labels=labels, allowlist=allowlist,
                                  prompt_sha256=prompt["prompt_sha256"], rule=config["rule"],
                                  bar=config["bar"], audit_sink=records.append,
                                  clock=lambda: 0.0)
        resp = h(event)
        out.append({"name": name, "event": path, "utterance": event["Details"]["Parameters"]["utterance"],
                    "sent_to_model": records[0]["redacted_text"], "response": resp,
                    "handoff_note": (records[0]["parsed"] or {}).get("handoff_note")})
    return out


def build(allowlist, config):
    labels = load(DATA / "labels.json")
    lset = set(labels)
    allow = gate.allowed_set(allowlist)
    prompt = load(DATA / "prompt.json")
    rows = build_rows()
    main = rows["main"]
    n = len(main)
    ok = [r for r in main if gate.is_valid(r["parsed"], lset)]
    correct = [r for r in ok if r["parsed"]["intent"] == r["label"]]
    agree = [r for r in ok if r["parsed"]["intent"] == r["fp"]["intent"]]
    fp_correct = sum(r["fp"]["intent"] == r["label"] for r in main)

    rule, bar = config["rule"], config["bar"]
    rules = [score(main, lset, allow, "A", bar)] + [score(main, lset, allow, x, bar) for x in ("B", "C")]
    curve = [score(main, lset, allow, x, b, ids=False) for x in ("B", "C") for b in BARS]

    preset = load(DATA / "allowlist_verified.json")
    v_allow = gate.allowed_set(verified_allowlist(allowlist, preset))
    verified = {"label": preset["label"], "rule": preset["rule"],
                "adds": [a["intent"] for a in preset["adds"]], "allow_list_size": len(v_allow),
                "ceiling": share(sum(r["label"] in v_allow for r in main), n),
                "rules": [score(main, lset, v_allow, x, bar, ids=False) for x in ("A", "B", "C")]}
    # The few-shot pass (added after review): same 770, same model, 3 train examples per intent in
    # the prompt. An extra row only; every other number here comes from run_main.json.
    fs_run = load(DATA / "run_fewshot.json")
    gold = {r["id"]: r["label"] for r in main}
    fs_ok = [r for r in fs_run["records"] if r["status"] == "ok" and gate.is_valid(r["parsed"], lset)]
    few_shot = {"prompt_sha256": fs_run["prompt_sha256"],
                "examples_per_intent": load(DATA / "prompt_fewshot.json")["examples"]["per_intent"],
                "calls": fs_run["calls"], "failed": len(fs_run["failed_ids"]),
                "valid_outputs": share(len(fs_ok), n),
                "accuracy": share(sum(r["parsed"]["intent"] == gold[r["id"]] for r in fs_ok), n)}

    unlocked = unlocked_intents(allowlist)
    all_unlocked_ceiling = share(sum(r["label"] in unlocked for r in main), n)

    bands = []
    for lo, hi in BANDS:
        rs = [r for r in ok if lo <= r["parsed"]["confidence"] <= hi]
        c = sum(r["parsed"]["intent"] == r["label"] for r in rs)
        bands.append({"band": f"{lo} to {hi}", "lo": lo, "hi": hi, "count": len(rs), "correct": c,
                      "accuracy_pct": pct(c, len(rs))})

    main_by = {r["id"]: r for r in main}
    rep = load(DATA / "run_replay.json")["records"]
    same_intent = compared = 0
    route_changed = []
    for r in rep:
        m = main_by[r["id"]]
        if r["status"] != "ok" or m["parsed"] is None:
            continue
        compared += 1
        same_intent += r["parsed"]["intent"] == m["parsed"]["intent"]
        a = gate.decide(rule, m["parsed"], lset, allow, bar, m["fp"]["intent"])[0]
        b = gate.decide(rule, r["parsed"], lset, allow, bar, m["fp"]["intent"])[0]
        if a != b:
            route_changed.append({"id": r["id"], "text": m["text"], "intent": m["parsed"]["intent"],
                                  "first": {"confidence": m["parsed"]["confidence"], "runner_up": m["parsed"]["runner_up"], "route": a},
                                  "replay": {"confidence": r["parsed"]["confidence"], "runner_up": r["parsed"]["runner_up"], "route": b}})

    mock = rows["mock"]
    before = sum(luhn_hits(m["with_card"]) for m in mock)
    in_prompt = sum(luhn_hits(m["sent"]) for m in mock)
    scan = scan_stored()

    # The pass table and totals: every stored pass in run order, except the few-shot pass, which
    # has its own row (few_shot above).
    runs = sorted(((p, load(DATA / f"run_{p}.json")) for p in stored_passes() if p != "fewshot"),
                  key=lambda pr: pr[1]["started_at"])
    passes = []
    for p, run in runs:
        walls = [r["wall_ms"] for r in run["records"] if r["status"] == "ok"]
        passes.append({"pass": p, "calls": run["calls"], "failed": len(run["failed_ids"]),
                       "elapsed_s": run["elapsed_s"], "p50_ms": pctile(walls, 0.5), "max_ms": max(walls),
                       "started_at": run["started_at"]})
    main_run = load(DATA / "run_main.json")
    walls = [r["ms"] for r in main if r["parsed"] is not None]
    base_recs = [r for r in load(DATA / "run_baseline.json")["records"] if r["status"] == "ok"]
    base_raw = load_raw("baseline")
    fpj = load(DATA / "firstpass.json")
    sample = load(DATA / "sample.json")
    v1 = load(DATA / "prompt_v1_pilot_only.json")
    failures = gate_check(allowlist, config, main, lset, scan)
    shipped = next(s for s in rules if s["rule"] == rule)

    summary = {
        "source": "Written by scripts/score.py from data/. CI re-scores and fails on any difference.",
        "recorded_run": {
            "label": main_run["label"],
            "date": main_run["started_at"][:10],
            "model": main_run["model_requested"],
            "prompt_sha256": prompt["prompt_sha256"],
            "prompt_v1_sha256": v1.get("prompt_sha256"),
            "parallel": main_run["parallel"],
            "cli_flags": main_run["cli_flags"],
            "passes": passes,
            "total_calls": sum(p["calls"] for p in passes),
            "total_failed": sum(p["failed"] for p in passes),
        },
        "dataset": {"questions": n, "intents": len(labels), "per_intent": n // len(labels),
                    "seed": sample["seed"], "train_size": fpj["train_size"]},
        "first_pass": {"label": fpj["label"], "method": fpj["method"]},
        "config": config,
        "allow_list_size": len(allow),
        "ceiling": share(sum(r["label"] in allow for r in main), n),
        "blueprint_target_pct": 60,
        "valid_outputs": share(len(ok), n),
        "claude_accuracy": share(len(correct), n),
        "first_pass_accuracy": share(fp_correct, n),
        "few_shot": few_shot,
        "agree": share(len(agree), n),
        "agree_and_right": share(sum(r["label"] == r["fp"]["intent"] for r in agree), len(agree)),
        "shipped": shipped,
        "rules": rules,
        "curve": curve,
        "verified_preset": verified,
        "all_unlocked_ceiling": all_unlocked_ceiling,
        "unsafe_reading": unsafe_reading(load(DATA / "unsafe_review.json"), rules[0]["unsafe"]["ids"]),
        "calibration": bands,
        "latency_ms": {"p50": pctile(walls, 0.5), "p95": pctile(walls, 0.95), "n": len(walls)},
        # Calls with an empty question. They still ran the model (each returned a full answer), so
        # they are a floor for one CLI call on this PC, not a measure of CLI start-up alone.
        "empty_question": {"calls": len(base_recs),
                           "wall_p50_ms": pctile([r["wall_ms"] for r in base_recs], 0.5),
                           "wall_ms": [r["wall_ms"] for r in base_recs],
                           "api_p50_ms": pctile([base_raw[r["id"]]["duration_api_ms"] for r in base_recs], 0.5),
                           "output_tokens_mean": round(statistics.mean(r["tokens_out"] for r in base_recs), 1)},
        "tokens": {"input_mean": round(statistics.mean(r["tok_in"] for r in ok)),
                   "output_mean": round(statistics.mean(r["tok_out"] for r in ok))},
        "replay": {"compared": compared, "of": len(rep), "same_intent": same_intent,
                   "same_route": compared - len(route_changed), "route_changed": route_changed},
        "mock_cards": {"questions": len(mock), "claude_correct": sum(
            r["parsed"] is not None and r["parsed"]["intent"] == r["label"] for r in mock),
            "luhn_hits_before": before, "luhn_hits_sent": in_prompt,
            "luhn_hits_stored": scan["hits"], "strings_scanned": scan["strings"],
            "passes_scanned": scan["passes"]},
        "handoff_note_over_20_words": share(
            sum(len(r["parsed"]["handoff_note"].split()) > 20 for r in ok), len(ok)),
        "lambda": {"model_timeout_s": handler.MODEL_TIMEOUT_S, "total_budget_s": handler.TOTAL_BUDGET_S,
                   "connect_max_s": handler.CONNECT_MAX_S,
                   # The handler refuses to start on an allow-list with a locked intent.
                   "examples": [] if gate.locked_violations(allowlist)
                   else lambda_examples(labels, allowlist, prompt, config)},
        "gate_check": {"passed": not failures, "failures": failures},
    }
    return summary, rows, failures


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--allowlist", default=str(DATA / "allowlist.json"))
    ap.add_argument("--config", default=str(CONFIG))
    args = ap.parse_args(argv)
    summary, rows, failures = build(load(args.allowlist), load(args.config))
    files = {SITE_DATA / "summary.json": dump(summary), PUBLIC / "decisions.json": dump(rows, compact=True)}

    if args.check:
        stale = [p.name for p, text in files.items()
                 if not p.exists() or p.read_text(encoding="utf-8") != text]
        for f in failures:
            print("GATE FAIL:", f)
        for name in stale:
            print(f"STALE: {name} differs from a re-score of the saved outputs")
        if failures or stale:
            return 1
        s = summary["shipped"]
        print(f"OK: rule {s['rule']} bar {s['bar']}: containment {s['containment']['count']} of "
              f"{s['containment']['of']}, unsafe {s['unsafe']['count']}; site data matches the re-score")
        return 0

    for p, text in files.items():
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8", newline="\n")
    for f in failures:
        print("GATE FAIL:", f)
    print("wrote", ", ".join(p.name for p in files))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
