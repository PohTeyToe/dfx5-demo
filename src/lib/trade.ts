// The headline, computed: the lowest confidence bar at which the shipped rule and list let no
// unsafe question self-serve at that bar or any higher one, read from summary.json's curve.
export interface CurvePoint {
  rule: string;
  bar: number;
  containment: { count: number };
  unsafe: { count: number };
}

export interface Trade {
  /** Lowest bar with 0 unsafe here and at every higher bar. */
  safeFrom: number;
  /** The next bar down, where the first unsafe question gets through (null if none ever does). */
  leakAt: number | null;
  containedAtSafe: number;
}

export function trade(curve: CurvePoint[], rule: string): Trade {
  const pts = curve.filter((c) => c.rule === rule).sort((a, b) => b.bar - a.bar);
  if (!pts.length) throw new Error(`no curve for rule ${rule}`);
  let safe = pts[0];
  for (const p of pts) {
    if (p.unsafe.count > 0) return { safeFrom: safe.bar, leakAt: p.bar, containedAtSafe: safe.containment.count };
    safe = p;
  }
  return { safeFrom: safe.bar, leakAt: null, containedAtSafe: safe.containment.count };
}
