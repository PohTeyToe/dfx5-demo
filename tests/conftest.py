import json
import sys
from pathlib import Path

import pytest

DEMO = Path(__file__).resolve().parent.parent
for p in (DEMO / "lambda", DEMO / "scripts"):
    sys.path.insert(0, str(p))


def read(rel):
    return json.loads((DEMO / rel).read_text(encoding="utf-8"))


@pytest.fixture(scope="session")
def labels():
    return read("data/labels.json")


@pytest.fixture(scope="session")
def allowlist():
    return read("data/allowlist.json")


@pytest.fixture(scope="session")
def prompt():
    return read("data/prompt.json")
