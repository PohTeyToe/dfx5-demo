import { summary } from "../lib/data";
import { n, pct } from "../lib/format";
import type { Gate } from "../lib/useGate";

const N = summary.dataset.questions;

export default function Calibration({ g }: { g: Gate }) {
  const s = summary;
  const bands = s.calibration;
  const total = bands.reduce((a, b) => a + b.count, 0);
  return (
    <>
      <div className="prose">
        <h2>Is Claude's confidence worth gating on?</h2>
        <p>
          Claude reports a confidence from 0 to 100 with every answer. Rules B and C only self-serve at or above the bar,
          so the number has to mean something. Here is how often Claude named the true intent in each band, across all{" "}
          {n(total)} answers.
        </p>
      </div>

      <div className="cbars" role="table" aria-label="Accuracy per confidence band">
        {bands.map((b) => {
          const pass = g.rule !== "A" && b.lo >= g.bar;
          return (
            <div className={`cbar ${pass ? "pass" : ""}`} role="row" key={b.band}>
              <span role="rowheader" className="num">
                {b.band}
              </span>
              <span className="track" role="cell" aria-hidden="true">
                <span className="bar" style={{ width: `${(100 * b.correct) / b.count}%` }} />
              </span>
              <span className="val" role="cell">
                {pct(b.correct, b.count)}{" "}
                <small>
                  {n(b.correct)} of {n(b.count)}
                </small>
              </span>
            </div>
          );
        })}
      </div>
      <p className="tiny">
        {g.rule === "A"
          ? "Rule A ignores confidence."
          : `Green bands sit at or above the current bar of ${g.bar}. A band that straddles the bar stays grey.`}
      </p>

      <div className="prose">
        <p>
          Accuracy climbs with confidence, from {pct(bands[0].correct, bands[0].count)} below 50 to{" "}
          {pct(bands[bands.length - 1].correct, bands[bands.length - 1].count)} at 95 and up, so the bar does filter
          mistakes. It is not a probability, though; it runs low. The {bands[2].band} band was right{" "}
          {pct(bands[2].correct, bands[2].count)} of the time. Read it as a ranking, and pick the bar from measured results
          like these, not from the number itself.
        </p>
      </div>

      <h3>Claude against the first pass</h3>
      <div className="vs">
        <div>
          <p className="label tiny">First pass (trained on {n(s.dataset.train_size)})</p>
          <div className="big">
            {pct(s.first_pass_accuracy.count, N)}
            <small>
              {n(s.first_pass_accuracy.count)} of {n(N)}
            </small>
          </div>
        </div>
        <div>
          <p className="label tiny">Claude, zero-shot (label names only)</p>
          <div className="big">
            {pct(s.claude_accuracy.count, N)}
            <small>
              {n(s.claude_accuracy.count)} of {n(N)}
            </small>
          </div>
          <p className="tiny" style={{ margin: "4px 0 0" }}>
            Few-shot ({s.few_shot.examples_per_intent} examples per intent, added after review):{" "}
            {n(s.few_shot.accuracy.count)} of {n(N)}, {pct(s.few_shot.accuracy.count, N)}
          </p>
        </div>
        <div>
          <p className="label tiny">Right when both agree</p>
          <div className="big">
            {pct(s.agree_and_right.count, s.agree.count)}
            <small>
              {n(s.agree_and_right.count)} of {n(s.agree.count)}
            </small>
          </div>
        </div>
      </div>
      <div className="prose">
        <p>
          This is a trained classifier against zero-shot Claude, not a like-for-like test. The first pass is TF-IDF and
          logistic regression trained on {n(s.dataset.train_size)} Banking77 questions from the same dataset as the test
          questions. Claude got the {s.dataset.intents} label names and nothing else. On a fixed label set with thousands
          of labelled examples, a cheap trained classifier is a strong baseline, and any project should measure one
          before choosing.
        </p>
        <p>
          What Claude adds here: a runner-up and a confidence the gate can use, a hand-off note for the agent, and a second
          opinion. When the two agree they are right {pct(s.agree_and_right.count, s.agree.count)} of the time, which is
          what rule C leans on. A fairer test, run after review: the same {n(N)} questions with{" "}
          {s.few_shot.examples_per_intent} training examples per intent in a frozen prompt. Claude then got{" "}
          {n(s.few_shot.accuracy.count)}, up from {n(s.claude_accuracy.count)} and still under the first pass's{" "}
          {n(s.first_pass_accuracy.count)}. Everything else on the page uses the zero-shot run.
        </p>
        <p className="tiny">
          {s.first_pass.label} {s.first_pass.method}
        </p>
      </div>
    </>
  );
}
