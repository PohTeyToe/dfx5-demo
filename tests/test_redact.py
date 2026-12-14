import random

import pytest

from conftest import read
from redact import WORDS, luhn_hits, luhn_ok, redact

MOCK = read("data/mock_cards.json")["items"]
VISA = "4111111111111111"
AMEX = "378282246310005"
SPOKEN = {v: k for k, v in WORDS.items() if k != "oh"}

# Every separator the redactor promises to read through.
SEPARATORS = {
    "space": " ", "tab": "\t", "nbsp": " ", "newline": "\n", "crlf": "\r\n",
    "hyphen": "-", "en dash": "–", "em dash": "—", "minus": "−",
    "dot": ".", "slash": "/", "underscore": "_", "comma": ",",
}


def grouped(card, sizes, sep):
    out, i = [], 0
    for n in sizes:
        out.append(card[i:i + n])
        i += n
    return sep.join(out)


@pytest.mark.parametrize("form", ["digits", "spaced", "spoken"])
def test_every_card_form_is_masked(form):
    items = [m for m in MOCK if m["form"] == form]
    assert items, form
    for m in items:
        assert luhn_hits(m["text_with_card"]) == 1
        out = redact(m["text_with_card"])
        assert "[PII]" in out
        assert luhn_hits(out) == 0
        assert out == m["redacted_text"]


@pytest.mark.parametrize("name", SEPARATORS)
def test_any_run_of_any_separator(name):
    """Runs of 1 to 20 of each separator, between groups and between every digit."""
    for k in range(1, 21):
        sep = SEPARATORS[name] * k
        for card, sizes in ((VISA, (4, 4, 4, 4)), (AMEX, (4, 6, 5)), (VISA, (1,) * 16)):
            text = f"card {grouped(card, sizes, sep)} please"
            assert redact(text) == "card [PII] please", (name, k, sizes)
            assert luhn_hits(text) == 1


def test_mixed_separators():
    seps = list(SEPARATORS.values())
    text = "card " + "".join(d + seps[i % len(seps)] * (i % 4 + 1) for i, d in enumerate(VISA[:-1])) + VISA[-1]
    assert redact(text + " please") == "card [PII] please"


def test_card_split_across_a_line_break():
    assert redact("card 4111 1111\n1111 1111 please") == "card [PII] please"
    assert redact("card 4111 1111 -\r\n  1111 1111 please") == "card [PII] please"


# Extra digits in the same run as a card are masked with it when a Luhn-valid stretch reaches them.
@pytest.mark.parametrize("text,expected", [
    ("card 4111 1111 1111 1111 2026", "card [PII]"),                 # an expiry after the card
    ("card 41111111111111112026", "card [PII]"),                     # glued on, no separator
    ("card 99" + VISA + " please", "card [PII] please"),              # glued before
    ("ref 7 4111-1111-1111-1111 exp 12/28", "ref [PII] exp 12/28"),   # a word ends the run
    ("card 5555 5555 5555 4444 0 please", "card [PII] please"),
])
def test_card_inside_a_longer_digit_run(text, expected):
    assert redact(text) == expected
    assert luhn_hits(expected) == 0


@pytest.mark.parametrize("text", [
    "card four one one one  one one one one, one one one one - one one one one please",
    "card FOUR\tone one one one one one one one one one one one one one one please",
    "card four, one; one: one. one / one - one _ one\none one one one one one one one please",
    "card 4 one 1 one 1111 one one one 1 1 1 one 1 please",              # words and numerals mixed
    "card four one one one 1111 1111 1111 please",
    "card oh four one one one one one one one one one one one one one one one please",  # extra 0 first
])
def test_spoken_and_mixed_digits(text):
    assert redact(text) == "card [PII] please"


def test_two_cards_in_one_message():
    out = redact("4111 1111 1111 1111 and five five five five five five five five five five five five four four four four")
    assert out == "[PII] and [PII]"


@pytest.mark.parametrize("text", [
    "call me at +1 (416) 555-0199 or 416.555.0199",       # phone numbers
    "it was on 12/10/2026, or 2026-12-10 at 10:30",       # dates and a time
    "I paid $1,234.56 and then 89.99",                    # amounts
    "session e4a162e3-bd3d-4e54-af8b-937cac93b3e6",       # a UUID
    "Oh no, someone took one of my two cards",            # digit words in ordinary speech
])
def test_ordinary_numbers_are_left_alone(text):
    assert redact(text) == text
    assert luhn_hits(text) == 0


@pytest.mark.parametrize("text,expected", [
    ("order 1234567890123456", "order [PII]"),             # fails Luhn as a whole, 13 digits of it pass
    ("order 1234567812345678", "order [PII]"),             # no Luhn-valid stretch at all
    ("card 4111 1111 1111 1112 declined", "card [PII] declined"),  # a misheard card
    ("5412 7534 1234 5678", "[PII]"),
    ("ssn 123-45-6789, phone 416 555 0199", "ssn 123-45-6789, phone 416 555 0199"),  # under 13 digits
    ("acct 123456789012", "acct 123456789012"),             # 12 digits
    ("acct 1234567890123", "acct [PII]"),                   # 13 digits
])
def test_every_run_of_13_or_more_digits_is_masked_whole(text, expected):
    # Over-masking a long account or order number is the safe side; no digit of a run is left beside the mask.
    assert not luhn_ok("1234567890123456")
    assert redact(text) == expected


@pytest.mark.parametrize("text", [
    "card f\u0131ve five five five five five five five five five five five four four four four",  # dotless i
    "card \u017Fix six six six six six six six six six six six six six six six",                 # long s
])
def test_unusual_letter_forms_of_digit_words_do_not_crash(text):
    assert redact(text) == "card [PII]"


def test_nothing_card_like_is_left_after_redaction():
    """Random digit soup, words and separators: redaction always leaves 0 hits and is stable."""
    rng = random.Random(20261210)
    pieces = list("0123456789") * 3 + list(SPOKEN.values()) + ["oh"] + list(SEPARATORS.values()) + ["x", "card", "!"]
    for _ in range(3000):
        text = "".join(rng.choice(pieces) + rng.choice(["", " "]) for _ in range(rng.randint(10, 60)))
        out = redact(text)
        assert luhn_hits(out) == 0, text
        assert redact(out) == out


def test_every_recorded_model_input_is_what_the_redactor_produces():
    """The redactor's rule changed after the run. Every question it sent still redacts the same."""
    import classify
    from pack import stored_passes

    for p in stored_passes():
        run = read(f"data/run_{p}.json")
        questions = dict(classify.items_for(run["pass"]))
        for r in run["records"]:
            assert redact(questions[r["id"]]) == r["redacted_text"], (p, r["id"])


def test_luhn_scan_reads_digits_of_every_script():
    assert luhn_hits("".join(chr(0x1D7D8 + int(d)) for d in VISA)) == 1


def test_shared_cases_match_the_python():
    """tests/redact_cases.json is what the page's TypeScript twin is checked against."""
    import redact_cases

    assert read("tests/redact_cases.json") == redact_cases.cases()
