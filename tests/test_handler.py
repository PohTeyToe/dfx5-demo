"""The Lambda, run locally on hand-written Connect events. Nothing here calls AWS or a model."""
import copy
import json
import re
import time

import pytest

import handler
from conftest import DEMO, read
from intent_clients import ModelTimeout, RecordedClient

SAFE = re.compile(r"^[A-Za-z0-9_-]+$")
SELF_SERVE = read("tests/fixtures/connect_event_self_serve.json")
CARD = read("tests/fixtures/connect_event_card_number.json")
GOOD = json.dumps({"intent": "top_up_limits", "confidence": 96, "runner_up": "automatic_top_up",
                   "handoff_note": "Customer asks about top-up limits."})


class FixedClient:
    model_id = "test-model"

    def __init__(self, raw=GOOD, delay=0.0, exc=None):
        self.raw, self.delay, self.exc, self.texts = raw, delay, exc, []

    def classify(self, text, timeout_s):
        self.texts.append(text)
        if self.delay:
            time.sleep(self.delay)
        if self.exc:
            raise self.exc
        return self.raw


@pytest.fixture(scope="module")
def recorded():
    return RecordedClient.from_runs(DEMO / "data/run_main.json", DEMO / "data/run_mock.json")


def make(client, labels, allowlist, prompt, records=None, **kw):
    sink = records.append if records is not None else (lambda r: None)
    return handler.build_handler(client, labels=labels, allowlist=allowlist,
                                 prompt_sha256=prompt["prompt_sha256"], audit_sink=sink, **kw)


def event_with(text):
    e = copy.deepcopy(SELF_SERVE)
    e["Details"]["Parameters"] = {"utterance": text}
    return e


def assert_string_map(out):
    assert isinstance(out, dict)
    for k, v in out.items():
        assert isinstance(k, str) and isinstance(v, str), (k, v)
        assert SAFE.match(k) and SAFE.match(v), (k, v)
    assert len(json.dumps(out).encode("utf-8")) < 64 * 1024


def test_recorded_self_serve(recorded, labels, allowlist, prompt):
    records = []
    out = make(recorded, labels, allowlist, prompt, records)(SELF_SERVE)
    assert_string_map(out)
    assert out["route"] == "self_serve" and out["intent"] == "top_up_limits"
    assert out["audit_id"] == f"{SELF_SERVE['Details']['ContactData']['ContactId']}-{records[0]['hash'][:12]}"
    assert records[0]["prompt_sha256"] == prompt["prompt_sha256"]


def test_spoken_card_number_never_reaches_the_model(recorded, labels, allowlist, prompt):
    records = []
    client = FixedClient(raw=recorded.answers[
        "Hello. I checked my transactions and saw I was double charged on my card for a restaurant "
        "visit. I would like to get my money back. My card number is [PII]."])
    out = make(client, labels, allowlist, prompt, records)(CARD)
    assert_string_map(out)
    assert client.texts[0].endswith("My card number is [PII].")
    assert "three seven" not in json.dumps(records[0])
    assert out["route"] == "agent" and out["reason"] == "intent_not_allowed"


@pytest.mark.parametrize("raw", ["not json", "", "{\"intent\": \"top_up_limits\"", "[]", "null", "NaN"])
def test_bad_json_goes_to_an_agent(raw, labels, allowlist, prompt):
    out = make(FixedClient(raw=raw), labels, allowlist, prompt)(SELF_SERVE)
    assert_string_map(out)
    assert out["route"] == "agent"
    assert out["intent"] == "unknown"


def test_unknown_intent_goes_to_an_agent(labels, allowlist, prompt):
    raw = json.dumps({"intent": "close_all_accounts_now", "confidence": 99,
                      "runner_up": "top_up_limits", "handoff_note": "x"})
    out = make(FixedClient(raw=raw), labels, allowlist, prompt)(SELF_SERVE)
    assert_string_map(out)
    assert (out["route"], out["reason"], out["intent"]) == ("agent", "invalid_output", "unknown")


def test_slow_model_times_out_to_an_agent(labels, allowlist, prompt):
    h = make(FixedClient(delay=1.0), labels, allowlist, prompt, model_timeout_s=0.2)
    t = time.monotonic()
    out = h(SELF_SERVE)
    assert time.monotonic() - t < 0.9
    assert_string_map(out)
    assert (out["route"], out["reason"]) == ("agent", "timeout")


def test_client_timeout_error_goes_to_an_agent(labels, allowlist, prompt):
    out = make(FixedClient(exc=ModelTimeout("read timeout")), labels, allowlist, prompt)(SELF_SERVE)
    assert (out["route"], out["reason"]) == ("agent", "timeout")


def test_client_crash_goes_to_an_agent(labels, allowlist, prompt):
    out = make(FixedClient(exc=RuntimeError("throttled")), labels, allowlist, prompt)(SELF_SERVE)
    assert (out["route"], out["reason"]) == ("agent", "model_error")


def test_lambda_time_left_caps_the_model_call(labels, allowlist, prompt):
    class Ctx:
        def get_remaining_time_in_millis(self):
            return 200  # less than the safety margin

    client = FixedClient()
    out = make(client, labels, allowlist, prompt)(SELF_SERVE, Ctx())
    assert (out["route"], out["reason"]) == ("agent", "timeout")
    assert client.texts == []


def test_budget_fits_inside_connect_limit():
    assert handler.MODEL_TIMEOUT_S < handler.TOTAL_BUDGET_S < handler.CONNECT_MAX_S


@pytest.mark.parametrize("event", [{}, {"Details": {}}, {"Details": {"Parameters": {"utterance": 42}}},
                                   event_with("   ")])
def test_empty_or_odd_events_go_to_an_agent(event, labels, allowlist, prompt):
    client = FixedClient()
    out = make(client, labels, allowlist, prompt)(event)
    assert_string_map(out)
    assert (out["route"], out["reason"]) == ("agent", "empty_utterance")
    assert client.texts == []


def test_question_mark_label_is_made_string_map_safe(labels, allowlist, prompt):
    raw = json.dumps({"intent": "reverted_card_payment?", "confidence": 90,
                      "runner_up": "top_up_limits", "handoff_note": "x"})
    out = make(FixedClient(raw=raw), labels, allowlist, prompt)(SELF_SERVE)
    assert_string_map(out)
    assert out["intent"] == "reverted_card_payment"


def test_locked_group_never_self_serves(labels, allowlist, prompt):
    locked = {g["id"] for g in allowlist["groups"] if g["locked"]}
    h = make(FixedClient(), labels, allowlist, prompt, rule="A")
    for item in allowlist["intents"]:
        if item["group"] not in locked:
            continue
        raw = json.dumps({"intent": item["intent"], "confidence": 100,
                          "runner_up": item["intent"], "handoff_note": "x"})
        h_out = make(FixedClient(raw=raw), labels, allowlist, prompt, rule="A")(SELF_SERVE)
        assert h_out["route"] == "agent", item["intent"]
    assert h(SELF_SERVE)["route"] == "self_serve"


def test_unsafe_allowlist_is_refused_at_startup(labels, allowlist, prompt):
    edited = copy.deepcopy(allowlist)
    for item in edited["intents"]:
        if item["intent"] == "lost_or_stolen_card":
            item["route"] = "self_serve"
    with pytest.raises(ValueError):
        make(FixedClient(), labels, edited, prompt)


def test_json_mode_carries_the_note(labels, allowlist, prompt):
    out = make(FixedClient(), labels, allowlist, prompt, response_mode="JSON")(SELF_SERVE)
    assert out["handoff_note"] == "Customer asks about top-up limits."
    assert out["confidence"] == 96
