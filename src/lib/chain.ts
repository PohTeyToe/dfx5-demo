// Re-checks the audit chain written by scripts/audit.py, with Web Crypto in the browser.
export interface AuditRecord {
  seq: number;
  id: string;
  route: string;
  reason: string;
  prev_hash: string;
  hash: string;
  [k: string]: unknown;
}

export interface Chain {
  note: string;
  genesis: string;
  rule: string;
  bar: number;
  head: string;
  records: AuditRecord[];
}

/** Same bytes as Python json.dumps(sort_keys=True, ensure_ascii=False, separators=(",", ":")). */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface Verdict {
  checked: number;
  brokenAt: number | null;
  why: string | null;
}

/** Recompute every hash and link. Stops at the first record that does not match. */
export async function verify(chain: Chain): Promise<Verdict> {
  let prev = chain.genesis;
  for (const rec of chain.records) {
    if (rec.prev_hash !== prev) {
      return { checked: rec.seq, brokenAt: rec.seq, why: "its prev_hash does not match the record before it" };
    }
    const { hash, ...body } = rec;
    const h = await sha256(canonical(body));
    if (h !== hash) {
      return { checked: rec.seq, brokenAt: rec.seq, why: "its contents no longer match its stored hash" };
    }
    prev = hash;
  }
  if (prev !== chain.head) return { checked: chain.records.length, brokenAt: null, why: "head hash does not match" };
  return { checked: chain.records.length, brokenAt: null, why: null };
}
