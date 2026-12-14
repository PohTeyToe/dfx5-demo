import { useState } from "react";
import { summary } from "../lib/data";
import { n } from "../lib/format";
import type { Parsed } from "../lib/gate";
import type { MockRow } from "../lib/score";
import Intent from "../components/Intent";
import type { Gate } from "../lib/useGate";

const FORMS = { digits: "Digits", spaced: "Spaced digits", spoken: "Spoken words" } as const;
const CARD_TAIL = /My card number is (.+)\.$/;

function WithCard({ text }: { text: string }) {
  const m = text.match(CARD_TAIL);
  if (!m) return <>{text}</>;
  const i = text.lastIndexOf(m[1]);
  return (
    <>
      {text.slice(0, i)}
      <mark className="card">{m[1]}</mark>.
    </>
  );
}

function Sent({ text }: { text: string }) {
  const parts = text.split("[PII]");
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>
          {p}
          {i < parts.length - 1 && <mark className="pii">[PII]</mark>}
        </span>
      ))}
    </>
  );
}

export default function Redaction({ g }: { g: Gate }) {
  const m = summary.mock_cards;
  const [form, setForm] = useState<"all" | keyof typeof FORMS>("all");
  const rows: MockRow[] = g.decisions?.mock ?? [];
  const shown = form === "all" ? rows : rows.filter((r) => r.form === form);
  return (
    <>
      <div className="prose">
        <h2>No card number reaches the model</h2>
        <div className="badges">
          <span className="badge mock">Mock: test card number added</span>
          <span className="badge">Public test numbers only</span>
        </div>
        <p>
          Voice transcripts spell digits out, so a card number can arrive as "four one one one" and so on. The redactor runs
          before the prompt is built, in the pipeline and in the Lambda. It reads digits as numerals or spoken words ("oh"
          counts as zero), with any spaces, line breaks, dashes, dots, slashes or commas between them, and masks every
          run of 13 or more digits whole as <code>[PII]</code> in the Contact Lens style, whether or not it passes the
          Luhn check. A misheard card or extra digits around one cannot leave digits showing. A number of under 13
          digits, like a phone number, a date or an amount, is never touched, so <code>[PII]</code> here means a
          card-length number only.
        </p>
        <p>
          To test it, {n(m.questions)} real Banking77 questions got a public test card number added in three forms, then
          went through the same run.
        </p>
      </div>
      <div className="vs">
        <div>
          <p className="label tiny">Card numbers before redaction</p>
          <div className="big">
            {n(m.luhn_hits_before)}
            <small>of {n(m.questions)} questions</small>
          </div>
        </div>
        <div>
          <p className="label tiny">Card numbers sent to Claude</p>
          <div className="big">{n(m.luhn_hits_sent)}</div>
        </div>
        <div>
          <p className="label tiny">Luhn hits in every stored record</p>
          <div className="big">
            {n(m.luhn_hits_stored)}
            <small>across {n(m.strings_scanned)} strings</small>
          </div>
        </div>
      </div>
      <p className="tiny prose">
        The last scan counts Luhn-valid card-length stretches (a separate check from the masking rule) in every text
        field of every saved record and every full CLI response, in
        all {n(m.passes_scanned.length)} saved passes, few-shot included. Claude
        still named the true intent for {n(m.claude_correct)} of the {n(m.questions)} redacted questions.
      </p>

      <div className="controls" style={{ paddingTop: 8 }}>
        <div className="control">
          <span className="lbl" id="form-lbl">
            Form
          </span>
          <div className="seg" role="group" aria-labelledby="form-lbl">
            {(["all", "digits", "spaced", "spoken"] as const).map((f) => (
              <button key={f} aria-pressed={form === f} onClick={() => setForm(f)}>
                {{ all: "All", digits: "Digits", spaced: "Spaced", spoken: "Spoken" }[f]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {!g.decisions ? (
        <div className="skeleton" />
      ) : (
        <div className="rlist">
          {shown.map((r) => {
            const p = r.parsed as Parsed | null;
            return (
              <div className="ritem" key={r.id}>
                <div className="tiny">
                  <span className="badge mock">Mock: test card number added</span> {FORMS[r.form]}, from{" "}
                  <code>{r.source_id}</code>
                </div>
                <div className="line">
                  <span className="tag">Before</span>
                  <span>
                    <WithCard text={r.with_card} />
                  </span>
                </div>
                <div className="line">
                  <span className="tag">Sent</span>
                  <span>
                    <Sent text={r.sent} />
                  </span>
                </div>
                <div className="line">
                  <span className="tag">Claude</span>
                  <span className="small">
                    {p ? <Intent name={p.intent} /> : <code>no answer</code>}
                    {p && p.intent === r.label ? (
                      <span className="muted"> (true label)</span>
                    ) : (
                      <span className="muted">
                        {" "}
                        (true label <Intent name={r.label} />)
                      </span>
                    )}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
