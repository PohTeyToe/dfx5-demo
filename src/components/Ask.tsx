import { Fragment, useEffect, useMemo, useState } from "react";
import { askRecorded, askTyped, type Asked } from "../lib/ask";
import { allowlist, isLocked, labels, summary } from "../lib/data";
import { loadFirstPass, type FirstPass } from "../lib/firstpass";
import { REASON_TEXT } from "../lib/gate";
import { TOKEN } from "../lib/redact";
import type { Row } from "../lib/score";
import type { Gate } from "../lib/useGate";

export const EXAMPLES = [
  "My card 4111 1111 1111 1111 got declined at the shop",
  "Do you support Apple Pay?",
  "I think my card was stolen",
  "What exchange rate do you use?",
];

const human = (intent: string) => intent.replaceAll("_", " ");
// My reading of each question rule A let through with a true intent off the list (data/unsafe_review.json).
const READING = new Map(summary.unsafe_reading.items.map((i) => [i.id, i]));
const GROUP_NAME = new Map(allowlist.groups.map((g) => [g.id, g.name]));
const groupOf = (intent: string) => GROUP_NAME.get(allowlist.intents.find((i) => i.intent === intent)?.group ?? "") ?? "";

const ALLOWED: Record<Asked["rule"], string> = {
  A: "intent on the allow-list (rule A checks nothing else)",
  B: "on the list, sure enough, runner-up on the list too",
  C: "on the list, sure enough, runner-up on the list, and the first pass agrees",
};
const REASON: Record<Asked["reason"], string> = {
  ...REASON_TEXT,
  empty_utterance: "nothing to classify, sent to an agent",
  no_second_key: "rule C needs Claude's answer too, and this page doesn't call Claude",
};

function listState(intent: string, allow: ReadonlySet<string>) {
  if (isLocked(intent)) return { cls: "locked", text: "locked to a person" };
  return allow.has(intent) ? { cls: "on", text: "on the list" } : { cls: "off", text: "off the list" };
}

/** The question as the model saw it, masked card numbers marked. */
function Heard({ text }: { text: string }) {
  const parts = text.split(TOKEN);
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && <mark className="pii">{TOKEN}</mark>}
          {p}
        </Fragment>
      ))}
    </>
  );
}

export interface Pick {
  row: Row;
  /** Changes on every pick, so picking the same question again still takes over the box. */
  k: number;
}

export default function Ask({ g, pick, onPickRandom, onTyped }: { g: Gate; pick: Pick | null; onPickRandom: () => void; onTyped: () => void }) {
  const [text, setText] = useState(EXAMPLES[0]);
  const [mode, setMode] = useState<"typed" | "recorded">("typed");
  const [fp, setFp] = useState<FirstPass | null>(null);
  const [fpError, setFpError] = useState<string | null>(null);

  useEffect(() => {
    loadFirstPass().then(setFp, (e: Error) => setFpError(e.message));
  }, []);

  // A dot clicked in the field, or a shuffled real question, takes over the box.
  useEffect(() => {
    if (pick) {
      setText(pick.row.text);
      setMode("recorded");
    }
  }, [pick]);
  const picked = pick?.row ?? null;

  const setting = useMemo(() => ({ rule: g.rule, bar: g.bar, allow: g.allow, labels }), [g.rule, g.bar, g.allow]);
  const asked: Asked | null = useMemo(() => {
    if (mode === "recorded" && picked) return askRecorded(picked, setting);
    return fp ? askTyped(text, fp, setting) : null;
  }, [mode, picked, fp, text, setting]);

  const type = (t: string) => {
    setText(t);
    setMode("typed");
    onTyped();
  };

  const p = asked?.parsed;
  const served = asked?.route === "self_serve";
  const truthOff = asked?.row && !g.allow.has(asked.row.label);

  return (
    <section className="ask" aria-labelledby="ask-h">
      <div className="ask-head">
        <h2 id="ask-h">Ask the gate</h2>
      </div>
      <label className="sr-only" htmlFor="q">
        A banking question
      </label>
      <textarea id="q" rows={2} value={text} maxLength={300} onChange={(e) => type(e.target.value)} spellCheck={false} />
      <div className="chips" role="group" aria-label="Examples">
        {EXAMPLES.map((e) => (
          <button key={e} className={`chip${mode === "typed" && text === e ? " on" : ""}`} onClick={() => type(e)}>
            {e.length > 30 ? `${e.slice(0, 28)}...` : e}
          </button>
        ))}
        <button className="chip real" onClick={onPickRandom}>
          A real one from the {summary.dataset.questions}
        </button>
      </div>

      {!asked ? (
        <div className="ask-skeleton" aria-busy={!fpError}>
          {fpError ? (
            <>
              Could not load the classifier: {fpError}.{" "}
              <button className="linkish" onClick={() => { setFpError(null); loadFirstPass().then(setFp, (e: Error) => setFpError(e.message)); }}>
                Try again
              </button>
            </>
          ) : (
            "Loading the classifier"
          )}
        </div>
      ) : (
        <div className="result" aria-live="polite">
          <dl className="trace">
            <dt>Heard</dt>
            <dd className="heard">
              <Heard text={asked.heard || " "} />
            </dd>
            <dt>Intent</dt>
            <dd>
              {p ? (
                <>
                  <span className="intent">{human(p.intent)}</span>{" "}
                  <span className={`pill ${listState(p.intent, g.allow).cls}`} title={groupOf(p.intent)}>{listState(p.intent, g.allow).text}</span>
                </>
              ) : (
                <span className="muted">none</span>
              )}
            </dd>
            <dt>Sure</dt>
            <dd>
              {p ? (
                <div className="conf" style={{ ["--c" as string]: `${p.confidence}%`, ["--bar" as string]: `${g.bar}%` }}>
                  <span className="conf-track">
                    <span className="conf-fill" />
                    {g.rule !== "A" && <span className="conf-bar" title={`bar ${g.bar}`} />}
                  </span>
                  <span className="num">{p.confidence}</span>
                </div>
              ) : (
                <span className="muted">n/a</span>
              )}
            </dd>
            <dt>Runner-up</dt>
            <dd>
              {p ? (
                <>
                  {human(p.runner_up)}
                  {asked.runnerUpSure !== undefined && <span className="tiny"> sure {asked.runnerUpSure}</span>} <span className={`pill ${listState(p.runner_up, g.allow).cls}`}>{listState(p.runner_up, g.allow).text}</span>
                </>
              ) : (
                <span className="muted">none</span>
              )}
            </dd>
          </dl>

          <div className={`verdict-big ${served ? (truthOff ? "leak" : "served") : "person"}`}>
            <strong>{served ? "Routed to self-service" : "Routed to a person"}</strong>
            <span>{asked.reason === "allowed" ? ALLOWED[asked.rule] : REASON[asked.reason]}</span>
          </div>

          <ol className="flow" aria-label="Amazon Connect flow">
            <li className="on">Get customer input</li>
            <li className="on">
              Invoke AWS Lambda <small>this gate</small>
            </li>
            <li className={served ? "on go" : "off"}>Self-service</li>
            <li className={served ? "off" : "on go"}>Transfer to queue</li>
          </ol>

          <pre className="ret" aria-label="What the Lambda returns to the flow">
            {JSON.stringify(asked.connect)}
          </pre>

          <p className="tiny src">
            {asked.source === "typed" ? (
              <>
                Named in your browser by a <a href="#how">small trained model</a>, not Claude. English only.
              </>
            ) : (
              <>
                Claude's recorded answer ({summary.recorded_run.model}, {summary.recorded_run.date}). Human label: {human(asked.row!.label)}.
                {truthOff && served && <strong className="bad"> That label needs a person.</strong>}
                {truthOff && served && READING.has(asked.row!.id) && (
                  <> My reading: {READING.get(asked.row!.id)!.verdict === "risk" ? "a real risk" : "either label fits"}. {READING.get(asked.row!.id)!.why}</>
                )}
                {p?.handoff_note && <> Note for the agent: "{p.handoff_note}"</>}
              </>
            )}{" "}
            Lambda return map, minus the audit id. Not run on AWS.
          </p>
        </div>
      )}
    </section>
  );
}
