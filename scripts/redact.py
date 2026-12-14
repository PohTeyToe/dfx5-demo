"""Card number redaction, run before any prompt is built.

One rule: read the text as runs of digits, where a digit is a numeral or a spoken digit word
("zero" or "oh" for 0, "one" ... "nine"), and any number of separator characters may sit between
two digits (whitespace of any kind including line breaks and non-breaking spaces, hyphens and
dashes, dots, slashes, underscores, commas, semicolons, colons). Every run of 13 or more digits
is masked whole as [PII] (the Contact Lens token style), whatever its checksum. So a card with
extra digits around it, a misheard card that fails Luhn, and a card read out digit by digit are
all masked, and no digit of the run is left beside the mask.

A run of under 13 digits (a phone number, date, amount, time) is never touched. Any longer
number is masked too, card or not: an account or order number, or a list of amounts joined by
commas. Text shaped like a UUID is skipped, so session ids are not read as digits.

The stored-data scan uses luhn_hits, a separate check: it counts Luhn-valid 13 to 19 digit
stretches, so it does not just repeat the masking rule.

Not covered: a card split across two separate messages (each call sees one utterance),
"double four" or "four hundred" style shorthand, and digits written with letters inside the run
("4111 x 1111").
"""
import re

TOKEN = "[PII]"
WORDS = {"zero": "0", "oh": "0", "one": "1", "two": "2", "three": "3", "four": "4",
         "five": "5", "six": "6", "seven": "7", "eight": "8", "nine": "9"}
MIN_LEN, MAX_LEN = 13, 19
# A digit: a numeral, or a digit word. A word joined to a letter ("someone" has no "one") is skipped
# in _runs with str.isalpha(), the same letter test as the page's \p{L}.
_DIGIT = re.compile(r"\d|(?:" + "|".join(WORDS) + r")", re.IGNORECASE)
# What may sit between two digits of one run: whitespace, hyphens and dashes (U+2010 to U+2015,
# minus sign U+2212), and . / _ , ; :
_SEP = re.compile(r"[\s\-‐-―−./_,;:]*")
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.IGNORECASE)


def luhn_ok(digits):
    if not (digits.isascii() and digits.isdigit()) or len(digits) < MIN_LEN:
        return False
    total = 0
    for i, ch in enumerate(reversed(digits)):
        d = int(ch)
        if i % 2 == 1:
            d *= 2
            if d > 9:
                d -= 9
        total += d
    return total % 10 == 0


def _digit(tok):
    """0-9 for a numeral of any script or a digit word in any case form the pattern matched."""
    if tok.isdecimal():
        return str(int(tok))  # int() maps any Unicode decimal to 0-9
    # IGNORECASE also matches forms such as a dotless i ("f\u0131ve"), so look the word up the same way.
    return next(v for k, v in WORDS.items() if re.fullmatch(k, tok, re.IGNORECASE))


def _runs(text):
    """Runs of digits as lists of (digit, start, end), joined by separator-only gaps."""
    skip = [(m.start(), m.end()) for m in _UUID.finditer(text)]
    run, prev_end = [], None
    for m in _DIGIT.finditer(text):
        if any(a <= m.start() < b for a, b in skip):
            continue
        a, b = m.start(), m.end()
        if not m.group(0).isdecimal() and ((a and text[a - 1].isalpha()) or (b < len(text) and text[b].isalpha())):
            continue  # a digit word inside a longer word
        digit = _digit(m.group(0))
        if run and not _SEP.fullmatch(text, prev_end, m.start()):
            yield run
            run = []
        run.append((digit, m.start(), m.end()))
        prev_end = m.end()
    if run:
        yield run


def _mask_spans(text):
    """(start, end) of every run of 13 or more digits."""
    return [(run[0][1], run[-1][2]) for run in _runs(text) if len(run) >= MIN_LEN]


def _luhn_spans(text):
    """(start, end) of every Luhn-valid 13 to 19 digit stretch, overlapping stretches merged."""
    spans = []
    for run in _runs(text):
        digits = "".join(d for d, _, _ in run)
        for i in range(len(run) - MIN_LEN + 1):
            for j in range(i + MIN_LEN, min(i + MAX_LEN, len(run)) + 1):
                if luhn_ok(digits[i:j]):
                    start, end = run[i][1], run[j - 1][2]
                    if spans and start <= spans[-1][1]:
                        spans[-1] = (spans[-1][0], max(spans[-1][1], end))
                    else:
                        spans.append((start, end))
    return spans


def redact(text):
    out, last = [], 0
    for start, end in _mask_spans(text):
        out.append(text[last:start] + TOKEN)
        last = end
    return "".join(out) + text[last:]


def luhn_hits(text):
    """Luhn-valid card-length stretches left in text (0 means nothing card-like). The stored-data scan uses this."""
    return len(_luhn_spans(text))
