import { useMemo } from "react";
import { allowlist, isLocked, labels, summary, VERIFIED_REASON, verifiedPreset } from "../lib/data";
import { decide } from "../lib/gate";
import { n, pct } from "../lib/format";
import type { Gate } from "../lib/useGate";
import Curve from "../components/Curve";
import Intent from "../components/Intent";

const N = summary.dataset.questions;

export default function AllowList({ g, onOpen }: { g: Gate; onOpen: (id: string | null) => void }) {
  // Per intent: how often Claude picked it, and what the gate did with those picks right now.
  const perIntent = useMemo(() => {
    const m = new Map<string, { picked: number; served: number; unsafe: number }>();
    for (const i of allowlist.intents) m.set(i.intent, { picked: 0, served: 0, unsafe: 0 });
    if (!g.decisions) return m;
    for (const r of g.decisions.main) {
      const p = r.parsed as { intent?: string } | null;
      const e = p?.intent ? m.get(p.intent) : undefined;
      if (!e) continue;
      e.picked++;
      const [route] = decide(g.rule, r.parsed, labels, g.allow, g.bar, r.fp.intent);
      if (route === "self_serve") {
        e.served++;
        if (!g.allow.has(r.label)) e.unsafe++;
      }
    }
    return m;
  }, [g.decisions, g.allow, g.rule, g.bar]);

  const firstUnsafeFor = (intent: string) =>
    g.current?.unsafe.find((id) => (g.byId.get(id)?.parsed as { intent?: string } | null)?.intent === intent) ?? null;

  return (
    <>
      <div className="prose">
        <h2>The allow-list</h2>
        <div className="badges">
          <span className="badge mock">Proposal</span>
          <span className="badge">Shipped list written before any model run, not changed after</span>
        </div>
        <p className="muted">
          <strong>Shipped, for a caller who hasn't been verified:</strong> {allowlist.rule} Card security and disputes
          and fraud are locked to an agent.
        </p>
        <p className="muted">
          <strong>Verified caller preset, added after review:</strong> {verifiedPreset.rule} It was written from that
          rule, intent by intent, before its numbers were computed.
        </p>
        <p className="muted small">My proposals for this demo, not any bank's policy.</p>
      </div>

      <div className="scroll-x">
        <table className="table presets">
          <caption className="tiny">Measured on the saved answers, bar {summary.config.bar} for rules B and C</caption>
          <thead>
            <tr>
              <th>Allow-list</th>
              <th className="n">Intents</th>
              <th className="n">Ceiling</th>
              {summary.rules.map((r) => (
                <th className="n" key={r.rule}>
                  Rule {r.rule}: contained, unsafe
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[
              { name: "Unverified caller (shipped)", size: summary.allow_list_size, ceiling: summary.ceiling.count, rules: summary.rules },
              { name: "Verified caller", size: summary.verified_preset.allow_list_size, ceiling: summary.verified_preset.ceiling.count, rules: summary.verified_preset.rules },
            ].map((p) => (
              <tr key={p.name}>
                <td>{p.name}</td>
                <td className="n">{p.size}</td>
                <td className="n">
                  {n(p.ceiling)} ({pct(p.ceiling, N)})
                </td>
                {p.rules.map((r) => (
                  <td className="n" key={r.rule}>
                    {n(r.containment.count)} ({pct(r.containment.count, N)}),{" "}
                    <span className={r.unsafe.count ? "hl-bad" : ""}>{n(r.unsafe.count)}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="prose">
        <p className="muted small">
          Neither list reaches your {summary.blueprint_target_pct}% target on this set. With every intent outside the
          locked groups on, the ceiling would be {n(summary.all_unlocked_ceiling.count)} (
          {pct(summary.all_unlocked_ceiling.count, N)}), but that would self-serve faults, declines and account changes.
        </p>
        <p className="muted small">
          Switch an intent on or off and every number on the page re-scores from the saved answers. "Picked" is how
          often Claude named that intent across the {n(summary.dataset.questions)} questions; "Self-served" and "Unsafe"
          follow your current rule and bar.
        </p>
      </div>

      <Curve g={g} />

      <div className="scroll-x">
        <table className="alist">
          <thead>
            <tr>
              <th style={{ width: 56 }}>
                <span className="sr-only">On</span>
              </th>
              <th>Intent</th>
              <th>Why</th>
              <th className="n">Picked</th>
              <th className="n">Self-served</th>
              <th className="n">Unsafe</th>
            </tr>
          </thead>
          <tbody>
            {allowlist.groups.map((grp) => {
              const items = allowlist.intents.filter((i) => i.group === grp.id);
              const on = items.filter((i) => g.allow.has(i.intent)).length;
              return [
                <tr className="group" key={grp.id}>
                  <td colSpan={6}>
                    {grp.name}{" "}
                    <span className="tiny num">
                      {on} of {items.length} on
                    </span>
                    {grp.locked && <span className="badge">Locked to agent</span>}
                  </td>
                </tr>,
                ...items.map((i) => {
                  const st = perIntent.get(i.intent)!;
                  const isOn = g.allow.has(i.intent);
                  const locked = isLocked(i.intent);
                  const first = st.unsafe ? firstUnsafeFor(i.intent) : null;
                  return (
                    <tr key={i.intent} className={`row ${isOn ? "on" : ""}`}>
                      <td className="sw">
                        <button
                          className="switch"
                          role="switch"
                          aria-checked={isOn}
                          aria-label={`Self-serve ${i.intent}`}
                          disabled={locked}
                          title={locked ? "Locked: this group always goes to an agent" : undefined}
                          onClick={() => g.toggle(i.intent)}
                        />
                      </td>
                      <td className="intent">
                        <Intent name={i.intent} />
                      </td>
                      <td className="reason">
                        {isOn && VERIFIED_REASON.has(i.intent) ? (
                          <>
                            <span className="tiny">Verified caller:</span> {VERIFIED_REASON.get(i.intent)}
                          </>
                        ) : (
                          i.reason
                        )}
                      </td>
                      <td className="n" data-label="Picked">
                        {g.decisions ? st.picked : ""}
                      </td>
                      <td className="n" data-label="Self-served">
                        {g.decisions ? st.served ? st.served : <span className="zero">0</span> : ""}
                      </td>
                      <td className={`n ${st.unsafe ? "bad" : ""}`} data-label="Unsafe">
                        {!g.decisions ? (
                          ""
                        ) : st.unsafe ? (
                          <button className="linkish-bad" onClick={() => onOpen(first)}>
                            {st.unsafe}
                          </button>
                        ) : (
                          <span className="zero">0</span>
                        )}
                      </td>
                    </tr>
                  );
                }),
              ];
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
