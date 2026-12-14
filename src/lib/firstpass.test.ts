import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildFirstPass, tokens, type FirstPassModel } from "./firstpass";
import { redact } from "./redact";

const read = (p: string) => JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url), "utf-8"));
const model = buildFirstPass(read("public/firstpass_model.json") as FirstPassModel);
const recorded: { id: string; intent: string; probability: number }[] = read("data/firstpass.json").predictions;
const sample: { id: string; text: string }[] = read("data/sample.json").items;
const mock: { id: string; redacted_text: string }[] = read("data/mock_cards.json").items;

describe("first pass in the browser", () => {
  it("tokenizes like scikit-learn's default pattern, with bigrams", () => {
    expect(tokens("I lost my card, a 2nd time!")).toEqual([
      "lost", "my", "card", "2nd", "time", "lost my", "my card", "card 2nd", "2nd time",
    ]);
  });

  it("names the recorded first pass's intent on all 810 saved questions", () => {
    const inputs = new Map<string, string>([
      ...sample.map((s) => [s.id, redact(s.text)] as const),
      ...mock.map((m) => [m.id, m.redacted_text] as const),
    ]);
    expect(recorded.length).toBe(810);
    let worst = 0;
    for (const r of recorded) {
      const [top] = model.rank(inputs.get(r.id)!);
      expect(top.intent, r.id).toBe(r.intent);
      worst = Math.max(worst, Math.abs(top.p - r.probability));
    }
    expect(worst).toBeLessThan(0.02);
  });

  it("ranks every intent once, probabilities summing to 1", () => {
    const ranked = model.rank("someone stole my card");
    expect(ranked).toHaveLength(77);
    expect(new Set(ranked.map((r) => r.intent)).size).toBe(77);
    expect(ranked.reduce((a, r) => a + r.p, 0)).toBeCloseTo(1, 6);
    expect(ranked[0].p).toBeGreaterThanOrEqual(ranked[1].p);
  });

  it("still returns a ranking for text with no known words", () => {
    expect(model.rank("zzzz qqqq")).toHaveLength(77);
    expect(model.rank("")).toHaveLength(77);
  });
});
