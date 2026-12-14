import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { verify, type Chain } from "./chain";
import { auditReducer, initialAudit } from "./auditState";

const load = (): Chain => JSON.parse(readFileSync(new URL("../../public/audit.json", import.meta.url), "utf8"));
const tampered = (c: Chain): Chain => {
  const t = c.records.findIndex((r) => r.route === "agent");
  return { ...c, records: c.records.map((r, i) => (i === t ? { ...r, route: "self_serve" } : r)) };
};

describe("Audit tab: a verify result always describes the chain on screen", () => {
  it("Verify, then Tamper while it runs: the tamper is refused and the verdict is for the clean chain", async () => {
    let s = initialAudit(load());
    s = auditReducer(s, { type: "verify-start" });
    const job = { version: s.version, run: verify(s.chain) };
    const before = s;
    s = auditReducer(s, { type: "edit", chain: tampered(s.chain), tampered: "route" });
    expect(s).toBe(before); // refused
    s = auditReducer(s, { type: "verify-done", version: job.version, verdict: await job.run });
    expect(s.tampered).toBe("none");
    expect(s.verdict).toEqual({ checked: 770, brokenAt: null, why: null });
    expect(await verify(s.chain)).toEqual(s.verdict);
  });

  it("a result computed for an older version is dropped", async () => {
    const clean = load();
    let s = initialAudit(clean);
    const stale = await verify(clean);
    s = auditReducer(s, { type: "edit", chain: tampered(clean), tampered: "route" });
    s = auditReducer(s, { type: "verify-done", version: 0, verdict: stale });
    expect(s.verdict).toBeNull();
    s = auditReducer(s, { type: "verify-start" });
    s = auditReducer(s, { type: "verify-done", version: s.version, verdict: await verify(s.chain) });
    expect(s.verdict?.brokenAt).not.toBeNull();
  });

  it("a second Verify while one runs is ignored", () => {
    let s = auditReducer(initialAudit(load()), { type: "verify-start" });
    expect(auditReducer(s, { type: "verify-start" })).toBe(s);
    s = auditReducer(s, { type: "verify-done", version: 0, verdict: { checked: 770, brokenAt: null, why: null } });
    expect(s.checking).toBeNull();
  });
});
