// TypeScript twin of lambda/gate.py. Both run tests/gate_cases.json, so they cannot drift.
export type Route = "self_serve" | "agent";
export type Rule = "A" | "B" | "C";
export type Reason =
  | "allowed"
  | "unknown_rule"
  | "invalid_output"
  | "intent_not_allowed"
  | "below_bar"
  | "runner_up_not_allowed"
  | "first_pass_disagrees";

export interface Parsed {
  intent: string;
  confidence: number;
  runner_up: string;
  handoff_note: string;
}

export function isValid(p: unknown, labels: ReadonlySet<string>): p is Parsed {
  if (typeof p !== "object" || p === null || Array.isArray(p)) return false;
  const o = p as Record<string, unknown>;
  const c = o.confidence;
  return (
    typeof o.intent === "string" &&
    labels.has(o.intent) &&
    typeof o.runner_up === "string" &&
    labels.has(o.runner_up) &&
    // The frozen prompt asks for two different labels; a repeat would pass rule B's runner-up check for free.
    o.runner_up !== o.intent &&
    typeof c === "number" &&
    Number.isInteger(c) &&
    c >= 0 &&
    c <= 100 &&
    typeof o.handoff_note === "string"
  );
}

export function decide(
  rule: string,
  parsed: unknown,
  labels: ReadonlySet<string>,
  allow: ReadonlySet<string>,
  bar: number,
  firstPass: string | null,
): [Route, Reason] {
  if (rule !== "A" && rule !== "B" && rule !== "C") return ["agent", "unknown_rule"];
  if (!isValid(parsed, labels)) return ["agent", "invalid_output"];
  if (!allow.has(parsed.intent)) return ["agent", "intent_not_allowed"];
  if (rule === "A") return ["self_serve", "allowed"];
  if (parsed.confidence < bar) return ["agent", "below_bar"];
  if (!allow.has(parsed.runner_up)) return ["agent", "runner_up_not_allowed"];
  if (rule === "B") return ["self_serve", "allowed"];
  if (firstPass !== parsed.intent) return ["agent", "first_pass_disagrees"];
  return ["self_serve", "allowed"];
}

export const REASON_TEXT: Record<Reason, string> = {
  allowed: "passed every check",
  unknown_rule: "unknown rule, sent to an agent",
  invalid_output: "unreadable answer, sent to an agent",
  intent_not_allowed: "intent is not on the allow-list",
  below_bar: "confidence under the bar",
  runner_up_not_allowed: "runner-up is not on the allow-list",
  first_pass_disagrees: "first pass picked a different intent",
};
