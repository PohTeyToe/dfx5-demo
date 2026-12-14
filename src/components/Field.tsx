import { useEffect, useMemo, useRef, useState } from "react";
import { decide, type Parsed } from "../lib/gate";
import { labels } from "../lib/data";
import { n, pct } from "../lib/format";
import type { Gate } from "../lib/useGate";
import type { Row } from "../lib/score";

// The 770 recorded questions as dots, sorted into two lanes by the gate on screen.
// Two drawing widths: wide screens get 54 columns, phones 30, so dots and labels stay readable.
const WIDE = 600;
const NARROW = 340;
const PITCH = 11;
const colsFor = (w: number) => Math.floor((w - 4) / PITCH);
const R = 3.9;
const LANE_HEAD = 30;
const LANE_GAP = 22;
const MIN_TOP_ROWS = 3;

export type Kind = "served" | "unsafe" | "wrong" | "held" | "person";

interface Placed {
  row: Row;
  kind: Kind;
  x: number;
  y: number;
}

function classify(r: Row, g: Gate): Kind {
  const [route] = decide(g.rule, r.parsed, labels, g.allow, g.bar, r.fp.intent);
  if (route === "self_serve") {
    if (!g.allow.has(r.label)) return "unsafe";
    return (r.parsed as Parsed).intent === r.label ? "served" : "wrong";
  }
  return g.allow.has(r.label) ? "held" : "person";
}

const conf = (r: Row) => (r.parsed as Parsed | null)?.confidence ?? -1;

export function layout(rows: Row[], g: Gate, W = WIDE) {
  const COLS = colsFor(W);
  const kinds = rows.map((r) => ({ r, k: classify(r, g) }));
  const top = kinds.filter((d) => d.k === "served" || d.k === "unsafe" || d.k === "wrong");
  const bottom = kinds.filter((d) => d.k === "held" || d.k === "person");
  // Highest confidence first, so a moving bar takes dots from the end of one lane to the start of the next.
  const byConf = (a: { r: Row }, b: { r: Row }) => conf(b.r) - conf(a.r) || a.r.id.localeCompare(b.r.id);
  top.sort(byConf);
  // Held back (on the list, under the bar) first, then the ones that always needed a person.
  bottom.sort((a, b) => (a.k === b.k ? byConf(a, b) : a.k === "held" ? -1 : 1));
  const topRows = Math.max(MIN_TOP_ROWS, Math.ceil(top.length / COLS));
  const bottomY = LANE_HEAD + topRows * PITCH + LANE_GAP + LANE_HEAD;
  const placed: Placed[] = [];
  top.forEach((d, i) => placed.push({ row: d.r, kind: d.k, x: 2 + R + (i % COLS) * PITCH, y: LANE_HEAD + R + Math.floor(i / COLS) * PITCH }));
  bottom.forEach((d, i) => placed.push({ row: d.r, kind: d.k, x: 2 + R + (i % COLS) * PITCH, y: bottomY + R + Math.floor(i / COLS) * PITCH }));
  // Room for every question in the bottom lane, so the figure keeps its height as dots move.
  const height = bottomY + Math.ceil(rows.length / COLS) * PITCH + 4;
  return {
    placed,
    height,
    bottomHeadY: bottomY - LANE_HEAD,
    counts: {
      top: top.length,
      unsafe: top.filter((d) => d.k === "unsafe").length,
      wrong: top.filter((d) => d.k === "wrong").length,
      held: bottom.filter((d) => d.k === "held").length,
      bottom: bottom.length,
    },
  };
}

export default function Field({ g, selectedId, onPick }: { g: Gate; selectedId: string | null; onPick: (r: Row) => void }) {
  const rows = g.decisions?.main ?? null;
  const [hover, setHover] = useState<Placed | null>(null);
  const box = useRef<HTMLElement>(null);
  const [W, setW] = useState(WIDE);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width < 520 ? NARROW : WIDE));
    ro.observe(el);
    return () => ro.disconnect();
  }, [rows]); // the figure only exists once the questions have loaded
  const L = useMemo(() => (rows ? layout(rows, g, W) : null), [rows, g, W]);

  if (!rows || !L) {
    return <div className="field-skeleton" aria-busy="true">{g.error ? `Could not load the recorded questions: ${g.error}` : "Loading the recorded questions"}</div>;
  }
  const N = rows.length;
  const c = L.counts;
  return (
    <figure className="field" ref={box}>
      <svg
        viewBox={`0 0 ${W} ${L.height}`}
        role="img"
        aria-label={`${c.top} of ${N} questions routed to self-service, ${c.unsafe} of them labelled for a person; ${c.bottom} routed to a person. Pick a recorded question with the "A real one" button.`}
        onMouseLeave={() => setHover(null)}
      >
        <text className="lane-head" x={2} y={18}>
          Self-service <tspan className="lane-n">{n(c.top)}</tspan>
          <tspan className="lane-pct"> {pct(c.top, N)}</tspan>
          {c.unsafe > 0 && <tspan className="lane-bad"> {n(c.unsafe)} labelled for a person</tspan>}
        </text>
        <text className="lane-head" x={2} y={L.bottomHeadY + 18}>
          To a person <tspan className="lane-n">{n(c.bottom)}</tspan>
          <tspan className="lane-pct"> {n(c.held)} were on the list</tspan>
        </text>
        {L.placed.map((p) => (
          <circle
            key={p.row.id}
            className={`dot ${p.kind}${p.row.id === selectedId ? " sel" : ""}`}
            r={R}
            cx={0}
            cy={0}
            style={{ transform: `translate(${p.x}px, ${p.y}px)` }}
            onMouseEnter={() => setHover(p)}
            onClick={() => onPick(p.row)}
          />
        ))}
      </svg>
      {hover && (
        <div
          className="dot-tip"
          style={{ left: `${(100 * hover.x) / W}%`, top: `${(100 * hover.y) / L.height}%` }}
          aria-hidden="true"
        >
          <span className="q">"{hover.row.text}"</span>
          <span className="m">
            Claude: {(hover.row.parsed as Parsed | null)?.intent?.replaceAll("_", " ") ?? "unreadable"}, {conf(hover.row)}
          </span>
        </div>
      )}
      <figcaption className="legend-row">
        <span><i className="sw served" />self-service, right topic</span>
        <span><i className="sw wrong" />self-service, wrong topic on the list</span>
        <span><i className="sw unsafe" />self-service, labelled for a person</span>
        <span><i className="sw held" />to a person, was on the list</span>
        <span><i className="sw person" />to a person, labelled for one</span>
      </figcaption>
    </figure>
  );
}
