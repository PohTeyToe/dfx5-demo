// TypeScript twin of scripts/redact.py for the page's own-question box. Same rule: read digits as
// numerals or spoken words, through any separators; mask every run of 13 or more digits whole as
// [PII]. redact.test.ts checks it against the 40 mock card questions and the Python cases.
export const TOKEN = "[PII]";
const WORDS: Record<string, string> = {
  zero: "0", oh: "0", one: "1", two: "2", three: "3", four: "4",
  five: "5", six: "6", seven: "7", eight: "8", nine: "9",
};
const MIN_LEN = 13;
const MAX_LEN = 19;
// A digit: a decimal numeral of any script, or a digit word not joined to another letter. Python's
// IGNORECASE also lets a dotted or dotless capital or small i stand for "i"; JavaScript's does not,
// so those two are spelled out (the long s in "\u017Fix" folds to "s" in both).
const WORD = (w: string) => w.replaceAll("i", "[i\u0130\u0131]");
const DIGIT = new RegExp(`\\p{Nd}|(?:${Object.keys(WORDS).map(WORD).join("|")})`, "giu");
const LETTER = /\p{L}/u;
/** The whole character (one code point, surrogate pairs kept together) at or just before an index. */
const charAt = (t: string, i: number) => (i < t.length ? String.fromCodePoint(t.codePointAt(i)!) : "");
const charBefore = (t: string, i: number) =>
  i <= 0 ? "" : i >= 2 && /[\udc00-\udfff]/.test(t[i - 1]) && /[\ud800-\udbff]/.test(t[i - 2]) ? t.slice(i - 2, i) : t[i - 1];
// Exactly the characters Python's str.isspace() (and so re's \s) counts as whitespace. JavaScript's
// \s differs (it adds U+FEFF and drops U+001C to U+001F and U+0085), so the set is spelled out.
export const WHITESPACE = "\t\n\v\f\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000";
// What may sit between two digits of one run: whitespace, hyphens and dashes, and . / _ , ; :
const SEP = /^[\t\n\v\f\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\-\u2010-\u2015\u2212./_,;:]*$/u;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/giu;

/** 0-9 for a digit word in any case form the pattern matched. */
function wordValue(tok: string): string {
  return WORDS[tok.replace(/[\u0130\u0131]/gu, "i").replace(/\u017f/giu, "s").toLowerCase()];
}

/** Value of one Unicode decimal digit. Nd characters come in whole sets of ten, some sets right
 * next to each other, so walk back to the start of the unbroken run and count in tens from there. */
function digitValue(ch: string): string {
  const cp = ch.codePointAt(0)!;
  let start = cp;
  while (/\p{Nd}/u.test(String.fromCodePoint(start - 1))) start--;
  return String((cp - start) % 10);
}

/** Python's str.strip() == "" test, with Python's whitespace. */
const BLANK = new RegExp(`^[${WHITESPACE}]*$`, "u");
export const isBlank = (text: string) => BLANK.test(text);

export function luhnOk(digits: string): boolean {
  if (!/^[0-9]+$/.test(digits) || digits.length < MIN_LEN) return false;
  let total = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    total += d;
  }
  return total % 10 === 0;
}

type Digit = [digit: string, from: number, to: number];

function runs(text: string): Digit[][] {
  const skip = [...text.matchAll(UUID)].map((m) => [m.index!, m.index! + m[0].length]);
  const out: Digit[][] = [];
  let run: Digit[] = [];
  let prevEnd = 0;
  for (const m of text.matchAll(DIGIT)) {
    const at = m.index!;
    if (skip.some(([a, b]) => a <= at && at < b)) continue;
    const tok = m[0];
    const numeral = /^\p{Nd}$/u.test(tok);
    // A digit word inside a longer word ("someone"), the same letter test as Python's str.isalpha().
    if (!numeral && (LETTER.test(charBefore(text, at)) || LETTER.test(charAt(text, at + tok.length)))) continue;
    const digit = numeral ? digitValue(tok) : wordValue(tok);
    if (run.length && !SEP.test(text.slice(prevEnd, at))) {
      out.push(run);
      run = [];
    }
    run.push([digit, at, at + tok.length]);
    prevEnd = at + tok.length;
  }
  if (run.length) out.push(run);
  return out;
}

/** Every run of 13 or more digits, masked whole. */
function maskSpans(text: string): [number, number][] {
  return runs(text)
    .filter((run) => run.length >= MIN_LEN)
    .map((run) => [run[0][1], run[run.length - 1][2]]);
}

/** Luhn-valid 13 to 19 digit stretches, overlapping ones merged: the stored-data scan's check. */
function luhnSpans(text: string): [number, number][] {
  const spans: [number, number][] = [];
  for (const run of runs(text)) {
    const digits = run.map((d) => d[0]).join("");
    for (let i = 0; i + MIN_LEN <= run.length; i++) {
      for (let j = i + MIN_LEN; j <= Math.min(i + MAX_LEN, run.length); j++) {
        if (!luhnOk(digits.slice(i, j))) continue;
        const from = run[i][1];
        const to = run[j - 1][2];
        const last = spans[spans.length - 1];
        if (last && from <= last[1]) last[1] = Math.max(last[1], to);
        else spans.push([from, to]);
      }
    }
  }
  return spans;
}

export function redact(text: string): string {
  let out = "";
  let last = 0;
  for (const [from, to] of maskSpans(text)) {
    out += text.slice(last, from) + TOKEN;
    last = to;
  }
  return out + text.slice(last);
}

export const luhnHits = (text: string) => luhnSpans(text).length;
