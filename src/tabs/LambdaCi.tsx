import { summary } from "../lib/data";
import { ms, n } from "../lib/format";
import handlerSource from "../../lambda/handler.py?raw";
import workflowSource from "../../.github/workflows/eval.yml?raw";
import selfServeEvent from "../../tests/fixtures/connect_event_self_serve.json?raw";
import cardEvent from "../../tests/fixtures/connect_event_card_number.json?raw";

const EVENTS: Record<string, string> = {
  "tests/fixtures/connect_event_self_serve.json": selfServeEvent,
  "tests/fixtures/connect_event_card_number.json": cardEvent,
};

export default function LambdaCi() {
  const L = summary.lambda;
  const lat = summary.latency_ms;
  const max = L.connect_max_s * 1000;
  const at = (v: number) => `${(100 * v) / max}%`;
  const ruleA = summary.rules[0];
  const cfg = summary.config;

  return (
    <>
      <div className="prose">
        <h2>It drops into a Connect flow</h2>
        <div className="badges">
          <span className="badge">Not deployed</span>
          <span className="badge mock">BedrockClient: written, never run; no AWS account was used</span>
        </div>
        <p>
          The same gate ships as a Python Lambda for the flow's "Invoke AWS Lambda function" block. The caller's text
          arrives as the input parameter <code>utterance</code>. The Lambda redacts it, asks an intent client, applies
          the gate and returns <code>route</code>, <code>intent</code>, <code>rule</code>, <code>reason</code> and{" "}
          <code>audit_id</code>. With STRING_MAP validation every value may hold only letters, digits, dash and
          underscore, so one Banking77 label loses its question mark. The hand-off note has spaces: it goes in the audit
          record, and in the response only in JSON mode.
        </p>
        <p>
          <strong>Where the text comes from in a voice call (from the AWS docs, not tested).</strong> Connect's flow
          attributes for Lex hold the intent, slots and session attributes, but{" "}
          <a href="https://docs.aws.amazon.com/connect/latest/adminguide/connect-attrib-list.html">the attribute list</a>{" "}
          has no transcript. A Lex V2 code hook Lambda sees the caller's words as{" "}
          <a href="https://docs.aws.amazon.com/lexv2/latest/dg/lambda-input-format.html">
            <code>inputTranscript</code>
          </a>{" "}
          and can copy them into a session attribute. This block then sets <code>utterance</code> dynamically from{" "}
          <code>$.Lex.SessionAttributes.&lt;key&gt;</code>. While a Lambda runs{" "}
          <a href="https://docs.aws.amazon.com/connect/latest/adminguide/connect-lambda-functions.html">
            the caller hears silence
          </a>
          , so AWS suggests a Play prompt before it ("One moment while I check that"). The block allows{" "}
          <a href="https://docs.aws.amazon.com/connect/latest/adminguide/invoke-lambda-function-block.html">
            at most 8 s synchronous, or 60 s asynchronous with a Wait block
          </a>
          .
        </p>
        <p>
          Two intent clients: <code>RecordedClient</code> replays the saved answers and runs in the tests;{" "}
          <code>BedrockClient</code> calls the Bedrock Converse API with the frozen schema as a forced tool. It was written
          from the API reference and never run. It has not been inside a real Connect instance either; the events below
          are written by hand with the field names from the AWS Lambda guide.
        </p>
      </div>

      <h3>Time budget</h3>
      <div className="budget" aria-label="Time budget from 0 to 8 seconds">
        <div className="axis" />
        <div className="seg-b" style={{ left: 0, width: at(L.model_timeout_s * 1000), background: "var(--serve-soft)", border: "1px solid var(--serve)" }} />
        <div className="seg-b" style={{ left: at(0), width: at(lat.p95), background: "var(--serve)", height: 6, top: 13 }} />
        <div className="mark" style={{ left: at(lat.p95) }}>
          <span>
            p95 {ms(lat.p95)}
            <br />
            CLI on a PC
          </span>
        </div>
        <div className="mark up" style={{ left: at(L.model_timeout_s * 1000) }}>
          <span>
            model {L.model_timeout_s} s<br />
            timeout
          </span>
        </div>
        <div className="mark" style={{ left: at(L.total_budget_s * 1000) }}>
          <span>
            handler {L.total_budget_s} s<br />
            budget
          </span>
        </div>
        <div className="mark end" style={{ left: `calc(${at(max)} - 2px)` }}>
          <span>
            flow block
            <br />
            max {L.connect_max_s} s
          </span>
        </div>
      </div>
      <p className="prose small muted">
        A timeout, a crash, bad JSON or an unknown intent all return <code>agent</code>. The p95 of {ms(lat.p95)} was
        claude CLI wall time on a PC. A call with an empty question took {ms(summary.empty_question.wall_p50_ms)} (p50), but it
        still ran the model, so that is not start-up time. None of these times says anything about Bedrock, which has to
        be measured on Bedrock before this budget means anything.
      </p>

      <h3>Two hand-written events, run locally</h3>
      <div className="two">
        {L.examples.map((ex) => (
          <div key={ex.event}>
            <p className="small" style={{ fontWeight: 600, margin: "0 0 4px" }}>
              {ex.name}
            </p>
            {ex.utterance !== ex.sent_to_model && (
              <p className="small muted" style={{ margin: "0 0 4px" }}>
                Caller said: "{ex.utterance}" <span className="badge mock">Mock: test card number added</span>
              </p>
            )}
            <p className="small muted" style={{ margin: "0 0 4px" }}>
              Sent to the model: "{ex.sent_to_model}"
            </p>
            <p className="tiny" style={{ margin: 0 }}>
              Response (STRING_MAP), from <code>RecordedClient</code>:
            </p>
            <pre className="code">{JSON.stringify(ex.response, null, 1)}</pre>
            <details>
              <summary className="small">Event JSON</summary>
              <pre className="code">{EVENTS[ex.event]}</pre>
            </details>
          </div>
        ))}
      </div>

      <h3>The CI check that blocks an unsafe allow-list</h3>
      <div className="prose">
        <p>
          On every push, GitHub Actions runs pytest and vitest on the same gate cases, then re-scores the saved outputs
          with no model call and no secret. It fails if:
        </p>
        <ul>
          <li>
            an intent from a locked group is on the list. Adding <code>compromised_card</code> prints{" "}
            <code>GATE FAIL: locked intent on the allow-list: compromised_card</code>;
          </li>
          <li>
            unsafe containment at the shipped gate (rule {cfg.rule}, bar {cfg.bar}) is over the bar of {cfg.unsafe_bar}, picked
            before the run. Shipping rule A instead prints{" "}
            <code>
              GATE FAIL: unsafe containment {ruleA.unsafe.count} of {ruleA.unsafe.of} at rule A bar {cfg.bar} is over the bar of{" "}
              {cfg.unsafe_bar}
            </code>
            ;
          </li>
          <li>any number in the page's summary file differs from the re-score, or the audit chain differs from a rebuild.</li>
        </ul>
        <p className="small muted">
          Tests prove both failures happen. Today's result: {summary.gate_check.passed ? "the shipped gate passes" : "failing"}{" "}
          ({n(summary.shipped.containment.count)} contained, {n(summary.shipped.unsafe.count)} unsafe).
        </p>
      </div>
      <details className="more">
        <summary>
          <code>.github/workflows/eval.yml</code>
        </summary>
        <pre className="code">{workflowSource}</pre>
      </details>
      <details className="more">
        <summary>
          <code>lambda/handler.py</code>
        </summary>
        <pre className="code">{handlerSource}</pre>
      </details>
    </>
  );
}
