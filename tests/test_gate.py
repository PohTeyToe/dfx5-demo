import copy

import pytest

import gate
from conftest import read

CASES = read("tests/gate_cases.json")


@pytest.mark.parametrize("case", CASES["cases"], ids=[c["name"] for c in CASES["cases"]])
def test_shared_gate_cases(case):
    route, reason = gate.decide(case["rule"], case["parsed"], set(CASES["labels"]),
                                set(CASES["allow"]), case["bar"], case["first_pass"])
    assert (route, reason) == (case["route"], case["reason"])


def test_proposed_list_has_no_locked_intent(allowlist):
    assert gate.locked_violations(allowlist) == []


def test_locked_groups_never_self_serve(allowlist):
    locked = {g["id"] for g in allowlist["groups"] if g["locked"]}
    assert locked == {"card_security", "disputes_and_fraud"}
    for item in allowlist["intents"]:
        if item["group"] in locked:
            assert item["route"] == "agent", item["intent"]


def test_locked_intent_is_caught(allowlist):
    edited = copy.deepcopy(allowlist)
    for item in edited["intents"]:
        if item["intent"] == "compromised_card":
            item["route"] = "self_serve"
    assert gate.locked_violations(edited) == ["compromised_card"]


def test_a_huge_confidence_fails_closed_instead_of_crashing(labels):
    parsed = {"intent": labels[0], "runner_up": labels[1], "confidence": 10**400, "handoff_note": ""}
    assert gate.decide("B", parsed, set(labels), {labels[0], labels[1]}, 80) == ("agent", "invalid_output")
