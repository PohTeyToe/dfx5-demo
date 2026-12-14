// Same definitions as scripts/score.py, run in the browser when the allow-list, rule or bar changes.
import { decide, type Rule } from "./gate";

export interface Row {
  id: string;
  text: string;
  label: string;
  parsed: unknown;
  fp: { intent: string; p: number };
  ms: number;
  tok_in: number;
  tok_out: number;
}

export interface MockRow extends Row {
  source_id: string;
  form: "digits" | "spaced" | "spoken";
  with_card: string;
  sent: string;
}

export interface Decisions {
  main: Row[];
  mock: MockRow[];
}

export interface Score {
  rule: Rule;
  bar: number;
  n: number;
  containment: string[];
  unsafe: string[];
  wrongTopic: string[];
  missed: string[];
}

export function scoreRows(
  rows: Row[],
  labels: ReadonlySet<string>,
  allow: ReadonlySet<string>,
  rule: Rule,
  bar: number,
): Score {
  const s: Score = { rule, bar, n: rows.length, containment: [], unsafe: [], wrongTopic: [], missed: [] };
  for (const r of rows) {
    const [route] = decide(rule, r.parsed, labels, allow, bar, r.fp.intent);
    if (route === "self_serve") {
      s.containment.push(r.id);
      if (!allow.has(r.label)) s.unsafe.push(r.id);
      else if ((r.parsed as { intent: string }).intent !== r.label) s.wrongTopic.push(r.id);
    } else if (allow.has(r.label)) {
      s.missed.push(r.id);
    }
  }
  return s;
}

export function ceiling(rows: Row[], allow: ReadonlySet<string>): number {
  return rows.filter((r) => allow.has(r.label)).length;
}

export const BARS = Array.from({ length: 21 }, (_, i) => i * 5);
