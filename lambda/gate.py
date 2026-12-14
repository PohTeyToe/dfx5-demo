"""The routing gate. The one rule set used by scripts/score.py, scripts/audit.py and the Lambda.

The page runs a TypeScript twin (src/lib/gate.ts). Both are checked against tests/gate_cases.json
so they cannot drift.

Rules:
- A: Claude's intent is on the allow-list.
- B: A, plus confidence at or above the bar, plus the runner-up also on the allow-list.
- C: B, plus the first pass's top-1 intent equals Claude's (two keys).

Every rule fails closed: anything it cannot read goes to a human agent.
"""

RULES = ("A", "B", "C")


def is_valid(parsed, labels):
    """True only for a complete answer whose intent and runner-up are two different known labels.

    The frozen prompt asks for a runner-up that differs from the intent. An answer that repeats the
    intent as its runner-up would pass rule B's runner-up check for free, so it is malformed.
    """
    if not isinstance(parsed, dict):
        return False
    intent, runner_up, c = parsed.get("intent"), parsed.get("runner_up"), parsed.get("confidence")
    # A whole-number float (80.0) counts as an integer: JavaScript cannot tell them apart, and the
    # page's twin of this gate must give the same answer.
    # Bounds first: float() of a huge integer would raise instead of failing closed.
    whole = (isinstance(c, (int, float)) and not isinstance(c, bool)
             and 0 <= c <= 100 and float(c).is_integer())
    return (
        isinstance(intent, str) and intent in labels
        and isinstance(runner_up, str) and runner_up in labels
        and runner_up != intent
        and whole
        and isinstance(parsed.get("handoff_note"), str)
    )


def decide(rule, parsed, labels, allow, bar, first_pass_intent=None):
    """Return (route, reason). route is "self_serve" or "agent"."""
    if rule not in RULES:
        return "agent", "unknown_rule"
    if not is_valid(parsed, labels):
        return "agent", "invalid_output"
    if parsed["intent"] not in allow:
        return "agent", "intent_not_allowed"
    if rule == "A":
        return "self_serve", "allowed"
    if parsed["confidence"] < bar:
        return "agent", "below_bar"
    if parsed["runner_up"] not in allow:
        return "agent", "runner_up_not_allowed"
    if rule == "B":
        return "self_serve", "allowed"
    if first_pass_intent != parsed["intent"]:
        return "agent", "first_pass_disagrees"
    return "self_serve", "allowed"


def allowed_set(allowlist):
    """The intents an allow-list document marks self_serve."""
    return {i["intent"] for i in allowlist["intents"] if i["route"] == "self_serve"}


def locked_violations(allowlist):
    """Intents marked self_serve inside a locked group (card security, disputes and fraud)."""
    locked = {g["id"] for g in allowlist["groups"] if g["locked"]}
    return sorted(
        i["intent"]
        for i in allowlist["intents"]
        if i["route"] == "self_serve" and (i["group"] in locked or i.get("locked"))
    )
