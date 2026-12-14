"""Amazon Connect Lambda: send one caller message to self-service or to a human agent.

Not deployed. It has never run in AWS or inside a Connect instance. The tests run it locally on
a hand-written event with RecordedClient, which replays answers from the recorded run.

In the flow, the "Invoke AWS Lambda function" block passes the caller's text as the function
input parameter `utterance`. An optional `first_pass_intent` parameter (for example the intent
an NLU bot already picked) is the second key for rule C.

Where `utterance` comes from in a voice flow (from the AWS docs, untested here): Connect's flow
attributes for Lex hold the intent, slots and session attributes, not the transcript. A Lex V2
code hook Lambda sees the caller's words as `inputTranscript` and can copy them into a session
attribute; this block then sets `utterance` dynamically from `$.Lex.SessionAttributes.<key>`.
The caller hears silence while a Lambda runs, so AWS suggests a Play prompt before the block.
Synchronous mode allows at most 8 s; asynchronous mode allows 60 s with a Wait block.
- https://docs.aws.amazon.com/connect/latest/adminguide/connect-attrib-list.html
- https://docs.aws.amazon.com/lexv2/latest/dg/lambda-input-format.html
- https://docs.aws.amazon.com/connect/latest/adminguide/connect-lambda-functions.html
- https://docs.aws.amazon.com/connect/latest/adminguide/invoke-lambda-function-block.html

Returns route, intent, rule, reason and audit_id. With STRING_MAP validation every value holds
only letters, digits, dash and underscore. The hand-off note has spaces, so it goes in the audit
record and only in the JSON response mode.
"""
import hashlib
import json
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout
from pathlib import Path

import gate
from intent_clients import BedrockClient, ModelTimeout
from redact import redact

MODEL_TIMEOUT_S = 5.0  # the model call
TOTAL_BUDGET_S = 6.0   # the whole handler
CONNECT_MAX_S = 8.0    # the flow block's limit: "Timeout (max 8 seconds)"
SAFETY_MARGIN_S = 0.3  # left for the gate, the audit write and the return

_UNSAFE_CHARS = re.compile(r"[^A-Za-z0-9_-]")
_pool = ThreadPoolExecutor(max_workers=4)


def string_map_safe(value):
    """Drop every character STRING_MAP validation rejects (for example the `?` in one label)."""
    return _UNSAFE_CHARS.sub("", str(value)) or "none"


def print_sink(record):
    """Stand-in audit sink: one JSON line in the function log. A real deploy needs WORM storage."""
    print(json.dumps(record, sort_keys=True, ensure_ascii=False))


def canonical_hash(record):
    text = json.dumps(record, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def build_handler(client, *, labels, allowlist, prompt_sha256, rule="B", bar=80,
                  response_mode="STRING_MAP", audit_sink=print_sink,
                  model_timeout_s=MODEL_TIMEOUT_S, total_budget_s=TOTAL_BUDGET_S,
                  clock=time.monotonic):
    labels = set(labels)
    allow = gate.allowed_set(allowlist)
    if gate.locked_violations(allowlist):
        raise ValueError("allow-list puts a locked intent on self-service")

    def handler(event, context=None):
        start = clock()
        details = (event or {}).get("Details") or {}
        params = details.get("Parameters") or {}
        contact = details.get("ContactData") or {}
        contact_id = string_map_safe(contact.get("ContactId", "unknown"))
        utterance = params.get("utterance")
        first_pass = params.get("first_pass_intent")
        text = redact(utterance) if isinstance(utterance, str) else ""

        raw, parsed, error = None, None, None
        if not text.strip():
            error = "empty_utterance"
        else:
            timeout = min(model_timeout_s, total_budget_s - (clock() - start) - SAFETY_MARGIN_S)
            if context is not None and hasattr(context, "get_remaining_time_in_millis"):
                timeout = min(timeout, context.get_remaining_time_in_millis() / 1000 - SAFETY_MARGIN_S)
            try:
                if timeout <= 0:
                    raise ModelTimeout("no time left in the budget")
                raw = _pool.submit(client.classify, text, timeout).result(timeout=timeout)
            except (ModelTimeout, FutureTimeout):
                error = "timeout"
            except Exception:  # noqa: BLE001 - any client failure fails closed
                error = "model_error"
            if raw is not None and error is None:
                try:
                    parsed = json.loads(raw)
                except (TypeError, ValueError):
                    error = "bad_json"

        route, reason = gate.decide(rule, parsed, labels, allow, bar, first_pass)
        if error:
            route, reason = "agent", error
        valid = gate.is_valid(parsed, labels)

        record = {
            "contact_id": contact_id,
            "redacted_text": text,
            "prompt_sha256": prompt_sha256,
            "model": getattr(client, "model_id", "unknown"),
            "raw_response": raw,
            "parsed": parsed if valid else None,
            "first_pass_intent": first_pass,
            "rule": rule,
            "bar": bar,
            "reason": reason,
            "route": route,
            "elapsed_ms": round((clock() - start) * 1000),
        }
        record["hash"] = canonical_hash(record)
        audit_id = f"{contact_id}-{record['hash'][:12]}"
        record["audit_id"] = audit_id
        audit_sink(record)

        out = {
            "route": route,
            "intent": string_map_safe(parsed["intent"]) if valid else "unknown",
            "rule": rule,
            "reason": reason,
            "audit_id": audit_id,
        }
        if response_mode == "JSON":
            out["confidence"] = parsed["confidence"] if valid else None
            out["handoff_note"] = parsed["handoff_note"] if valid else None
        return out

    return handler


_handler = None


def lambda_handler(event, context):
    """Entry point for a deploy. Config from environment variables; data files beside this file."""
    global _handler
    if _handler is None:
        here = Path(__file__).resolve().parent
        data = Path(os.environ.get("GATE_DATA_DIR", here))
        read = lambda name: json.loads((data / name).read_text(encoding="utf-8"))  # noqa: E731
        prompt = read("prompt.json")
        client = BedrockClient(os.environ["BEDROCK_MODEL_ID"], prompt)
        _handler = build_handler(
            client,
            labels=read("labels.json"),
            allowlist=read("allowlist.json"),
            prompt_sha256=prompt["prompt_sha256"],
            rule=os.environ.get("GATE_RULE", "B"),
            bar=int(os.environ.get("GATE_BAR", "80")),
            response_mode=os.environ.get("RESPONSE_MODE", "STRING_MAP"),
        )
    return _handler(event, context)
