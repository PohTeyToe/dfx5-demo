import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decide } from "./gate";
import { BARS, scoreRows, type Decisions } from "./score";
import cases from "../../tests/gate_cases.json";
import summary from "../data/summary.json";
import allowlist from "../../data/allowlist.json";
import labelsJson from "../../data/labels.json";

describe("shared gate cases (same file as tests/test_gate.py)", () => {
  const labels = new Set(cases.labels);
  const allow = new Set(cases.allow);
  for (const c of cases.cases) {
    it(c.name, () => {
      expect(decide(c.rule, c.parsed, labels, allow, c.bar, c.first_pass)).toEqual([c.route, c.reason]);
    });
  }
});

describe("the page's live scoring lands on the CI-checked summary", () => {
  const decisions: Decisions = JSON.parse(readFileSync(new URL("../../public/decisions.json", import.meta.url), "utf8"));
  const labels = new Set(labelsJson);
  const allow = new Set(allowlist.intents.filter((i) => i.route === "self_serve").map((i) => i.intent));

  it("rules A, B and C at the shipped bar", () => {
    for (const r of summary.rules) {
      const s = scoreRows(decisions.main, labels, allow, r.rule as "A" | "B" | "C", summary.config.bar);
      expect(s.containment.length).toBe(r.containment.count);
      expect(s.unsafe).toEqual(r.unsafe.ids);
      expect(s.wrongTopic).toEqual(r.wrong_topic.ids);
      expect(s.missed).toEqual(r.missed.ids);
    }
  });

  it("every point on the curve", () => {
    for (const c of summary.curve) {
      const s = scoreRows(decisions.main, labels, allow, c.rule as "B" | "C", c.bar as number);
      expect([s.containment.length, s.unsafe.length, s.missed.length]).toEqual([
        c.containment.count,
        c.unsafe.count,
        c.missed.count,
      ]);
    }
    expect(BARS.length * 2).toBe(summary.curve.length);
  });
});
