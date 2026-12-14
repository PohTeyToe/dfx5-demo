import { useEffect } from "react";
import { SHIPPED_BAR } from "./data";

// The opening sweep: the bar walks up to 100, down to 40, and back to the shipped bar, then
// repeats, so the 770 dots re-sort and the first unsafe ones appear without anyone touching it.
const up = (a: number, b: number) => Array.from({ length: (b - a) / 5 + 1 }, (_, i) => a + i * 5);
const down = (a: number, b: number) => up(b, a).reverse();
const hold = (v: number, k: number) => Array<number>(k).fill(v);

export const SWEEP = [
  ...up(SHIPPED_BAR, 100), ...hold(100, 2),
  ...down(95, 40), ...hold(40, 5),
  ...up(45, SHIPPED_BAR), ...hold(SHIPPED_BAR, 6),
];
const STEP_MS = 420;

export function useSweep(active: boolean, setBar: (b: number) => void) {
  useEffect(() => {
    if (!active) return;
    let i = 0;
    const id = window.setInterval(() => {
      setBar(SWEEP[i % SWEEP.length]);
      i++;
    }, STEP_MS);
    return () => window.clearInterval(id);
  }, [active, setBar]);
}
