"""Paths for the site-data scripts (score.py, audit.py). Puts lambda/ and scripts/ on sys.path."""
import json
import sys
from pathlib import Path

DEMO = Path(__file__).resolve().parent.parent
DATA = DEMO / "data"
SITE_DATA = DEMO / "src" / "data"
PUBLIC = DEMO / "public"
CONFIG = DEMO / "config" / "gate.json"

for p in (DEMO / "lambda", DEMO / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))


def load(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def dump(obj, compact=False):
    """Stable text for the site files, so a re-score can be compared byte for byte."""
    if compact:
        return json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n"
    return json.dumps(obj, ensure_ascii=False, indent=1) + "\n"
