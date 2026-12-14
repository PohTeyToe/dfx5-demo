"""Step 6. Run the claude CLI once per question and save every response verbatim.

Passes: pilot (20 train questions), main (770), mock (40 redacted), replay (154), baseline (5 empty),
fewshot (the same 770 as main, with the frozen data/prompt_fewshot.json instead of prompt.json).
8 calls in parallel. A failed call is retried once, then recorded as failed. Nothing is filled in.

Run: python -I scripts/classify.py <pass>    (writes data/run_<pass>.json)
Needs the claude CLI signed in. No key or token is read or written by this script.
"""
import concurrent.futures as cf
import json
import os
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import MODEL, canonical, read_json, sha256_text, write_json  # noqa: E402
from prompt import build  # noqa: E402
from redact import redact  # noqa: E402

PARALLEL = 8
TIMEOUT_S = 180
# Run from an empty folder so no project CLAUDE.md or settings are picked up.
WORKDIR = Path(tempfile.gettempdir()) / "dfx5-cli-cwd"


def items_for(pass_name):
    if pass_name == "pilot":
        return [(i["id"], i["text"]) for i in read_json("pilot_questions.json")["items"]]
    sample = {i["id"]: i for i in read_json("sample.json")["items"]}
    if pass_name in ("main", "fewshot"):
        return [(k, v["text"]) for k, v in sample.items()]
    if pass_name == "replay":
        return [(k, sample[k]["text"]) for k in read_json("replay_ids.json")["ids"]]
    if pass_name == "mock":
        return [(i["id"], i["text_with_card"]) for i in read_json("mock_cards.json")["items"]]
    if pass_name == "baseline":
        return [(f"b{n}", "") for n in range(5)]
    raise SystemExit(f"unknown pass {pass_name}")


def cmd(bundle):
    return [
        "claude", "-p",
        "--model", MODEL,
        "--output-format", "json",
        "--json-schema", json.dumps(bundle["json_schema"], separators=(",", ":")),
        "--system-prompt", bundle["system_prompt"],
        "--tools", "",
        "--strict-mcp-config",
        "--setting-sources", "",
        "--no-session-persistence",
        "--disable-slash-commands",
    ]


def one_call(argv, user_message):
    t0 = time.perf_counter()
    started = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
    try:
        p = subprocess.run(argv, input=user_message, capture_output=True, text=True, encoding="utf-8",
                           timeout=TIMEOUT_S, cwd=WORKDIR)
        wall = round((time.perf_counter() - t0) * 1000)
        stdout, rc, err = p.stdout, p.returncode, p.stderr[-500:]
    except subprocess.TimeoutExpired:
        return {"started_at": started, "wall_ms": round((time.perf_counter() - t0) * 1000), "error": "timeout"}, None
    attempt = {"started_at": started, "wall_ms": wall, "exit_code": rc}
    try:
        raw = json.loads(stdout)
    except (json.JSONDecodeError, TypeError):
        attempt["error"] = "stdout not JSON"
        attempt["stdout"] = (stdout or "")[:2000]
        attempt["stderr"] = err
        return attempt, None
    if rc != 0 or raw.get("is_error") or not isinstance(raw.get("structured_output"), dict):
        attempt["error"] = "cli error or no structured_output"
        attempt["stderr"] = err
        return attempt, raw
    return attempt, raw


def tokens(raw):
    mu = (raw or {}).get("modelUsage") or {}
    tin = sum(v.get("inputTokens", 0) + v.get("cacheReadInputTokens", 0) + v.get("cacheCreationInputTokens", 0) for v in mu.values())
    tout = sum(v.get("outputTokens", 0) for v in mu.values())
    return tin, tout


def run_item(argv, sha, pass_name, item_id, text):
    red = redact(text)
    user_message = bundle_template.format(text=red)
    attempts = []
    raw = None
    for _ in range(2):  # first try plus one retry
        attempt, raw = one_call(argv, user_message)
        attempts.append(attempt)
        if "error" not in attempt:
            break
    ok = "error" not in attempts[-1]
    tin, tout = tokens(raw) if ok else (None, None)
    return {
        "id": item_id,
        "pass": pass_name,
        "redacted_text": red,
        "redaction_applied": red != text,
        "prompt_sha256": sha,
        "model_requested": MODEL,
        "model": sorted(((raw or {}).get("modelUsage") or {}).keys()) if ok else None,
        "session_id": (raw or {}).get("session_id") if ok else None,
        "status": "ok" if ok else "failed",
        "parsed": raw.get("structured_output") if ok else None,
        "tokens_in": tin,
        "tokens_out": tout,
        "wall_ms": attempts[-1]["wall_ms"],
        "attempts": attempts,
        "raw": raw,
    }


bundle_template = None


def main():
    global bundle_template
    pass_name = sys.argv[1]
    if pass_name == "fewshot":  # frozen by scripts/prompt_fewshot.py; read, never rewritten
        prompt_file = "prompt_fewshot.json"
        frozen = read_json(prompt_file)
        bundle = {k: frozen[k] for k in ("system_prompt", "json_schema", "user_template", "model")}
        sha = sha256_text(canonical(bundle))
        assert sha == frozen["prompt_sha256"], "prompt_fewshot.json does not match its SHA-256"
    else:
        prompt_file = "prompt.json"
        bundle, sha = build()
        write_json(prompt_file, {**bundle, "prompt_sha256": sha,
                                 "sha256_of": "canonical JSON (sorted keys, no spaces) of system_prompt, json_schema, user_template, model"},
                   indent=1)
    bundle_template = bundle["user_template"]
    WORKDIR.mkdir(parents=True, exist_ok=True)
    argv = cmd(bundle)
    items = items_for(pass_name)
    t0 = time.perf_counter()
    started = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with cf.ThreadPoolExecutor(PARALLEL) as ex:
        futs = [ex.submit(run_item, argv, sha, pass_name, i, t) for i, t in items]
        records = []
        for n, f in enumerate(cf.as_completed(futs), 1):
            records.append(f.result())
            if n % 50 == 0:
                print(pass_name, n, "/", len(items), flush=True)
    order = {i: n for n, (i, _) in enumerate(items)}
    records.sort(key=lambda r: order[r["id"]])
    failed = [r["id"] for r in records if r["status"] != "ok"]
    write_json(f"run_{pass_name}.json", {
        "pass": pass_name,
        "label": f"Recorded run on {started[:10]}, no model calls on the page. Measured through the claude CLI, not Bedrock.",
        "model_requested": MODEL,
        "prompt_sha256": sha,
        "cli_flags": argv[1:2] + [a if len(a) < 120 else f"<see {prompt_file}>" for a in argv[2:]],
        "parallel": PARALLEL,
        "started_at": started,
        "elapsed_s": round(time.perf_counter() - t0, 1),
        "calls": len(records),
        "cli_invocations": sum(len(r["attempts"]) for r in records),
        "failed_ids": failed,
        "records": records,
    })
    print(pass_name, "done", len(records), "failed", len(failed), "elapsed", round(time.perf_counter() - t0, 1), "s")


if __name__ == "__main__":
    main()
