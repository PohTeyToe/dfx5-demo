# An intent gate for a bank's Amazon Connect flow

[![eval](https://github.com/PohTeyToe/dfx5-demo/actions/workflows/eval.yml/badge.svg)](https://github.com/PohTeyToe/dfx5-demo/actions/workflows/eval.yml)

Live: https://dfx5-demo.vercel.app

DFX5's public [Connect blueprint for banks](https://www.dfx5.com/insights/amazon-connect-bfsi-deployment-blueprint)
puts an allow-list of intents in front of self-service. This repo builds that gate. Claude names
the caller's intent, plain code decides whether the question goes to self-service or to a
person, and the Lambda writes a record of every decision you can replay (the page's Audit tab
checks the recorded run's; questions typed on the page are not stored). It routes only. It answers no questions.

On the page you can:

- type any banking question and watch it routed: card numbers masked as `[PII]`, intent,
  runner-up, confidence, the decision and why, the Connect flow path it takes, and the map the
  Lambda would return to the flow;
- pick one of the 770 real Banking77 questions and see Claude's recorded answer gated live;
- move the confidence bar, the rule and the caller's ID status, and watch all 770 re-sort into
  "self-service" and "to a person", with the ones labelled for a person flashing when they get
  through.

The headline is computed from the saved answers: with the shipped rule and list, no question that
is labelled for a person goes to self-service at a confidence bar of 60 or higher; at 55 the first
one gets through (a virtual card question whose label is debatable; the Mistakes tab has my reading). The shipped bar stays 80, fixed before the run; picking 60 after seeing the test set
would be tuning on it.

DFX5 didn't ask for this and isn't involved. I made it after reading their public blueprint and
the AI Engineer posting. No DFX5 code, private data or logo is used.

**No AWS account was used.** Claude ran through the Claude Code CLI ahead of time and the page
replays the saved answers. A question you type is not sent to Claude: the trained first pass
(below) names its intent in your browser. The Lambda's Bedrock client is written but has never run.

## What the numbers say

All from `src/data/summary.json`, which CI re-scores from the saved outputs.

- The shipped allow-list is my starting policy for a caller who hasn't been verified: 25 of 77
  intents, general questions only. 250 of 770 questions (32.5%) have a true intent on it, so 250 is
  the most any rule can contain on it with no unsafe call.
- The shipped gate, rule B at a confidence bar of 80, self-served 72 of 770 (9.4%) with 0 unsafe.
  Rule A self-served 253, but 17 of those have a true intent off the list. Reading them one by one,
  4 report a real problem with the caller's card or money (one is an overcharge, a dispute) and 13
  are general questions, such as "How long does a UK transfer take?", where Banking77's label and
  Claude's both fit. Avoiding all 17 costs rule B 181 of rule A's 253.
- A verified caller preset (added after review) also turns on 14 status look-ups and in-app steps
  a bank would allow after identity checks, each with a written reason in
  `data/allowlist_verified.json`. Fraud, stolen-card and dispute intents stay locked. Measured on the
  same saved answers: ceiling 390 (50.6%); rule B at bar 80 contains 173 (22.5%) with 0 unsafe;
  rule C 165 with 0 unsafe; rule A 390 with 11 unsafe. It does not reach 60% on this set.
- A trained classifier against zero-shot Claude, not a like-for-like test: the first pass (TF-IDF
  and logistic regression, trained on 10,003 Banking77 questions) named the intent for 696 of 770;
  Claude, given only the 77 label names, for 645. With 3 training examples per intent in a frozen
  prompt (one extra pass, added after review), Claude got 679. When the first pass and zero-shot
  Claude agreed (613), they were right 600 times.
- Latency is claude CLI wall time per call on a PC: p50 2,224 ms, p95 2,674 ms. It says nothing
  about Bedrock. A call with an empty question took 2,383 ms (p50), but it still ran the model, so
  that is not CLI start-up time.

## What I would run first on your account

1. Deploy `lambda/` behind a Connect flow: a Lex V2 bot whose code hook copies `inputTranscript`
   into a session attribute, a Play prompt, then this Lambda with `utterance` set from that
   attribute.
2. Run the same 770 questions through Bedrock with `BedrockClient` and the frozen prompt, to get
   real latency, tokens and cost per decision.
3. Compare those answers and routes with the recorded CLI run, question by question, before
   trusting any number here on Bedrock.

## What is real and what is mock

**Real:** the classifier that names your own question: the first pass, exported by
`scripts/export_firstpass.py` (weights under 0.05 in size dropped, the rest in hundredths, so the
file is 1.8 MB instead of 15 MB). A test checks it names the same intent as the recorded first pass
on all 810 saved questions, with probability within 0.02. The page's redactor, a TypeScript copy of
`scripts/redact.py`, checked against the same shared cases (`tests/redact_cases.json`). The 770 Banking77 test questions and their labels (PolyAI, CC BY 4.0), and every Claude
answer, token count and time from one recorded run on 2026-12-10 (`claude-sonnet-5-5` through
the Claude Code CLI), plus the few-shot pass. The first pass's predictions. The redaction, gate and
Lambda code, which run as written in the tests.

**Mock:**

- The shipped allow-list (`data/allowlist.json`). My proposal, not any bank's policy. Written before
  any model run and not changed after.
- The verified caller preset (`data/allowlist_verified.json`). My proposal, written after review
  from a stated rule, before its numbers were computed.
- 40 questions with public test card numbers added, to show redaction. Tagged "Mock: test card
  number added" everywhere.
- The hash chain (`public/audit.json`). It stands in for S3 Object Lock; it is not a compliance
  control.
- `BedrockClient` in `lambda/intent_clients.py`: written, never run.
- The first pass is a stand-in for an NLU first pass such as Lex. It is not Lex.

**Judgment:** which of rule A's 17 unsafe calls are a real risk (`data/unsafe_review.json`).

## What it does not claim

- This isn't Lex, Bedrock or a live Connect flow. The page makes no model calls. Your own question
  is named by the first pass, not Claude, so under rule C (which needs both) it goes to a person.
  The first pass knows English Banking77 questions only: Spanish and off-topic questions get a
  wrong name with a low confidence, which the bar sends to a person.
- The Lambda has not been deployed and has not run inside a real Connect instance. The tests run it
  locally on hand-written events that use the field names from the AWS Lambda guide.
- Banking77 is typed English questions, the same number per intent, not a bank's call mix. The
  numbers are for this set, not a forecast.
- No dollar cost is given.

## Card number redaction

`scripts/redact.py` runs before any prompt is built, in the pipeline and in the Lambda. It reads
digits as numerals or spoken words ("zero" or "oh", "one" ... "nine"), in any mix, with any amount
of whitespace (tabs, line breaks, non-breaking spaces), hyphens or dashes, dots, slashes,
underscores, commas, semicolons or colons between them. Every run of 13 or more digits is masked
whole, whatever its checksum, so extra digits around a card, a misheard card that fails Luhn, and
a card read out digit by digit are all masked, with no digit of the run left beside the mask.
(Until 2026-12-13 it masked only Luhn-valid stretches, which could leave a few digits of a
misheard card showing. A review caught it; the rule is now simpler and masks more.)

The scan of stored data (`scripts/pack.py`, used by `score.py --check`) is a separate check: it
counts Luhn-valid 13 to 19 digit stretches in every string of every saved record and CLI envelope,
in every `data/run_*.json` it finds; a test fails if a run file is not scanned. It finds 0 card
numbers in 42,696 strings.

Not covered:

- A card split across two caller turns. The Lambda sees one utterance at a time.
- "Double four" or "four hundred" style shorthand, and letters inside the digits ("4111 x 1111").
- A CVV, an expiry date, phone numbers, social insurance numbers and other numbers under 13 digits. `[PII]` here means a
  card-length number, nothing more.
- Text shaped like a UUID, which is skipped so session ids are not read as digits.

Costs: a number of under 13 digits on its own (a phone number, a date, an amount) is never touched,
but one written right next to a card can be masked with it. Any longer number, such as an account
or order number, or amounts joined by commas, is masked too.

Every model input in the recorded run is exactly what this redactor produces from the question; a
test checks this.

## Where `utterance` comes from in a voice call

From the AWS docs, not tested. Connect's flow attributes for Lex hold the intent, slots and session
attributes, but the [attribute list](https://docs.aws.amazon.com/connect/latest/adminguide/connect-attrib-list.html)
has no transcript. A Lex V2 code hook Lambda gets the caller's words as
[`inputTranscript`](https://docs.aws.amazon.com/lexv2/latest/dg/lambda-input-format.html) and can
copy them into a session attribute; the "Invoke AWS Lambda function" block then sets `utterance`
dynamically from `$.Lex.SessionAttributes.<key>`. While a Lambda runs
[the caller hears silence](https://docs.aws.amazon.com/connect/latest/adminguide/connect-lambda-functions.html),
so a Play prompt goes before it. The block allows
[at most 8 s synchronous, or 60 s asynchronous with a Wait block](https://docs.aws.amazon.com/connect/latest/adminguide/invoke-lambda-function-block.html).

## Run it

Needs Node 24 and Python 3.11.

```
npm ci
npm run dev        # http://localhost:7000
npm run build      # static site in dist/, deploys to Vercel as is, no secrets, no server
npx vitest run

pip install -r requirements-dev.txt
python -m pytest tests -q
python -I scripts/score.py --check   # the CI gate check
python -I scripts/audit.py --check
```

`python -I scripts/score.py` and `python -I scripts/audit.py` rewrite the site data from `data/`.
No model call and no key are needed for any of this.

## How it fits together

| Path | What it is |
|-|-|
| `lambda/gate.py` | The one rule set. Rule A: intent on the allow-list. B: A plus confidence at or above the bar plus runner-up on the list. C: B plus the first pass agrees. An answer whose runner-up repeats its intent is malformed. Every rule fails closed. |
| `src/lib/gate.ts` | Its TypeScript twin for the page. `tests/gate_cases.json` runs against both. |
| `src/lib/ask.ts` | One question through the gate on the page, in the handler's order: redact, name, decide, return map. |
| `src/lib/firstpass.ts`, `src/lib/redact.ts` | The first pass and the redactor, run in the browser on your own question. |
| `src/lib/trade.ts` | The headline: the lowest bar with no unsafe question at it or above, read from the scored curve. |
| `lambda/handler.py` | Connect Lambda: reads `Details.Parameters.utterance`, redacts, asks an intent client inside a 5 s model timeout and a 6 s budget (the flow block allows 8 s), applies the gate, returns STRING_MAP-safe `route`, `intent`, `rule`, `reason`, `audit_id`. Timeouts, crashes, bad JSON and unknown intents go to an agent. |
| `scripts/redact.py` | Masks every run of 13 or more digits as `[PII]` before any prompt is built (see "Card number redaction" above). Its `luhn_hits` is the stored-data scan's separate check. |
| `scripts/score.py` | Re-scores the saved outputs into `src/data/summary.json` and `public/decisions.json`. `--check` fails on a locked intent on the list, unsafe containment over the bar, a card number anywhere in the stored data, or any drift. |
| `scripts/audit.py` | Builds the hash chain the page verifies in the browser with Web Crypto. |
| `.github/workflows/eval.yml` | pytest, vitest, the gate check, the chain check, the build. No model call, no secret. |
| `data/` | The recorded run and its sources. `data/SOURCES.md` has the full provenance. |
| `scripts/pull.py` ... `scripts/pack.py` | The offline pipeline that built `data/` (order in `data/SOURCES.md`). |
| `scripts/export_firstpass.py` | Refits the first pass and writes `public/firstpass_model.json` for the page. |
| `scripts/redact_cases.py` | Writes `tests/redact_cases.json`, the cases both redactors must agree on. |

To package the Lambda: put `lambda/*.py`, `scripts/redact.py`, `data/labels.json`,
`data/allowlist.json` and `data/prompt.json` in one folder, and set `BEDROCK_MODEL_ID`. This has
not been done.

The CI check bites: `tests/test_score.py` shows that adding `compromised_card` to the allow-list,
shipping rule A, or a card number in the stored data makes the check fail.

## Sources and licences

| Source | Licence | Used for |
|-|-|-|
| [Banking77](https://huggingface.co/datasets/PolyAI/banking77) (PolyAI), commit `1846984` | CC BY 4.0 | 770 test questions and labels; the train split fit the first pass and gave the few-shot examples (not shipped) |
| [Amazon Connect Lambda guide](https://docs.aws.amazon.com/connect/latest/adminguide/connect-lambda-functions.html) | AWS documentation | Event field names, the 8 s block limit, STRING_MAP rules, the 64 KB response limit |
| [Contact Lens example output](https://docs.aws.amazon.com/connect/latest/adminguide/contact-lens-example-output-files.html) | AWS documentation | The `[PII]` token style |
| [DFX5 BFSI blueprint](https://www.dfx5.com/insights/amazon-connect-bfsi-deployment-blueprint) | Their public page | The allow-list idea, the 60% target and the auditor line, quoted with a link |

Banking77 by PolyAI, CC BY 4.0. Casanueva et al., "Efficient Intent Detection with Dual Sentence
Encoders", NLP4ConvAI 2020, https://arxiv.org/abs/2003.04807.

Built by Abdallah Safi, with AI coding agents.
