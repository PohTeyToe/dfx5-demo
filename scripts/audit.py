"""Write the audit chain: one record per decision at the shipped rule and bar (public/audit.json).

Each record holds the id, the redacted question, the prompt SHA-256, the model, the session id,
the raw response, the parsed output, the first pass's output, the rule and reason, the route,
the previous record's hash and its own hash (SHA-256 over canonical JSON: sorted keys, no spaces,
the record without its own hash). The page re-checks every hash in the browser.

This stands in for S3 Object Lock. It is not a compliance control: anyone who can rewrite the
whole file can rebuild the chain.

    python scripts/audit.py            # write public/audit.json
    python scripts/audit.py --check    # CI: fail if the file differs from a rebuild
"""
import hashlib
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from paths import CONFIG, DATA, PUBLIC, dump, load  # noqa: E402

import gate  # noqa: E402

GENESIS = "0" * 64


def canonical(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def js_number(x):
    """Floats with no fraction become ints so Python and JavaScript print the same canonical JSON."""
    return int(x) if isinstance(x, float) and x.is_integer() else x


def build(allowlist, config):
    labels = set(load(DATA / "labels.json"))
    allow = gate.allowed_set(allowlist)
    fp = {p["id"]: p for p in load(DATA / "firstpass.json")["predictions"]}
    run = load(DATA / "run_main.json")
    rule, bar = config["rule"], config["bar"]
    prev = GENESIS
    records = []
    for i, r in enumerate(run["records"]):
        parsed = r["parsed"] if r["status"] == "ok" else None
        first = fp[r["id"]]
        route, reason = gate.decide(rule, parsed, labels, allow, bar, first["intent"])
        rec = {
            "seq": i,
            "id": r["id"],
            "redacted_text": r["redacted_text"],
            "prompt_sha256": r["prompt_sha256"],
            "model": r["model"][0] if r.get("model") else r["model_requested"],
            "session_id": r["session_id"],
            "raw_response": r["raw_result"],
            "parsed": parsed,
            "first_pass": {"intent": first["intent"], "probability": js_number(first["probability"])},
            "rule": rule,
            "bar": bar,
            "reason": reason,
            "route": route,
            "prev_hash": prev,
        }
        rec["hash"] = hashlib.sha256(canonical(rec).encode("utf-8")).hexdigest()
        prev = rec["hash"]
        records.append(rec)
    return {
        "note": "Stands in for S3 Object Lock. This is not a compliance control.",
        "hash": "SHA-256 over canonical JSON (sorted keys, no spaces) of the record without its hash",
        "genesis": GENESIS,
        "rule": rule,
        "bar": bar,
        "head": prev,
        "records": records,
    }


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    text = dump(build(load(DATA / "allowlist.json"), load(CONFIG)), compact=True)
    path = PUBLIC / "audit.json"
    if "--check" in argv:
        if not path.exists() or path.read_text(encoding="utf-8") != text:
            print("STALE: public/audit.json differs from a rebuild of the chain")
            return 1
        print("OK: audit chain matches a rebuild")
        return 0
    PUBLIC.mkdir(exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")
    print("wrote public/audit.json")
    return 0


if __name__ == "__main__":
    sys.exit(main())
