// The first pass, run in the browser on a visitor's own question. The model file is written by
// scripts/export_firstpass.py from the same pipeline as scripts/firstpass.py: TF-IDF over word
// 1-2 grams (lowercase, sublinear tf, l2 norm) into multinomial logistic regression.
// firstpass.test.ts checks it names the recorded first pass's intent on all 810 saved questions.

export interface FirstPassModel {
  classes: string[];
  terms: string[];
  idf: number[];
  /** w[term] = [class, weight in hundredths, class, weight, ...] */
  w: number[][];
  intercept: number[];
}

export interface Ranked {
  intent: string;
  p: number;
}

export interface FirstPass {
  rank: (text: string) => Ranked[];
}

// scikit-learn's default token pattern \b\w\w+\b: runs of two or more word characters.
const TOKEN = /[\p{L}\p{N}_]{2,}/gu;

export function tokens(text: string): string[] {
  const words = text.toLowerCase().match(TOKEN) ?? [];
  const out = [...words];
  for (let i = 0; i + 1 < words.length; i++) out.push(`${words[i]} ${words[i + 1]}`);
  return out;
}

export function buildFirstPass(m: FirstPassModel): FirstPass {
  const index = new Map(m.terms.map((t, i) => [t, i]));
  return {
    rank(text) {
      const tf = new Map<number, number>();
      for (const t of tokens(text)) {
        const i = index.get(t);
        if (i !== undefined) tf.set(i, (tf.get(i) ?? 0) + 1);
      }
      const x = new Map<number, number>();
      let norm = 0;
      for (const [i, c] of tf) {
        const v = (1 + Math.log(c)) * m.idf[i];
        x.set(i, v);
        norm += v * v;
      }
      norm = Math.sqrt(norm) || 1;
      const z = [...m.intercept];
      for (const [i, v] of x) {
        const row = m.w[i];
        for (let k = 0; k < row.length; k += 2) z[row[k]] += (v / norm) * (row[k + 1] / 100);
      }
      const max = Math.max(...z);
      const e = z.map((s) => Math.exp(s - max));
      const sum = e.reduce((a, b) => a + b, 0);
      return e
        .map((v, k) => ({ intent: m.classes[k], p: v / sum }))
        .sort((a, b) => b.p - a.p);
    },
  };
}

let modelPromise: Promise<FirstPass> | null = null;
export function loadFirstPass(): Promise<FirstPass> {
  modelPromise ??= fetch("/firstpass_model.json")
    .then((r) => {
      if (!r.ok) throw new Error(`firstpass_model.json: HTTP ${r.status}`);
      return r.json() as Promise<FirstPassModel>;
    })
    .then(buildFirstPass)
    .catch((e: unknown) => {
      modelPromise = null; // a failed load can be retried
      throw e;
    });
  return modelPromise;
}
