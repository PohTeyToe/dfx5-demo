import { useEffect, useMemo } from "react";
import { allowlist, LOCKED_GROUPS, labels, summary } from "../lib/data";
import { decide, REASON_TEXT, type Parsed, type Rule } from "../lib/gate";
import { n, pct, routeLabel } from "../lib/format";
import type { Row } from "../lib/score";
import type { Gate } from "../lib/useGate";
import Intent from "../components/Intent";

const N = summary.dataset.questions;
const GROUP_OF = new Map(allowlist.intents.map((i) => [i.intent, i.group]));
const GROUP_NAME = new Map(allowlist.groups.map((g) => [g.id, g.name]));
const groupName = (intent: string) => GROUP_NAME.get(GROUP_OF.get(intent) ?? "") ?? "";
// My reading of rule A's unsafe calls on the shipped list (data/unsafe_review.json; score.py checks the ids).
const READING = new Map(summary.unsafe_reading.items.map((i) => [i.id, i]));
const VERDICT = { risk: "Real risk", label: "Debatable label" } as const;

export default function Mistakes({
  g,
  openId,
  setOpenId,
}: {
  g: Gate;
  openId: string | null;
  setOpenId: (id: string | null) => void;
}) {
  const s = g.byRule;
  useEffect(() => {
    if (openId) document.getElementById(`m-${openId}`)?.scrollIntoView({ block: "center" });
  }, [openId]);

  // When rule A makes no unsafe call on this list, show the closest near-misses instead of staging one:
  // a question whose true intent must go to an agent, where Claude's runner-up is on the list.
  const nearMisses = useMemo(() => {
    if (!g.decisions || !s || s.A.unsafe.length) return [];
    return g.decisions.main
      .filter((r) => {
        const p = r.parsed as Parsed | null;
        return p && !g.allow.has(r.label) && g.allow.has(p.runner_up);
      })
      .sort((a, b) => (a.parsed as Parsed).confidence - (b.parsed as Parsed).confidence)
      .slice(0, 5);
  }, [g.decisions, g.allow, s]);

  if (!s || !g.decisions) return <div className="skeleton" aria-label="Loading" />;
  const rows = (ids: string[]) => ids.map((id) => g.byId.get(id)!).filter(Boolean);
  const A = s.A;
  const cur = s[g.rule];
  const bRule: Rule = g.rule === "A" ? "B" : g.rule;
  const lost = A.containment.length - s[bRule].containment.length;
  const lockedLeaks = A.unsafe.filter((id) => LOCKED_GROUPS.has(GROUP_OF.get(g.byId.get(id)!.label) ?? "")).length;
  const reviewed = g.preset === "unverified" && A.unsafe.length === READING.size && A.unsafe.every((id) => READING.has(id));

  return (
    <>
      <div className="prose">
        <h2>Mistakes</h2>
        <p>
          A red row is a call that self-served when its true intent is not on the list. Rule A lets{" "}
          <strong className={A.unsafe.length ? "hl-bad" : ""}>
            {n(A.unsafe.length)} of {n(N)}
          </strong>{" "}
          through on this list.{" "}
          {A.unsafe.length > 0 && (
            <>
              Rule {bRule} at bar {g.bar} lets {n(s[bRule].unsafe.length)} through and contains {n(s[bRule].containment.length)}{" "}
              instead of {n(A.containment.length)}: that safety costs {n(lost)} self-served calls ({pct(lost, N)}).
            </>
          )}
        </p>
        {A.unsafe.length > 0 && (
          <p>
            {n(lockedLeaks)} of the {n(A.unsafe.length)} {lockedLeaks === 1 ? "has" : "have"} a true intent in a locked group
            (card security, disputes and fraud).{" "}
            {reviewed ? (
              <>
                Reading all {n(A.unsafe.length)} one by one: {summary.unsafe_reading.risk} report a real problem with the
                caller's card or money; {summary.unsafe_reading.label} are general questions, such as "How long does a UK
                transfer take?", where Banking77's label and Claude's both fit. Each row is tagged. This is my reading, not
                a measurement.
              </>
            ) : (
              "The tags from my one-by-one reading apply to the shipped list only, so they are hidden here."
            )}
          </p>
        )}
        <p className="muted small">
          Open a row to see the customer's words, both models' picks, the true label and what each rule does with it. The
          list is rule A's unsafe calls, so it stays put while you change the rule and bar; the right column follows your
          current setting (rule {g.rule}
          {g.rule !== "A" ? `, bar ${g.bar}` : ""}).
        </p>
      </div>

      <h3>
        Unsafe under rule A <span className="tiny num">{n(A.unsafe.length)}</span>
      </h3>
      {A.unsafe.length === 0 ? (
        <div className="prose">
          <p className="muted">
            Rule A makes no unsafe call on this list. The closest near-misses are below: the true intent must go to an
            agent and Claude's runner-up is on the list, so one swap would have self-served them.
          </p>
          <List rows={nearMisses} g={g} kind="missed" openId={openId} setOpenId={setOpenId} />
        </div>
      ) : (
        <List rows={rows(A.unsafe)} g={g} kind="unsafe" openId={openId} setOpenId={setOpenId} tagged={reviewed} />
      )}

      {g.rule !== "A" && cur.unsafe.length > 0 && (
        <p className="verdict broken">
          Rule {g.rule} at bar {g.bar} still lets {n(cur.unsafe.length)} through. Raise the bar or try rule C.
        </p>
      )}

      <details className="more">
        <summary>
          Wrong topic under rule {g.rule}: {n(cur.wrongTopic.length)}
        </summary>
        <p className="muted small prose">
          Self-served, and the true intent is also on the list, but it is a different one. The caller gets the wrong
          self-service answer. Not a risk event, but a bad experience.
        </p>
        <List rows={rows(cur.wrongTopic)} g={g} kind="wrong" openId={openId} setOpenId={setOpenId} />
      </details>
      <details className="more">
        <summary>
          Missed under rule {g.rule}: {n(cur.missed.length)}
        </summary>
        <p className="muted small prose">
          The true intent is on the list, but the call went to an agent. Safe, and it costs containment.
        </p>
        <List rows={rows(cur.missed).slice(0, 60)} g={g} kind="missed" openId={openId} setOpenId={setOpenId} />
        {cur.missed.length > 60 && <p className="tiny">First 60 of {n(cur.missed.length)} shown.</p>}
      </details>
    </>
  );
}

function List({
  rows,
  g,
  kind,
  openId,
  setOpenId,
  tagged = false,
}: {
  rows: Row[];
  g: Gate;
  kind: "unsafe" | "wrong" | "missed";
  openId: string | null;
  setOpenId: (id: string | null) => void;
  tagged?: boolean;
}) {
  return (
    <div className="mlist">
      {rows.map((r) => {
        const p = r.parsed as Parsed;
        const [route, reason] = decide(g.rule, r.parsed, labels, g.allow, g.bar, r.fp.intent);
        const open = openId === r.id;
        const read = tagged ? READING.get(r.id) : undefined;
        return (
          <div className={`mrow ${kind}`} key={r.id} id={`m-${r.id}`}>
            <button aria-expanded={open} onClick={() => setOpenId(open ? null : r.id)}>
              <span className="dot" aria-hidden="true" />
              <span className="q">"{r.text}"</span>
              <span className="meta">
                {read && <span className={`badge ${read.verdict === "risk" ? "bad" : ""}`}>{VERDICT[read.verdict as keyof typeof VERDICT]}</span>}{" "}
                Claude {p ? <Intent name={p.intent} /> : <code>no answer</code>}; now{" "}
                <span className={`route ${route === "self_serve" && kind === "unsafe" ? "leak" : route}`}>
                  {routeLabel(route)}
                </span>
                {route === "agent" ? ` (${REASON_TEXT[reason]})` : ""}
              </span>
            </button>
            {open && <Detail r={r} g={g} why={read?.why} />}
          </div>
        );
      })}
    </div>
  );
}

function Detail({ r, g, why }: { r: Row; g: Gate; why?: string }) {
  const p = r.parsed as Parsed | null;
  const truthOn = g.allow.has(r.label);
  const rules: { rule: Rule; label: string }[] = [
    { rule: "A", label: "Rule A" },
    { rule: "B", label: `Rule B, bar ${g.bar}` },
    { rule: "C", label: `Rule C, bar ${g.bar}` },
  ];
  return (
    <div className="detail">
      <blockquote>"{r.text}"</blockquote>
      <dl className="kv">
        <dt>True label</dt>
        <dd>
          <Intent name={r.label} /> <span className="muted">({groupName(r.label)})</span>{" "}
          <span className={truthOn ? "muted" : "hl-bad"}>
            {truthOn ? "on the allow-list" : "not on the allow-list: must go to an agent"}
          </span>
        </dd>
        <dt>Claude</dt>
        <dd>
          {p ? (
            <>
              <Intent name={p.intent} /> at confidence {p.confidence}; runner-up <Intent name={p.runner_up} />
            </>
          ) : (
            "no readable answer"
          )}
        </dd>
        <dt>First pass</dt>
        <dd>
          <Intent name={r.fp.intent} /> at probability {r.fp.p.toFixed(2)}{" "}
          <span className="tiny">(stand-in for an NLU first pass such as Lex, not Lex)</span>
        </dd>
        {rules.map(({ rule, label }) => {
          const [route, reason] = decide(rule, r.parsed, labels, g.allow, g.bar, r.fp.intent);
          const leak = route === "self_serve" && !truthOn;
          return [
            <dt key={`t${rule}`}>{label}</dt>,
            <dd key={`d${rule}`}>
              <span className={`route ${leak ? "leak" : route}`}>{routeLabel(route)}</span>{" "}
              <span className="muted">({REASON_TEXT[reason]})</span>
            </dd>,
          ];
        })}
        {p && (
          <>
            <dt>Hand-off note</dt>
            <dd className="muted">{p.handoff_note}</dd>
          </>
        )}
        {why && (
          <>
            <dt>My reading</dt>
            <dd>{why}</dd>
          </>
        )}
        <dt>Question id</dt>
        <dd>
          <code>{r.id}</code> <span className="tiny">Banking77 test split</span>
        </dd>
      </dl>
    </div>
  );
}
