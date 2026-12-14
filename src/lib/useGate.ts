import { useCallback, useEffect, useMemo, useState } from "react";
import type { Rule } from "./gate";
import { isLocked, labels, loadDecisions, PRESETS, SHIPPED_ALLOW, SHIPPED_BAR, SHIPPED_RULE, type PresetId } from "./data";
import { ceiling, scoreRows, type Decisions, type Row, type Score } from "./score";
import { gateQuery, parseGate, presetOf } from "./urlState";

export interface Gate {
  allow: ReadonlySet<string>;
  rule: Rule;
  bar: number;
  /** The preset the allow-list matches exactly, or null after a manual switch. */
  preset: PresetId | null;
  edited: boolean;
  decisions: Decisions | null;
  error: string | null;
  byId: Map<string, Row>;
  current: Score | null;
  byRule: Record<Rule, Score> | null;
  ceilingCount: number | null;
  toggle: (intent: string) => void;
  setRule: (r: Rule) => void;
  setBar: (b: number) => void;
  applyPreset: (p: PresetId) => void;
  reset: () => void;
}

/** syncUrl false while the opening sweep moves the bar, so the address bar only holds what the visitor set. */
export function useGate(syncUrl = true): Gate {
  const [initial] = useState(() => parseGate(window.location.search));
  const [allow, setAllow] = useState<ReadonlySet<string>>(initial.allow);
  const [rule, setRule] = useState<Rule>(initial.rule);
  const [bar, setBar] = useState<number>(initial.bar);
  const [decisions, setDecisions] = useState<Decisions | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadDecisions().then(setDecisions, (e: Error) => setError(e.message));
  }, []);

  // Keep the setting in the address bar, so a reload or a shared link shows the same gate.
  useEffect(() => {
    if (!syncUrl) return;
    const q = gateQuery({ allow, rule, bar });
    const url = `${window.location.pathname}${q ? `?${q}` : ""}${window.location.hash}`;
    if (url !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      history.replaceState(null, "", url);
    }
  }, [allow, rule, bar, syncUrl]);

  // Back and Forward move between entries whose query strings differ; show the gate each one holds.
  useEffect(() => {
    const on = () => {
      const s = parseGate(window.location.search);
      setAllow(s.allow);
      setRule(s.rule);
      setBar(s.bar);
    };
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);

  const toggle = useCallback((intent: string) => {
    if (isLocked(intent)) return;
    setAllow((prev) => {
      const next = new Set(prev);
      if (next.has(intent)) next.delete(intent);
      else next.add(intent);
      return next;
    });
  }, []);

  const applyPreset = useCallback((p: PresetId) => setAllow(PRESETS[p]), []);

  const reset = useCallback(() => {
    setAllow(SHIPPED_ALLOW);
    setRule(SHIPPED_RULE);
    setBar(SHIPPED_BAR);
  }, []);

  const byId = useMemo(() => {
    const m = new Map<string, Row>();
    decisions?.main.forEach((r) => m.set(r.id, r));
    return m;
  }, [decisions]);

  const byRule = useMemo(() => {
    if (!decisions) return null;
    const s = (r: Rule) => scoreRows(decisions.main, labels, allow, r, bar);
    return { A: s("A"), B: s("B"), C: s("C") };
  }, [decisions, allow, bar]);

  const preset = presetOf(allow);
  const edited = preset !== "unverified" || rule !== SHIPPED_RULE || bar !== SHIPPED_BAR;

  return {
    allow,
    rule,
    bar,
    preset,
    edited,
    decisions,
    error,
    byId,
    current: byRule ? byRule[rule] : null,
    byRule,
    ceilingCount: decisions ? ceiling(decisions.main, allow) : null,
    toggle,
    setRule,
    setBar,
    applyPreset,
    reset,
  };
}
