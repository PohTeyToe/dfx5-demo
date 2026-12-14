// State for the Audit tab's chain demo. Every edit to the chain bumps a version, and a verify result
// is applied only if it was computed for the version still on screen. Edits are refused while a
// verify is running, so "All records verified" can never describe a chain it did not check.
import type { Chain, Verdict } from "./chain";

export type Tamper = "none" | "route" | "rehashed";

export interface AuditState {
  chain: Chain;
  version: number;
  tampered: Tamper;
  verdict: Verdict | null;
  /** The version being verified right now, or null. */
  checking: number | null;
}

export type AuditAction =
  | { type: "verify-start" }
  | { type: "verify-done"; version: number; verdict: Verdict }
  | { type: "edit"; chain: Chain; tampered: Tamper };

export const initialAudit = (chain: Chain): AuditState => ({
  chain,
  version: 0,
  tampered: "none",
  verdict: null,
  checking: null,
});

export function auditReducer(s: AuditState, a: AuditAction): AuditState {
  switch (a.type) {
    case "verify-start":
      return s.checking === null ? { ...s, checking: s.version, verdict: null } : s;
    case "verify-done":
      if (a.version !== s.version) return s.checking === a.version ? { ...s, checking: null } : s;
      return { ...s, verdict: a.verdict, checking: null };
    case "edit":
      if (s.checking !== null) return s;
      return { chain: a.chain, version: s.version + 1, tampered: a.tampered, verdict: null, checking: null };
  }
}
