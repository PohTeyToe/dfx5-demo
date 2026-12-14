import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { labels, summary } from "../lib/data";
import { n, pct } from "../lib/format";
import { BARS, scoreRows } from "../lib/score";
import type { Gate } from "../lib/useGate";

interface Pt {
  rule: "B" | "C";
  bar: number;
  contained: number;
  unsafe: number;
}

const M = { l: 40, r: 10, t: 14, b: 40 };
const N = summary.dataset.questions;
const COLOR = { B: "var(--series-b)", C: "var(--series-c)" } as const;

/**
 * Containment at every confidence bar for rules B and C, on the allow-list on screen. A point is
 * drawn red when that setting self-served at least one unsafe call; hover for the count.
 */
export default function Curve({ g }: { g: Gate }) {
  const [hover, setHover] = useState<Pt | null>(null);
  // Draw at the real pixel width so text stays readable on a phone.
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(720);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(300, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [g.decisions]); // the box only exists once the decisions have loaded
  const H = W < 520 ? 230 : 280;

  const pts = useMemo(() => {
    if (!g.decisions) return null;
    const rows = g.decisions.main;
    const series = (rule: "B" | "C"): Pt[] =>
      BARS.map((bar) => {
        const s = scoreRows(rows, labels, g.allow, rule, bar);
        return { rule, bar, contained: s.containment.length, unsafe: s.unsafe.length };
      });
    const a = scoreRows(rows, labels, g.allow, "A", 0);
    return { B: series("B"), C: series("C"), A: { contained: a.containment.length, unsafe: a.unsafe.length } };
  }, [g.decisions, g.allow]);

  if (!pts) return <div className="skeleton" aria-label="Loading the chart" />;

  const target = summary.blueprint_target_pct;
  const ceil = g.ceilingCount ?? 0;
  // Scale to the data: the highest of the target, the ceiling and every point, rounded up to 10%.
  const top = Math.max(target, (100 * Math.max(ceil, pts.A.contained, ...pts.B.map((p) => p.contained))) / N);
  const yMax = Math.min(100, Math.ceil((top + 2) / 10) * 10);
  const yTicks = Array.from({ length: yMax / 10 + 1 }, (_, i) => i * 10);
  const x = (bar: number) => M.l + (bar / 100) * (W - M.l - M.r);
  const yPct = (p: number) => M.t + (1 - p / yMax) * (H - M.t - M.b);
  const y = (c: number) => yPct((100 * c) / N);
  const path = (ps: Pt[]) => ps.map((p, i) => `${i ? "L" : "M"}${x(p.bar).toFixed(1)},${y(p.contained).toFixed(1)}`).join("");
  const cur = g.rule === "A" ? undefined : pts[g.rule].find((p) => p.bar === g.bar);
  const tip = (p: Pt) =>
    `Rule ${p.rule}, bar ${p.bar}: ${n(p.contained)} contained (${pct(p.contained, N)}), ${n(p.unsafe)} unsafe`;
  const firstSafe = (ps: Pt[]) => ps.find((p) => p.unsafe === 0 && ps.every((q) => q.bar < p.bar || q.unsafe === 0));

  const choose = (p: Pt) => {
    g.setRule(p.rule);
    g.setBar(p.bar);
  };
  // The point nearest the pointer: the closest bar, then whichever of B and C is closer vertically.
  const nearest = (e: PointerEvent<SVGRectElement> | MouseEvent<SVGRectElement>): Pt => {
    const r = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const py = ((e.clientY - r.top) / r.height) * H;
    const i = Math.max(0, Math.min(BARS.length - 1, Math.round(((px - M.l) / (W - M.l - M.r)) * (BARS.length - 1))));
    const [b, c] = [pts.B[i], pts.C[i]];
    return Math.abs(y(b.contained) - py) <= Math.abs(y(c.contained) - py) ? b : c;
  };

  const safeB = firstSafe(pts.B);
  const safeC = firstSafe(pts.C);

  return (
    <figure className="chart-wrap" style={{ margin: "18px 0 22px" }}>
      <p className="chart-title">Containment at each confidence bar, rules B and C</p>
      <p className="tiny" style={{ margin: 0 }}>
        Red points self-served at least one unsafe call; hover for counts, click or tap to use that setting, or use the
        table under the chart. Current setting ringed. Rule A ignores the bar: {n(pts.A.contained)} contained ({pct(pts.A.contained, N)}), {n(pts.A.unsafe)} unsafe.
      </p>
      <div style={{ position: "relative" }} ref={box}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Line chart of containment at each confidence bar for rules B and C">
          {yTicks.map((t) => (
            <g key={t}>
              <line x1={M.l} x2={W - M.r} y1={yPct(t)} y2={yPct(t)} stroke="var(--line)" strokeWidth={1} />
              <text x={M.l - 8} y={yPct(t) + 4} textAnchor="end" fontSize={11} fill="var(--ink-3)">
                {t}%
              </text>
            </g>
          ))}
          {[0, 20, 40, 60, 80, 100].map((t) => (
            <text key={t} x={x(t)} y={H - M.b + 18} textAnchor="middle" fontSize={11} fill="var(--ink-3)">
              {t}
            </text>
          ))}
          <text x={(M.l + W - M.r) / 2} y={H - 4} textAnchor="middle" fontSize={11.5} fill="var(--ink-2)">
            Confidence bar
          </text>

          <line x1={M.l} x2={W - M.r} y1={yPct(target)} y2={yPct(target)} stroke="var(--ink)" strokeWidth={1.5} />
          <text x={W - M.r} y={yPct(target) - 6} textAnchor="end" fontSize={11.5} fill="var(--ink)">
            Blueprint target {target}%
          </text>
          <line x1={M.l} x2={W - M.r} y1={y(ceil)} y2={y(ceil)} stroke="var(--ink-2)" strokeWidth={1.5} strokeDasharray="5 4" />
          <text x={W - M.r} y={y(ceil) - 6} textAnchor="end" fontSize={11.5} fill="var(--ink-2)">
            Ceiling {pct(ceil, N)}
          </text>

          {(["B", "C"] as const).map((r) => (
            <path key={r} d={path(pts[r])} fill="none" stroke={COLOR[r]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {(["B", "C"] as const).map((r) =>
            pts[r].map((p) => (
              <circle
                key={`${r}${p.bar}`}
                cx={x(p.bar)}
                cy={y(p.contained)}
                r={p.unsafe ? 4.5 : 3.5}
                fill={p.unsafe ? "var(--unsafe)" : COLOR[r]}
                stroke="var(--paper)"
                strokeWidth={2}
              />
            )),
          )}
          {cur && <circle cx={x(cur.bar)} cy={y(cur.contained)} r={9} fill="none" stroke="var(--ink)" strokeWidth={2} />}

          {/* One hit area over the whole plot: the nearest point follows the pointer, so a tap anywhere works.
              Keyboard and screen reader users get the same settings as buttons in the table below. */}
          <rect
            x={M.l}
            y={M.t}
            width={W - M.l - M.r}
            height={H - M.t - M.b}
            fill="transparent"
            style={{ cursor: "pointer" }}
            onPointerMove={(e) => setHover(nearest(e))}
            onPointerLeave={() => setHover(null)}
            onClick={(e) => choose(nearest(e))}
          />
        </svg>
        {hover && (
          <div className="tooltip" style={{ left: `${(x(hover.bar) / W) * 100}%`, top: `${(y(hover.contained) / H) * 100}%` }}>
            {tip(hover)}
          </div>
        )}
      </div>
      <div className="legend">
        <span>
          <i style={{ background: "var(--series-b)" }} />
          Rule B
        </span>
        <span>
          <i style={{ background: "var(--series-c)" }} />
          Rule C (two keys)
        </span>
        <span>
          <i className="dot" style={{ background: "var(--unsafe)" }} />
          At least one unsafe call
        </span>
      </div>
      <p className="small muted" style={{ margin: "10px 0 0" }}>
        {safeB
          ? `Rule B has no unsafe call from bar ${safeB.bar} up (${n(safeB.contained)} contained there). `
          : "Rule B has an unsafe call at every bar. "}
        {safeC
          ? safeC.bar === 0
            ? `Rule C has none at any bar; its most containment is ${n(pts.C[0].contained)} at bar 0.`
            : `Rule C has none from bar ${safeC.bar} up (${n(safeC.contained)} contained there).`
          : "Rule C has an unsafe call at every bar."}
      </p>
      <details className="more">
        <summary>Show as a table, with a button per setting</summary>
        <div className="scroll-x">
          <table className="table curve-table">
            <thead>
              <tr>
                <th className="n">Bar</th>
                <th className="n">B contained</th>
                <th className="n">B unsafe</th>
                <th className="n">C contained</th>
                <th className="n">C unsafe</th>
                <th>Use</th>
              </tr>
            </thead>
            <tbody>
              {pts.B.map((b, i) => (
                <tr key={b.bar}>
                  <td className="n">{b.bar}</td>
                  <td className="n">{n(b.contained)}</td>
                  <td className="n">{n(b.unsafe)}</td>
                  <td className="n">{n(pts.C[i].contained)}</td>
                  <td className="n">{n(pts.C[i].unsafe)}</td>
                  <td className="use">
                    {[b, pts.C[i]].map((p) => (
                      <button
                        key={p.rule}
                        className="btn"
                        aria-pressed={cur?.rule === p.rule && cur.bar === p.bar}
                        aria-label={`Use rule ${p.rule} at bar ${p.bar}`}
                        onClick={() => choose(p)}
                      >
                        {p.rule}
                      </button>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
