// The gate on screen (allow-list, rule, bar) as a query string, so a reload or a shared link
// keeps it. Only the differences from the shipped setting are written.
import type { Rule } from "./gate";
import { isLocked, labels, PRESETS, SHIPPED_BAR, SHIPPED_RULE, type PresetId } from "./data";

export interface GateState {
  allow: ReadonlySet<string>;
  rule: Rule;
  bar: number;
}

const list = (v: string | null) => (v ? v.split(",").filter((i) => labels.has(i) && !isLocked(i)) : []);

export function parseGate(search: string): GateState {
  const q = new URLSearchParams(search);
  const r = q.get("rule");
  const rule: Rule = r === "A" || r === "B" || r === "C" ? r : SHIPPED_RULE;
  const b = Number(q.get("bar"));
  const bar = q.has("bar") && Number.isInteger(b) && b >= 0 && b <= 100 && b % 5 === 0 ? b : SHIPPED_BAR;
  const base = q.get("list") === "verified" ? PRESETS.verified : PRESETS.unverified;
  const allow = new Set(base);
  list(q.get("on")).forEach((i) => allow.add(i));
  list(q.get("off")).forEach((i) => allow.delete(i));
  return { allow, rule, bar };
}

export function gateQuery({ allow, rule, bar }: GateState): string {
  const diff = (id: PresetId) => {
    const base = PRESETS[id];
    return { id, on: [...allow].filter((i) => !base.has(i)).sort(), off: [...base].filter((i) => !allow.has(i)).sort() };
  };
  const [u, v] = [diff("unverified"), diff("verified")];
  const best = v.on.length + v.off.length < u.on.length + u.off.length ? v : u;
  const q = new URLSearchParams();
  if (best.id === "verified") q.set("list", "verified");
  if (best.on.length) q.set("on", best.on.join(","));
  if (best.off.length) q.set("off", best.off.join(","));
  if (rule !== SHIPPED_RULE) q.set("rule", rule);
  if (bar !== SHIPPED_BAR) q.set("bar", String(bar));
  return q.toString();
}

/** Which preset the allow-list matches exactly, if any. */
export function presetOf(allow: ReadonlySet<string>): PresetId | null {
  for (const id of Object.keys(PRESETS) as PresetId[]) {
    const p = PRESETS[id];
    if (p.size === allow.size && [...p].every((i) => allow.has(i))) return id;
  }
  return null;
}
