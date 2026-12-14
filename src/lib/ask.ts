// One question through the gate, the way lambda/handler.py does it: redact, name the intent,
// decide, return the STRING_MAP fields a Connect flow reads. A typed question is named by the
// first pass in this browser; a question from the 770 uses Claude's recorded answer.
import { decide, isValid, type Parsed, type Reason, type Route, type Rule } from "./gate";
import type { FirstPass } from "./firstpass";
import { isBlank, redact } from "./redact";
import type { Row } from "./score";

export interface Asked {
  source: "typed" | "recorded";
  /** What the model saw: the question after card numbers are masked. */
  heard: string;
  parsed: Parsed | null;
  /** A typed question's runner-up probability, 0 to 100, so a near-zero second guess is visible. */
  runnerUpSure?: number;
  rule: Rule;
  route: Route;
  reason: Reason | "empty_utterance" | "no_second_key";
  /** The fields lambda/handler.py returns to the flow in STRING_MAP mode, minus audit_id. */
  connect: { route: Route; intent: string; rule: Rule; reason: string };
  row?: Row;
}

export interface GateSetting {
  rule: Rule;
  bar: number;
  allow: ReadonlySet<string>;
  labels: ReadonlySet<string>;
}

/** lambda/handler.py's string_map_safe: Connect's STRING_MAP takes letters, digits, _ and - only. */
export const stringMapSafe = (v: string) => v.replace(/[^A-Za-z0-9_-]/g, "") || "none";

function finish(source: Asked["source"], heard: string, parsed: Parsed | null, rule: Rule, g: GateSetting, firstPass: string | null, row?: Row): Asked {
  const decided = isBlank(heard)
    ? (["agent", "empty_utterance"] as const)
    : source === "typed" && rule === "C"
      ? (["agent", "no_second_key"] as const) // rule C needs Claude's answer as its second key; none here, so fail closed
      : decide(rule, parsed, g.labels, g.allow, g.bar, firstPass);
  const [route, reason] = decided;
  const valid = isValid(parsed, g.labels);
  return {
    source,
    heard,
    parsed: valid ? parsed : null,
    rule,
    route,
    reason,
    connect: { route, intent: valid ? stringMapSafe(parsed!.intent) : "unknown", rule, reason },
    row,
  };
}

/** A visitor's own words. The first pass's top two intents stand in for intent and runner-up. */
export function askTyped(text: string, fp: FirstPass, g: GateSetting): Asked {
  const heard = redact(text);
  const rule = g.rule;
  if (isBlank(heard)) return finish("typed", heard, null, rule, g, null);
  const [top, second] = fp.rank(heard);
  const parsed: Parsed = {
    intent: top.intent,
    confidence: Math.round(top.p * 100),
    runner_up: second.intent,
    handoff_note: "",
  };
  return { ...finish("typed", heard, parsed, rule, g, top.intent), runnerUpSure: Math.round(second.p * 100) };
}

/** One of the 770: Claude's recorded answer, gated live. */
export function askRecorded(row: Row, g: GateSetting): Asked {
  return finish("recorded", redact(row.text), row.parsed as Parsed, g.rule, g, row.fp.intent, row);
}
