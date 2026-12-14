import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { askRecorded, askTyped, type GateSetting } from "./ask";
import { buildFirstPass } from "./firstpass";
import { scoreRows, type Row } from "./score";
import { trade } from "./trade";

const read = (p: string) => JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url), "utf-8"));
const fp = buildFirstPass(read("public/firstpass_model.json"));
const labels = new Set<string>(read("data/labels.json"));
const al = read("data/allowlist.json");
const allow = new Set<string>(al.intents.filter((i: { route: string }) => i.route === "self_serve").map((i: { intent: string }) => i.intent));
const rows: Row[] = read("public/decisions.json").main;
const summary = read("src/data/summary.json");
const g: GateSetting = { rule: "B", bar: 80, allow, labels };

describe("a typed question", () => {
  it("is masked before the first pass sees it, and a declined card goes to a person", () => {
    const a = askTyped("My card 4111 1111 1111 1111 got declined at the shop", fp, g);
    expect(a.heard).toBe("My card [PII] got declined at the shop");
    expect(a.parsed?.intent).toBe("declined_card_payment");
    expect(a.connect).toEqual({ route: "agent", intent: "declined_card_payment", rule: "B", reason: "intent_not_allowed" });
  });

  it("an allow-listed question the model is sure of goes to self-service", () => {
    const a = askTyped("Do you support Apple Pay?", fp, g);
    expect(a.route).toBe("self_serve");
    expect(a.parsed?.intent).toBe("apple_pay_or_google_pay");
  });

  it("a stolen card always goes to a person, whatever the bar", () => {
    for (const bar of [0, 50, 100]) expect(askTyped("I think my card was stolen", fp, { ...g, bar }).route).toBe("agent");
  });

  it("empty text goes to a person, like the Lambda", () => {
    expect(askTyped("   ", fp, g).connect).toEqual({ route: "agent", intent: "unknown", rule: "B", reason: "empty_utterance" });
  });

  it("rule C hands a typed question to a person: there is no Claude answer to be its second key", () => {
    expect(askTyped("Do you support Apple Pay?", fp, { ...g, rule: "C" }).connect).toEqual({
      route: "agent", intent: "apple_pay_or_google_pay", rule: "C", reason: "no_second_key",
    });
  });

  it("treats Python's whitespace as blank, as the Lambda's strip() does", () => {
    for (const t of ["\u0085", "\u001c\u3000", " \t\n"]) expect(askTyped(t, fp, g).reason).toBe("empty_utterance");
  });
});

describe("a recorded question", () => {
  it("returns the same STRING_MAP-safe intent the handler would", () => {
    for (const r of rows) {
      const a = askRecorded(r, g);
      if (a.parsed) expect(a.connect.intent).toMatch(/^[A-Za-z0-9_-]+$/);
    }
  });

  it("routes exactly as the scorer does, for every rule and bar", () => {
    for (const rule of ["A", "B", "C"] as const) {
      for (const bar of [0, 55, 60, 80]) {
        const s = scoreRows(rows, labels, allow, rule, bar);
        const served = new Set(rows.filter((r) => askRecorded(r, { ...g, rule, bar }).route === "self_serve").map((r) => r.id));
        expect([...served].sort()).toEqual([...s.containment].sort());
      }
    }
  });
});

describe("the headline", () => {
  it("is read from the curve, and matches a live re-score", () => {
    const t = trade(summary.curve, "B");
    expect(t.leakAt).not.toBeNull();
    expect(scoreRows(rows, labels, allow, "B", t.safeFrom).unsafe).toHaveLength(0);
    expect(scoreRows(rows, labels, allow, "B", t.leakAt!).unsafe.length).toBeGreaterThan(0);
    for (let bar = t.safeFrom; bar <= 100; bar += 5) expect(scoreRows(rows, labels, allow, "B", bar).unsafe).toHaveLength(0);
  });
});
