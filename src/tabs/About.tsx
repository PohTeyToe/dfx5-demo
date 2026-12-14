import { BLUEPRINT_URL, prompt, summary } from "../lib/data";
import { ms, n } from "../lib/format";

const PASS_NAMES: Record<string, string> = {
  pilot_v1: "Pilot, prompt v1 (train questions)",
  pilot: "Pilot, frozen prompt (same 20)",
  main: "Classify the test questions",
  mock: "Classify the redacted mock questions",
  replay: "Replay, 2 per intent",
  baseline: "Empty question (still a full model call)",
};

export default function About() {
  const s = summary;
  const run = s.recorded_run;
  return (
    <>
      <div className="prose">
        <h2>About the data</h2>
        <p>
          {n(s.dataset.questions)} questions from the Banking77 test split, {s.dataset.per_intent} per intent across{" "}
          {s.dataset.intents} intents, sampled with seed <code>{s.dataset.seed}</code>. The labels are the dataset's own.
          Every Claude answer, token count and time on this page comes from one recorded run on <span style={{ whiteSpace: "nowrap" }}>{run.date}</span>; the page makes
          no model calls.
        </p>
        <h3>What it doesn't claim</h3>
        <ul>
          <li>
            No AWS account was used. This isn't Lex, Bedrock or a live Connect flow. Claude ran through the Claude Code
            CLI ahead of time and this page replays the saved answers. The Lambda's Bedrock client is written but has
            never run.
          </li>
          <li>
            Banking77 is typed English questions, the same number per intent, not a bank's call mix. The numbers are for
            this set, not a forecast. The {s.blueprint_target_pct}% line is your blueprint's target, shown for reference.
          </li>
          <li>Latency and tokens are claude CLI measurements on a PC. They say nothing about Bedrock latency or cost.</li>
          <li>Both allow-lists are my proposals, not any bank's policy.</li>
        </ul>
      </div>

      <h3>Sources and licences</h3>
      <div className="scroll-x">
        <table className="table">
          <thead>
            <tr>
              <th>Source</th>
              <th>Licence</th>
              <th>Used for</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <a href="https://huggingface.co/datasets/PolyAI/banking77">Banking77</a> (PolyAI)
              </td>
              <td>CC BY 4.0</td>
              <td>
                The {n(s.dataset.questions)} test questions and labels; the {n(s.dataset.train_size)} train questions fit the
                first pass (not shipped).
              </td>
            </tr>
            <tr>
              <td>
                <a href="https://docs.aws.amazon.com/connect/latest/adminguide/connect-lambda-functions.html">
                  Amazon Connect Lambda guide
                </a>
              </td>
              <td>AWS documentation</td>
              <td>Event field names, the 8 second block limit, STRING_MAP rules, the 64 KB response limit.</td>
            </tr>
            <tr>
              <td>
                <a href="https://docs.aws.amazon.com/connect/latest/adminguide/contact-lens-example-output-files.html">
                  Contact Lens example output
                </a>
              </td>
              <td>AWS documentation</td>
              <td>
                The <code>[PII]</code> token style.
              </td>
            </tr>
            <tr>
              <td>
                <a href={BLUEPRINT_URL}>DFX5 BFSI blueprint</a>
              </td>
              <td>Their public page</td>
              <td>The allow-list idea, the {s.blueprint_target_pct}% target and the auditor line, quoted with a link.</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="small prose">
        Credit: Banking77 by PolyAI, CC BY 4.0. Casanueva et al., "Efficient Intent Detection with Dual Sentence
        Encoders", NLP4ConvAI 2020, <a href="https://arxiv.org/abs/2003.04807">arxiv.org/abs/2003.04807</a>.
      </p>

      <h3>Real and mock</h3>
      <div className="prose small">
        <p>
          <span className="badge real">Real</span> The Banking77 questions and labels. Every Claude answer, token count and
          wall time. The first pass's predictions; the first pass is a stand-in for an NLU first pass such as Lex, not Lex. The redaction and gate code, which run as written.
        </p>
        <p>
          <span className="badge mock">Mock</span> The allow-list (my proposal, not any bank's policy). The{" "}
          {n(s.mock_cards.questions)} questions with public test card numbers added. The hash chain, which stands in for
          S3 Object Lock and is not a compliance control. The Lambda's Bedrock client, written but never run. The verified caller preset (my proposal, added after
          review).
        </p>
        <p>
          <span className="badge">Judgment</span> Which of rule A's {s.unsafe_reading.of} unsafe calls are a real risk
          and which are a debatable label ({s.unsafe_reading.risk} and {s.unsafe_reading.label}): my reading, one by one,
          in <code>data/unsafe_review.json</code>.
        </p>
      </div>

      <h3>The recorded run</h3>
      <div className="prose small">
        <p>
          Model <code>{run.model}</code> through the Claude Code CLI in print mode, one question per call,{" "}
          {run.parallel} calls at a time, from an empty folder with no tools, no MCP servers and no user or project
          settings. {n(run.total_calls)} calls, {n(run.total_failed)} failed. Latency and tokens were measured through the
          claude CLI, not Bedrock.
        </p>
        <p>
          Added after review, not in the totals: the same {n(s.dataset.questions)} questions again with{" "}
          {s.few_shot.examples_per_intent} training examples per intent in the prompt. {n(s.few_shot.calls)} calls,{" "}
          {n(s.few_shot.failed)} failed, {n(s.few_shot.accuracy.count)} of {n(s.dataset.questions)} right (zero-shot:{" "}
          {n(s.claude_accuracy.count)}). Its prompt SHA-256 is{" "}
          <code style={{ wordBreak: "break-all" }}>{s.few_shot.prompt_sha256}</code>. Everything else on the page uses the
          zero-shot run.
        </p>
      </div>
      <div className="scroll-x">
        <table className="table">
          <thead>
            <tr>
              <th>Pass</th>
              <th className="n">Calls</th>
              <th className="n">Failed</th>
              <th className="n">Call p50</th>
              <th className="n">Slowest call</th>
              <th className="n">Pass wall time</th>
            </tr>
          </thead>
          <tbody>
            {run.passes.map((p) => (
              <tr key={p.pass}>
                <td>{PASS_NAMES[p.pass] ?? p.pass}</td>
                <td className="n">{n(p.calls)}</td>
                <td className="n">{n(p.failed)}</td>
                <td className="n">{ms(p.p50_ms)}</td>
                <td className="n">{ms(p.max_ms)}</td>
                <td className="n">{p.elapsed_s} s</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="prose small">
        <p>
          Tokens per decision: {n(s.tokens.input_mean)} in and {n(s.tokens.output_mean)} out on average, summed over the
          CLI's usage report (cache reads included). No dollar cost is shown: Bedrock pricing for this model was not
          checked.
        </p>
        <p>
          The prompt was fixed once after the pilot, then frozen. Its SHA-256 is in every record:{" "}
          <code style={{ wordBreak: "break-all" }}>{run.prompt_sha256}</code>. The pilot-only version was{" "}
          <code style={{ wordBreak: "break-all" }}>{run.prompt_v1_sha256}</code>; the one change shortened the hand-off
          note. Even so, {n(s.handoff_note_over_20_words.count)} of {n(s.handoff_note_over_20_words.of)} notes run over
          the 20-word limit. No tuning after the main run started.
        </p>
        <p>
          {s.first_pass.label} {s.first_pass.method}
        </p>
      </div>
      <details className="more">
        <summary>The frozen system prompt</summary>
        <pre className="code wrap-lines">{prompt.system_prompt}</pre>
        <p className="tiny">User message template:</p>
        <pre className="code wrap-lines">{prompt.user_template}</pre>
      </details>
    </>
  );
}
