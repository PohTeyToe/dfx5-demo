"""Write tests/redact_cases.json: inputs and what scripts/redact.py makes of them.

The page's TypeScript twin (src/lib/redact.ts) must give the same output for every case, and
tests/test_redact.py checks this file still matches the Python. Standard library only.

Run: python -I scripts/redact_cases.py
"""
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DEMO  # noqa: E402
from redact import WORDS, redact  # noqa: E402

VISA = "4111111111111111"
SEPS = [" ", "\t", "\u00a0", "\n", "\r\n", "-", "\u2013", "\u2014", "\u2212", ".", "/", "_", ",", ";", ":"]
FIXED = [
    "card 4111 1111 1111 1111 2026",
    "card 41111111111111112026",
    "card 99" + VISA + " please",
    "ref 7 4111-1111-1111-1111 exp 12/28",
    "card 5555 5555 5555 4444 0 please",
    "card four one one one  one one one one, one one one one - one one one one please",
    "card FOUR\tone one one one one one one one one one one one one one one please",
    "card 4 one 1 one 1111 one one one 1 1 1 one 1 please",
    "card oh four one one one one one one one one one one one one one one one please",
    "4111 1111 1111 1111 and five five five five five five five five five five five five four four four four",
    "call me at +1 (416) 555-0199 or 416.555.0199",
    "it was on 12/10/2026, or 2026-12-10 at 10:30",
    "I paid $1,234.56 and then 89.99",
    "order 1234567812345678",
    "session e4a162e3-bd3d-4e54-af8b-937cac93b3e6",
    "Oh no, someone took one of my two cards",
    "order 1234567890123456",
    "card \uff14\uff11\uff11\uff11 1111 1111 1111 please",
    "card \u0664\u0661\u0661\u0661 1111 1111 1111 please",
    "my card 4111 1111 1111 1111 got declined",
    "card 4111 1111 1111 1112 declined",
    "5412 7534 1234 5678",
    "acct 123456789012 and 1234567890123",
    "card f\u0131ve five five five five five five five five five five five four four four four",
    "card \u017Fix six six six six six six six six six six six six six six six",
    "4111\u00851111\u00851111\u00851111",
    "4111\ufeff1111\ufeff1111\ufeff1111",
    "4111\u001c1111\u001f1111\u30001111",
    "".join(chr(0x1D7D8 + int(d)) for d in "4111111111111111"),
    "\u0085",
    "\ufeff",
    "\u00b2four " + "two " * 12,
    "\u2160four " + "two " * 12 + "\u00b2",
    "someone took two of my cards, one four four four",
    "\U0001D400four " + "two " * 12 + "\U0001D400",
]


def cases():
    rng = random.Random(20261213)
    spoken = [w for w in WORDS if w != "oh"]
    pieces = list("0123456789") * 3 + spoken + ["oh"] + SEPS + ["x", "card", "!"]
    soup = []
    for _ in range(400):
        soup.append("".join(rng.choice(pieces) + rng.choice(["", " "]) for _ in range(rng.randint(10, 60))))
    return [[t, redact(t)] for t in FIXED + soup]


def main():
    dest = DEMO / "tests" / "redact_cases.json"
    dest.write_text(json.dumps(cases(), ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
    print("wrote", dest)


if __name__ == "__main__":
    main()
