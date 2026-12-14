"""Step 4. Build the 40 mock questions: real Banking77 questions with a public test card
number added in one of three forms (digits, spaced digits, spoken words), then redacted.

Every record is flagged "mock": true. Card numbers are well-known public test numbers.

Run: python -I scripts/mock_cards.py
"""
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import MOCK_SEED, read_json, write_json  # noqa: E402
from redact import luhn_hits, luhn_ok, redact  # noqa: E402

TEST_CARDS = ["4111111111111111", "5555555555554444", "378282246310005", "4242424242424242"]
SPOKEN = {"0": "oh", "1": "one", "2": "two", "3": "three", "4": "four", "5": "five",
          "6": "six", "7": "seven", "8": "eight", "9": "nine"}
FORMS = ["digits", "spaced", "spoken"]


def render(card, form):
    if form == "digits":
        return card
    if form == "spaced":
        groups = [card[:4], card[4:10], card[10:]] if len(card) == 15 else [card[i:i + 4] for i in range(0, len(card), 4)]
        return " ".join(groups)
    return " ".join(SPOKEN[d] for d in card)


def main():
    assert all(luhn_ok(c) for c in TEST_CARDS)
    items = read_json("sample.json")["items"]
    rng = random.Random(MOCK_SEED)
    picked = sorted(rng.sample(items, 40), key=lambda x: x["id"])
    out = []
    for n, it in enumerate(picked):
        form = FORMS[n % 3]
        card = TEST_CARDS[n % 4]
        shown = render(card, form)
        text = f"{it['text'].rstrip()} My card number is {shown}."
        red = redact(text)
        assert "[PII]" in red and luhn_hits(red) == 0, (form, text, red)
        out.append({"id": f"m{n:02d}", "source_id": it["id"], "mock": True, "tag": "Mock: test card number added",
                    "form": form, "test_card": card, "text_with_card": text, "redacted_text": red,
                    "label": it["label"]})
    write_json("mock_cards.json", {
        "mock": True,
        "note": "40 real Banking77 test questions with a public test card number appended, then redacted before any prompt was built.",
        "seed": MOCK_SEED,
        "template": "{question} My card number is {card}.",
        "test_cards": TEST_CARDS,
        "items": out,
    }, indent=1)
    print("mock", len(out), {f: sum(o["form"] == f for o in out) for f in FORMS})


if __name__ == "__main__":
    main()
