const nf = new Intl.NumberFormat("en-US");

export const n = (x: number) => nf.format(x);

/** Percentage of count over total, one decimal, computed from the counts shown beside it. */
export const pct = (count: number, total: number) =>
  total ? `${(Math.round((1000 * count) / total) / 10).toFixed(1)}%` : "n/a";

export const ms = (x: number) => `${nf.format(x)} ms`;

export const routeLabel = (r: string) => (r === "self_serve" ? "self-serve" : "agent");
