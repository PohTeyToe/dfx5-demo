import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { luhnHits, luhnOk, redact } from "./redact";

const read = (p: string) => JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url), "utf-8"));
const cases: [string, string][] = read("tests/redact_cases.json");
const mock: { text_with_card: string; redacted_text: string }[] = read("data/mock_cards.json").items;

describe("redact.ts, the twin of scripts/redact.py", () => {
  it("matches the Python on every shared case", () => {
    expect(cases.length).toBeGreaterThan(400);
    for (const [input, expected] of cases) expect(redact(input), JSON.stringify(input)).toBe(expected);
  });

  it("masks all 40 mock card questions exactly as the pipeline did", () => {
    for (const m of mock) {
      expect(luhnHits(m.text_with_card)).toBe(1);
      expect(redact(m.text_with_card)).toBe(m.redacted_text);
    }
  });

  it("leaves nothing card-like behind", () => {
    for (const [input] of cases) expect(luhnHits(redact(input))).toBe(0);
  });

  it("reads digits of every script for the Luhn scan, as the Python does", () => {
    const math = [..."4111111111111111"].map((d) => String.fromCodePoint(0x1d7d8 + Number(d))).join("");
    expect(luhnHits(math)).toBe(1);
  });

  it("checks Luhn", () => {
    expect(luhnOk("4111111111111111")).toBe(true);
    expect(luhnOk("4111111111111112")).toBe(false);
    expect(luhnOk("411111111111")).toBe(false);
  });
});
