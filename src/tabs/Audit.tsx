import { useEffect, useReducer, useState } from "react";
import { summary } from "../lib/data";
import { n } from "../lib/format";
import { canonical, sha256, verify, type Chain } from "../lib/chain";
import Intent from "../components/Intent";
import { auditReducer, initialAudit, type AuditState } from "../lib/auditState";

const clone = (c: Chain): Chain => ({ ...c, records: c.records.map((r) => ({ ...r })) });

// The record to tamper with: the first call rule A wrongly self-served, which the shipped gate sent to an agent.
function target(c: Chain) {
  const ids = new Set(summary.rules[0].unsafe.ids);
  return (c.records.find((r) => ids.has(r.id) && r.route === "agent") ?? c.records.find((r) => r.route === "agent"))!.seq;
}

export default function Audit() {
  const [original, setOriginal] = useState<Chain | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/audit.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((c: Chain) => setOriginal(c))
      .catch((e: Error) => setError(e.message));
  }, []);

  const r = summary.replay;

  return (
    <>
      <div className="prose">
        <h2>Reproduce it, or catch the edit</h2>
        <p>
          Your blueprint: "Auditors don't reject AI. They reject AI they can't reproduce." Two checks here. First, ask
          the same questions again and compare. Second, keep one record per decision in a hash chain, so an edit shows.
        </p>
      </div>

      <h3>Replay</h3>
      <div className="vs">
        <div>
          <p className="label tiny">Same intent on replay</p>
          <div className="big">
            {n(r.same_intent)}
            <small>of {n(r.compared)}</small>
          </div>
        </div>
        <div>
          <p className="label tiny">Same route, rule {summary.config.rule} bar {summary.config.bar}</p>
          <div className="big">
            {n(r.same_route)}
            <small>of {n(r.compared)}</small>
          </div>
        </div>
        <div>
          <p className="label tiny">Prompt SHA-256 (frozen)</p>
          <div className="mono small" style={{ wordBreak: "break-all", marginTop: 6 }}>
            {summary.recorded_run.prompt_sha256}
          </div>
        </div>
      </div>
      <div className="prose">
        <p className="small">
          {n(r.compared)} questions, two per intent, sent again with the same frozen prompt and model. The intent never
          changed. The route changed {n(r.route_changed.length)} times, all at the edge of the gate:
        </p>
        <div className="scroll-x">
          <table className="table">
            <thead>
              <tr>
                <th>Question</th>
                <th>First run</th>
                <th>Replay</th>
              </tr>
            </thead>
            <tbody>
              {r.route_changed.map((x) => (
                <tr key={x.id}>
                  <td>
                    "{x.text}" <Intent name={x.intent} className="tiny" />
                  </td>
                  <td>
                    confidence {x.first.confidence}, runner-up <Intent name={x.first.runner_up} />:{" "}
                    <strong>{x.first.route === "self_serve" ? "self-serve" : "agent"}</strong>
                  </td>
                  <td>
                    confidence {x.replay.confidence}, runner-up <Intent name={x.replay.runner_up} />:{" "}
                    <strong>{x.replay.route === "self_serve" ? "self-serve" : "agent"}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted">
          So the model is stable on what the caller wants, but a confidence near the bar can flip the route between runs.
          The audit record keeps the exact answer used, which is what makes the decision reproducible after the fact.
        </p>
      </div>

      <h3>Hash chain</h3>
      <div className="badges">
        <span className="badge mock">Stands in for S3 Object Lock</span>
        <span className="badge">This is not a compliance control</span>
      </div>
      <p className="prose small">
        One record per decision at the shipped gate: id, redacted question, prompt SHA-256, model, session id, raw
        response, parsed output, first pass output, rule and reason, route, the previous record's hash and its own hash
        (SHA-256 over canonical JSON). "Verify chain" recomputes every hash in your browser.
      </p>

      {error && <p className="verdict broken">Could not load the audit file: {error}</p>}
      {!original && !error && <div className="skeleton" />}
      {original && <ChainCheck original={original} />}
    </>
  );
}

function ChainCheck({ original }: { original: Chain }) {
  const t = target(original);
  const [s, dispatch] = useReducer(auditReducer, original, (c): AuditState => initialAudit(clone(c)));
  const [seq, setSeq] = useState(t);
  const [jump, setJump] = useState("");
  const [jumpError, setJumpError] = useState<string | null>(null);
  const { chain, verdict, tampered } = s;
  const busy = s.checking !== null;
  const last = chain.records.length - 1;

  function run() {
    const version = s.version;
    dispatch({ type: "verify-start" });
    verify(chain).then((v) => {
      dispatch({ type: "verify-done", version, verdict: v });
      if (v.brokenAt !== null) setSeq(v.brokenAt);
    });
  }

  function tamper() {
    const c = clone(chain);
    c.records[t] = { ...c.records[t], route: "self_serve", reason: "allowed" };
    dispatch({ type: "edit", chain: c, tampered: "route" });
    setSeq(t);
  }

  async function rehash() {
    const c = clone(chain);
    const { hash: _old, ...body } = c.records[t];
    void _old;
    c.records[t] = { ...c.records[t], hash: await sha256(canonical(body)) };
    dispatch({ type: "edit", chain: c, tampered: "rehashed" });
  }

  function restore() {
    dispatch({ type: "edit", chain: clone(original), tampered: "none" });
    setSeq(t);
  }

  function go(q: string) {
    const key = q.trim().toLowerCase();
    const hit = chain.records.find((x) => x.id.toLowerCase() === key || String(x.seq) === key);
    if (hit) {
      setSeq(hit.seq);
      setJumpError(null);
    } else {
      setJumpError(
        key === ""
          ? `Type an id such as ${chain.records[t].id} or a number from 0 to ${last}.`
          : `No record "${q.trim()}". Use an id such as ${chain.records[t].id} or a number from 0 to ${last}.`,
      );
    }
  }

  const rec = chain.records[seq];
  return (
    <>
      <div className="chainbar">
        <button className="btn primary" onClick={run} disabled={busy}>
          {busy ? "Checking..." : "Verify chain"}
        </button>
        <button className="btn" onClick={tamper} disabled={busy || tampered !== "none"}>
          Tamper: flip one route to self-serve
        </button>
        <button className="btn" onClick={rehash} disabled={busy || tampered !== "route"}>
          Also rewrite that record's hash
        </button>
        <button className="btn" onClick={restore} disabled={busy || tampered === "none"}>
          Restore
        </button>
      </div>
      {tampered !== "none" && !verdict && !busy && (
        <p className="small muted">
          Record {t} (<code>{chain.records[t].id}</code>) now says <code>self_serve</code>.{" "}
          {tampered === "rehashed"
            ? "Its own hash was rewritten to match, so the break should move to the next record."
            : "Press Verify chain."}
        </p>
      )}
      {verdict && (
        <p className={`verdict ${verdict.brokenAt === null && !verdict.why ? "ok" : "broken"}`} role="status">
          {verdict.brokenAt === null && !verdict.why
            ? `All ${n(verdict.checked)} records verified. Head ${chain.head.slice(0, 16)}...`
            : verdict.brokenAt !== null
              ? `Chain breaks at record ${verdict.brokenAt} (${chain.records[verdict.brokenAt].id}): ${verdict.why}. ${n(verdict.checked)} records before it check out.`
              : verdict.why}
        </p>
      )}
      {tampered === "rehashed" && verdict && (
        <p className="small muted prose">
          Someone who can rewrite every later record can rebuild the whole chain. That is why this only stands in for
          write-once storage such as S3 Object Lock, where nobody can rewrite the file at all.
        </p>
      )}

      <div className="recnav">
        <button className="btn" onClick={() => setSeq(Math.max(0, seq - 1))} disabled={seq === 0}>
          Previous
        </button>
        <span className="num">
          Record {seq} <span className="tiny">(numbered 0 to {n(last)})</span>
        </span>
        <button className="btn" onClick={() => setSeq(Math.min(last, seq + 1))} disabled={seq === last}>
          Next
        </button>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            go(jump);
          }}
        >
          <input
            aria-label="Go to record by id or number"
            aria-invalid={jumpError ? true : undefined}
            aria-describedby={jumpError ? "jump-error" : undefined}
            placeholder={`${chain.records[t].id} or 52`}
            value={jump}
            onChange={(e) => {
              setJump(e.target.value);
              setJumpError(null);
            }}
          />{" "}
          <button className="btn" type="submit">
            Go
          </button>
        </form>
      </div>
      {jumpError && (
        <p className="small bad-text" id="jump-error" role="alert">
          {jumpError}
        </p>
      )}
      <pre className="code wrap-lines" aria-label={`Audit record ${seq}`}>
        {JSON.stringify(rec, null, 1)}
      </pre>
    </>
  );
}
