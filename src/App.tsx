import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { BLUEPRINT_URL, REPO_URL, SHIPPED_BAR, summary, type PresetId } from "./lib/data";
import { n, pct } from "./lib/format";
import { labels } from "./lib/data";
import { BARS, scoreRows } from "./lib/score";
import { useGate, type Gate } from "./lib/useGate";
import type { Rule } from "./lib/gate";
import type { Row } from "./lib/score";
import { trade } from "./lib/trade";
import { useSweep } from "./lib/useSweep";
import Ask, { type Pick } from "./components/Ask";
import Field from "./components/Field";
import AllowList from "./tabs/AllowList";
import Mistakes from "./tabs/Mistakes";
import Calibration from "./tabs/Calibration";
import Redaction from "./tabs/Redaction";
import Audit from "./tabs/Audit";
import LambdaCi from "./tabs/LambdaCi";
import About from "./tabs/About";

const TABS = [
  { id: "allow-list", name: "Allow-list" },
  { id: "mistakes", name: "Mistakes" },
  { id: "calibration", name: "Calibration" },
  { id: "redaction", name: "Redaction" },
  { id: "audit", name: "Audit" },
  { id: "lambda", name: "Lambda and CI" },
  { id: "data", name: "About the data" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const tabFromHash = (): TabId | null => TABS.find((t) => t.id === window.location.hash.slice(1))?.id ?? null;
const scrollToTabs = () => document.getElementById("tabs")?.scrollIntoView({ behavior: "smooth", block: "start" });

const N = summary.dataset.questions;
const V = summary.verified_preset;
const T = trade(summary.curve, summary.config.rule);

export default function App() {
  // The opening sweep runs only on a plain visit: not on a shared link with a setting, not under reduced motion.
  const [sweeping, setSweeping] = useState(
    () => !window.location.search && !tabFromHash() && !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const g = useGate(!sweeping);
  useSweep(sweeping, g.setBar);
  // Any deliberate input anywhere (a key, a tap, a click, typed text) hands the bar to the visitor, except the sweep's own button.
  useEffect(() => {
    if (!sweeping) return;
    const stop = (e: Event) => {
      if (!(e.target as Element | null)?.closest?.(".sweep-btn")) setSweeping(false);
    };
    const events = ["pointerdown", "keydown", "input"];
    events.forEach((t) => window.addEventListener(t, stop, true));
    return () => events.forEach((t) => window.removeEventListener(t, stop, true));
  }, [sweeping]);

  const [tab, setTab] = useState<TabId>(() => tabFromHash() ?? "allow-list");
  const [openId, setOpenId] = useState<string | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const tabRefs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});

  useEffect(() => {
    if (tabFromHash()) requestAnimationFrame(scrollToTabs);
    const on = () => {
      const t = tabFromHash();
      if (t) {
        setTab(t);
        scrollToTabs();
      }
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  const go = (id: TabId, scroll = false) => {
    setTab(id);
    history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${id}`);
    if (scroll) scrollToTabs();
  };
  const openMistake = (id: string | null) => {
    setOpenId(id);
    go("mistakes", true);
  };

  const pickRow = (row: Row) => setPick((p) => ({ row, k: (p?.k ?? 0) + 1 }));
  const pickRandom = () => {
    const rows = g.decisions?.main;
    if (rows?.length) pickRow(rows[Math.floor(Math.random() * rows.length)]);
  };

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const i = TABS.findIndex((t) => t.id === tab);
    const next =
      e.key === "ArrowRight" ? (i + 1) % TABS.length
      : e.key === "ArrowLeft" ? (i - 1 + TABS.length) % TABS.length
      : e.key === "Home" ? 0
      : e.key === "End" ? TABS.length - 1
      : null;
    if (next === null) return;
    e.preventDefault();
    go(TABS[next].id);
    tabRefs.current[TABS[next].id]?.focus();
  };

  return (
    <>
      <header className="top">
        <div className="wrap">
          <span className="mark" aria-hidden="true" />
          <span className="brand">
            Intent gate <span className="muted">for a bank's Amazon Connect flow</span>
          </span>
          <nav>
            <a href="#how">How it works</a>
            <a href={REPO_URL}>Code</a>
          </nav>
        </div>
      </header>

      <main>
        <section className="hero wrap">
          <h1>Below bar {T.safeFrom}, questions labelled for a person start slipping through.</h1>
          <p className="source">
            Claude's recorded answers to {n(N)} Banking77 questions, shipped rule and list, gated per DFX5's{" "}
            <a href={BLUEPRINT_URL}>Connect blueprint for banks</a>. Shipped bar: {SHIPPED_BAR}, set before the run.
          </p>
        </section>

        <section className="stage wrap" aria-label="The gate, live">
          <Ask g={g} pick={pick} onPickRandom={pickRandom} onTyped={() => setPick(null)} />
          <div className="board">
            <Controls g={g} sweeping={sweeping} setSweeping={setSweeping} />
            <Field g={g} selectedId={pick?.row.id ?? null} onPick={pickRow} />
          </div>
        </section>

        <How g={g} />

        <section className="tabs-wrap wrap" id="tabs" aria-label="Report sections">
          <h2 className="sec-h">Under the hood</h2>
          <div className="tablist" role="tablist" aria-label="Report sections">
            {TABS.map((t) => (
              <button
                key={t.id}
                ref={(el) => {
                  tabRefs.current[t.id] = el;
                }}
                role="tab"
                id={`tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`panel-${t.id}`}
                tabIndex={tab === t.id ? 0 : -1}
                onClick={() => go(t.id)}
                onKeyDown={onTabKey}
              >
                {t.name}
              </button>
            ))}
          </div>
          <select id="tabselect" className="tabselect" value={tab} onChange={(e) => go(e.target.value as TabId)} aria-label="Report section">
            {TABS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          <div className="panel" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {g.error && <p className="verdict broken">Could not load the decisions file: {g.error}</p>}
            {tab === "allow-list" && <AllowList g={g} onOpen={openMistake} />}
            {tab === "mistakes" && <Mistakes g={g} openId={openId} setOpenId={setOpenId} />}
            {tab === "calibration" && <Calibration g={g} />}
            {tab === "redaction" && <Redaction g={g} />}
            {tab === "audit" && <Audit />}
            {tab === "lambda" && <LambdaCi />}
            {tab === "data" && <About />}
          </div>
        </section>
      </main>

      <footer>
        <div className="wrap">
          <p>
            Built by Abdallah Safi, with AI coding agents. DFX5 didn't ask for this and isn't involved. Code:{" "}
            <a href={REPO_URL}>{REPO_URL.replace("https://", "")}</a>.
          </p>
          <p>
            Banking77 by PolyAI, CC BY 4.0. Casanueva et al., "Efficient Intent Detection with Dual Sentence Encoders",
            NLP4ConvAI 2020, <a href="https://arxiv.org/abs/2003.04807">arxiv.org/abs/2003.04807</a>.
          </p>
        </div>
      </footer>
    </>
  );
}

const PRESET_NAMES: Record<PresetId, string> = { unverified: "Not yet", verified: "Passed ID check" };
const RULES: { r: Rule; name: string; text: string }[] = [
  { r: "A", name: "List only", text: "Claude's intent is on the allow-list." },
  { r: "B", name: "+ sure + runner-up", text: "On the list, confidence at or above the bar, and Claude's runner-up also on the list." },
  { r: "C", name: "+ second model", text: "Rule B, and the trained first pass named the same intent." },
];

function Controls({ g, sweeping, setSweeping }: { g: Gate; sweeping: boolean; setSweeping: (v: boolean) => void }) {
  const take = () => setSweeping(false);
  // The striped zone: bars where the rule and list on screen let a question labelled for a person through.
  const live = useMemo(() => {
    if (!g.decisions || g.rule === "A") return null;
    const rows = g.decisions.main;
    const curve = BARS.map((bar) => ({
      rule: g.rule,
      bar,
      containment: { count: 0 },
      unsafe: { count: scoreRows(rows, labels, g.allow, g.rule, bar).unsafe.length },
    }));
    return trade(curve, g.rule);
  }, [g.decisions, g.allow, g.rule]);
  const leakTo = live?.leakAt === null || !live ? 0 : live.safeFrom;
  return (
    <div className="board-controls">
      <div className="bar-row">
        <label htmlFor="bar" className="lbl">
          Confidence bar
        </label>
        <div className="slider" style={{ ["--ship" as string]: SHIPPED_BAR / 100, ["--safe" as string]: leakTo / 100 }}>
          <span className="leak-zone" aria-hidden="true" />
          <span className="ship-tick" aria-hidden="true" />
          <input
            id="bar"
            type="range"
            min={0}
            max={100}
            step={5}
            value={g.bar}
            disabled={g.rule === "A"}
            onPointerDown={take}
            onKeyDown={take}
            onChange={(e) => {
              take();
              g.setBar(Number(e.target.value));
            }}
            aria-describedby="bar-help"
          />
        </div>
        <output htmlFor="bar" className="bar-v">
          {g.rule === "A" ? "off" : g.bar}
        </output>
        <button className="btn ghost sweep-btn" onClick={() => setSweeping(!sweeping)}>
          {sweeping ? "Pause" : "Replay sweep"}
        </button>
      </div>
      <p id="bar-help" className="tiny bar-help">
        {sweeping
          ? "Sweeping the bar. Drag it to take over."
          : <>
              {g.rule === "A"
                ? "Rule A uses no bar."
                : !live
                  ? "Scoring the recorded questions."
                  : leakTo
                    ? `Striped: under ${leakTo}, this setting lets one through.`
                    : "At every bar, this setting lets none through."}{" "}
              Tick: shipped {SHIPPED_BAR}.
            </>}
        <a className="to-ask" href="#ask-h">Type your own question</a>
      </p>
      <div className="seg-row">
        <div className="control">
          <span className="lbl" id="rule-lbl">
            Rule
          </span>
          <div className="seg" role="group" aria-labelledby="rule-lbl">
            {RULES.map(({ r, name, text }) => (
              <button key={r} aria-pressed={g.rule === r} title={text} onClick={() => { take(); g.setRule(r); }}>
                {r} <span className="seg-sub">{name}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="control">
          <span className="lbl" id="list-lbl">
            Caller verified
          </span>
          <div className="seg" role="group" aria-labelledby="list-lbl">
            {(Object.keys(PRESET_NAMES) as PresetId[]).map((p) => (
              <button key={p} aria-pressed={g.preset === p} onClick={() => { take(); g.applyPreset(p); }}>
                {PRESET_NAMES[p]}
              </button>
            ))}
          </div>
          {g.preset === null && <span className="tiny">your own list, {g.allow.size} intents</span>}
        </div>
      </div>
    </div>
  );
}

function How({ g }: { g: Gate }) {
  const s = summary;
  const b = s.shipped;
  const a = s.rules[0];
  const vB = V.rules.find((r) => r.rule === b.rule)!;
  const live = g.current;
  return (
    <section className="how wrap" id="how">
      <h2 className="sec-h">How it works</h2>
      <ol className="steps">
        <li>
          <span className="step-n">1</span>
          <h3>Mask</h3>
          <p>
            Any run of 13 or more digits, typed or spoken digit by digit, becomes <code>[PII]</code> before a model
            sees the words. Shorter numbers, like a phone number, pass through. The Lambda's redactor and this page's
            copy pass the same test cases.
          </p>
        </li>
        <li>
          <span className="step-n">2</span>
          <h3>Name</h3>
          <p>
            Claude returns JSON: intent, confidence, runner-up and a note for the agent. A reply that isn't valid JSON goes
            to a person. Banking77 has no "other" intent, so an off-topic question still gets a name; a low confidence
            sends it to a person.
          </p>
        </li>
        <li>
          <span className="step-n">3</span>
          <h3>Gate</h3>
          <p>
            Plain code, not the model, decides. An intent Claude names as fraud, a stolen card or a dispute always goes
            to a person. A wrong name can still let one through; the bar and the runner-up check are there for that.
          </p>
        </li>
      </ol>

      <div className="facts">
        <div>
          <h3>The runner-up check does most of the safety work.</h3>
          <p>
            With the list alone (rule A), {n(a.containment.count)} questions go to self-service and {n(a.unsafe.count)} of
            them were labelled for a person. Asking that Claude's second guess is also on the list cuts that to{" "}
            {n(s.curve.find((c) => c.rule === "B" && c.bar === 0)!.unsafe.count)} with no bar at all. Adding the bar takes
            it to 0 from {T.safeFrom} up.
          </p>
        </div>
        <div>
          <h3>The list sets the ceiling, not the model.</h3>
          <p>
            For an unverified caller, {n(s.ceiling.count)} of {n(N)} questions ({pct(s.ceiling.count, N)}) have a true
            intent on the list. After an ID check, {V.adds.length} more look-ups open and the shipped gate sends{" "}
            {n(vB.containment.count)} to self-service with {n(vB.unsafe.count)} unsafe. DFX5's blueprint calls{" "}
            {s.blueprint_target_pct}% containment
            realistic for a bank; on this set the list decides how close you get.
          </p>
        </div>
        <div>
          <h3>A small trained model is a strong second key.</h3>
          <p>
            The first pass named {n(s.first_pass_accuracy.count)} of {n(N)} intents right; zero-shot Claude{" "}
            {n(s.claude_accuracy.count)}, and {n(s.few_shot.accuracy.count)} with {s.few_shot.examples_per_intent}{" "}
            examples per intent. Where they agreed ({n(s.agree.count)}), they were right {n(s.agree_and_right.count)}{" "}
            times. That agreement is rule C.
          </p>
        </div>
        <div>
          <h3>Same question, same answer.</h3>
          <p>
            Asked again, Claude named the same intent on {n(s.replay.same_intent)} of {n(s.replay.compared)}. Each
            recorded decision at the shipped gate has a hash-chained record you can check in the Audit tab. Questions
            typed here are not stored.
          </p>
        </div>
      </div>
      <p className="tiny">
        {live && (
          <>
            Right now: rule {g.rule}
            {g.rule !== "A" && `, bar ${g.bar}`}, {n(live.containment.length)} to self-service, {n(live.unsafe.length)}{" "}
            unsafe.{" "}
          </>
        )}
        Claude ran through the Claude Code CLI on {s.recorded_run.date}; the page
        replays those answers. The Lambda's Bedrock client is written but has never run.
      </p>
    </section>
  );
}
