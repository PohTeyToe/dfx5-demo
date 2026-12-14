import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { canonical, sha256, verify, type Chain } from "./chain";

const load = (): Chain => JSON.parse(readFileSync(new URL("../../public/audit.json", import.meta.url), "utf8"));

describe("audit chain, checked the way the page checks it", () => {
  it("every hash written by Python matches the browser's canonical JSON", async () => {
    expect(await verify(load())).toEqual({ checked: 770, brokenAt: null, why: null });
  });

  it("flipping one route breaks the chain at that record", async () => {
    const c = load();
    const t = c.records.findIndex((r) => r.route === "agent");
    c.records[t].route = "self_serve";
    const v = await verify(c);
    expect(v.brokenAt).toBe(t);
    expect(v.why).toMatch(/stored hash/);
  });

  it("rewriting that record's hash moves the break to the next record", async () => {
    const c = load();
    const t = c.records.findIndex((r) => r.route === "agent");
    c.records[t].route = "self_serve";
    const { hash: _h, ...body } = c.records[t];
    void _h;
    c.records[t].hash = await sha256(canonical(body));
    const v = await verify(c);
    expect(v.brokenAt).toBe(t + 1);
    expect(v.why).toMatch(/prev_hash/);
  });
});
