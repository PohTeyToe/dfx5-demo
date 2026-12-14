// Every number on the page comes from these files. summary.json is written by scripts/score.py,
// and CI fails if it differs from a re-score of the saved outputs.
import summaryJson from "../data/summary.json";
import allowlistJson from "../../data/allowlist.json";
import verifiedJson from "../../data/allowlist_verified.json";
import labelsJson from "../../data/labels.json";
import promptJson from "../../data/prompt.json";
import type { Decisions } from "./score";
import type { Rule } from "./gate";

export const summary = summaryJson;
export const allowlist = allowlistJson;
export const labels: ReadonlySet<string> = new Set(labelsJson);
export const prompt = promptJson;

export const SHIPPED_RULE = summary.config.rule as Rule;
export const SHIPPED_BAR = summary.config.bar;
export const SHIPPED_ALLOW: ReadonlySet<string> = new Set(
  allowlist.intents.filter((i) => i.route === "self_serve").map((i) => i.intent),
);
export const LOCKED_GROUPS: ReadonlySet<string> = new Set(
  allowlist.groups.filter((g) => g.locked).map((g) => g.id),
);
export const isLocked = (intent: string) => {
  const item = allowlist.intents.find((i) => i.intent === intent);
  return !!item && (item.locked || LOCKED_GROUPS.has(item.group));
};

/** The verified caller preset: the shipped list plus the intents data/allowlist_verified.json adds. */
export const verifiedPreset = verifiedJson;
export const VERIFIED_REASON: ReadonlyMap<string, string> = new Map(verifiedJson.adds.map((a) => [a.intent, a.reason]));
export const VERIFIED_ALLOW: ReadonlySet<string> = new Set([...SHIPPED_ALLOW, ...VERIFIED_REASON.keys()]);
export const PRESETS = { unverified: SHIPPED_ALLOW, verified: VERIFIED_ALLOW } as const;
export type PresetId = keyof typeof PRESETS;

export const BLUEPRINT_URL = "https://www.dfx5.com/insights/amazon-connect-bfsi-deployment-blueprint";
export const REPO_URL = "https://github.com/PohTeyToe/dfx5-demo";

let decisionsPromise: Promise<Decisions> | null = null;
export function loadDecisions(): Promise<Decisions> {
  decisionsPromise ??= fetch("/decisions.json").then((r) => {
    if (!r.ok) throw new Error(`decisions.json: HTTP ${r.status}`);
    return r.json() as Promise<Decisions>;
  });
  return decisionsPromise;
}
