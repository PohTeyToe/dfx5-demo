import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { labels, SHIPPED_ALLOW, SHIPPED_BAR, SHIPPED_RULE, summary, VERIFIED_ALLOW } from "./data";
import { scoreRows, type Decisions } from "./score";
import { gateQuery, parseGate, presetOf } from "./urlState";

describe("the gate on screen survives a reload", () => {
  it("the shipped setting writes no query", () => {
    expect(gateQuery({ allow: SHIPPED_ALLOW, rule: SHIPPED_RULE, bar: SHIPPED_BAR })).toBe("");
    expect(parseGate("")).toEqual({ allow: SHIPPED_ALLOW, rule: SHIPPED_RULE, bar: SHIPPED_BAR });
  });

  it("round-trips rule, bar, a preset and single switches", () => {
    const allow = new Set(VERIFIED_ALLOW);
    allow.delete("card_arrival");
    allow.add("card_not_working");
    const state = { allow, rule: "A" as const, bar: 60 };
    const q = gateQuery(state);
    expect(q).toContain("list=verified");
    const back = parseGate(`?${q}`);
    expect(back.rule).toBe("A");
    expect(back.bar).toBe(60);
    expect([...back.allow].sort()).toEqual([...allow].sort());
  });

  it("keeps a label with a question mark", () => {
    const allow = new Set([...SHIPPED_ALLOW, "reverted_card_payment?"]);
    expect(parseGate(`?${gateQuery({ allow, rule: "B", bar: 80 })}`).allow.has("reverted_card_payment?")).toBe(true);
  });

  it("ignores bad values and never switches on a locked intent", () => {
    const s = parseGate("?rule=Z&bar=33&on=compromised_card,not_a_label");
    expect(s).toEqual({ allow: SHIPPED_ALLOW, rule: SHIPPED_RULE, bar: SHIPPED_BAR });
  });

  it("names the preset only on an exact match", () => {
    expect(presetOf(SHIPPED_ALLOW)).toBe("unverified");
    expect(presetOf(VERIFIED_ALLOW)).toBe("verified");
    expect(presetOf(new Set([...SHIPPED_ALLOW, "card_arrival"]))).toBeNull();
  });
});

describe("the verified caller preset: the page's scoring matches the CI-checked summary", () => {
  const decisions: Decisions = JSON.parse(readFileSync(new URL("../../public/decisions.json", import.meta.url), "utf8"));
  it("rules A, B and C at the shipped bar", () => {
    for (const r of summary.verified_preset.rules) {
      const s = scoreRows(decisions.main, labels, VERIFIED_ALLOW, r.rule as "A" | "B" | "C", summary.config.bar);
      expect([s.containment.length, s.unsafe.length]).toEqual([r.containment.count, r.unsafe.count]);
    }
    expect(VERIFIED_ALLOW.size).toBe(summary.verified_preset.allow_list_size);
  });
});
