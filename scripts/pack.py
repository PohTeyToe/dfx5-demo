"""Split each data/run_<pass>.json into a site-ready file and a verbatim archive.

- data/raw/cli_<pass>.jsonl.gz: one line per call, {"id", "raw"} where raw is the full CLI JSON
  envelope exactly as parsed from stdout. Nothing removed.
- data/run_<pass>.json: same records minus the envelope, plus raw_result (the model's own
  response string from the envelope, verbatim), stop_reason and num_turns.

Idempotent: a record that already has no "raw" key is left as it is.
Also owns the list of stored passes (every data/run_<pass>.json, never a typed list) and the card
number scan over all of them, so score.py and score_preview.py read the same set.
Run: python -I scripts/pack.py
"""
import gzip
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, read_json, write_json  # noqa: E402
from redact import luhn_hits  # noqa: E402


def stored_passes():
    """Every pass with a saved run file in data/, in name order."""
    return sorted(f.name[len("run_"):-len(".json")] for f in DATA.glob("run_*.json"))


def main():
    (DATA / "raw").mkdir(exist_ok=True)
    for p in stored_passes():
        run = read_json(f"run_{p}.json")
        if not any("raw" in r for r in run["records"]):
            continue
        with gzip.open(DATA / "raw" / f"cli_{p}.jsonl.gz", "wt", encoding="utf-8", compresslevel=9) as f:
            for r in run["records"]:
                f.write(json.dumps({"id": r["id"], "raw": r["raw"]}, ensure_ascii=False, separators=(",", ":")) + "\n")
        for r in run["records"]:
            raw = r.pop("raw") or {}
            r["raw_result"] = raw.get("result")
            r["stop_reason"] = raw.get("stop_reason")
            r["num_turns"] = raw.get("num_turns")
        run["raw_archive"] = f"raw/cli_{p}.jsonl.gz"
        write_json(f"run_{p}.json", run)
        print("packed", p, len(run["records"]))


def load_raw(p):
    with gzip.open(DATA / "raw" / f"cli_{p}.jsonl.gz", "rt", encoding="utf-8") as f:
        return {o["id"]: o["raw"] for o in map(json.loads, f)}


def strings(obj):
    """Every string inside obj. Numbers are skipped: float costs such as 0.0050661000000000005
    contain Luhn-valid digit runs and are not text."""
    if isinstance(obj, str):
        return [obj]
    if isinstance(obj, dict):
        return [s for v in obj.values() for s in strings(v)]
    if isinstance(obj, list):
        return [s for v in obj for s in strings(v)]
    return []


def scan_stored():
    """Card numbers left in stored data: every string of every record (the text sent to the model
    and the parsed answer) and of its full CLI envelope, in every stored pass. A pass whose raw
    archive is missing raises instead of being skipped."""
    passes = stored_passes()
    scanned = hits = 0
    where = []
    for p in passes:
        raws = load_raw(p)
        for r in read_json(f"run_{p}.json")["records"]:
            for text in [r["redacted_text"]] + strings(r["parsed"]) + strings(raws[r["id"]]):
                scanned += 1
                n = luhn_hits(text)
                hits += n
                if n:
                    where.append(f"{p}/{r['id']}")
    return {"passes": passes, "strings": scanned, "hits": hits, "where": where}


if __name__ == "__main__":
    main()
