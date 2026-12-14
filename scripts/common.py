"""Shared paths and helpers for the offline data pipeline. Standard library only."""
import hashlib
import json
import os
import tempfile
from pathlib import Path

DEMO = Path(__file__).resolve().parent.parent
DATA = DEMO / "data"
# Downloads and the train split live outside the shipped data folder.
CACHE = Path(os.environ.get("DFX5_CACHE", Path(tempfile.gettempdir()) / "dfx5-banking77-cache"))

HF_REPO = "PolyAI/banking77"
HF_REVISION = "1846984189f2bc0ac51c6fc3a600fa9e1714e0c6"  # dataset commit pinned on 2026-12-10
HF_BASE = f"https://huggingface.co/datasets/{HF_REPO}/resolve/{HF_REVISION}"
HF_FILES = {
    "train": "data/train-00000-of-00001.parquet",
    "test": "data/test-00000-of-00001.parquet",
}

SAMPLE_SEED = 20261210  # 10 test questions per intent
PILOT_SEED = 20261211   # 20 train questions for the prompt check
REPLAY_SEED = 20261212  # 2 per intent from the 770
MOCK_SEED = 20261213    # 40 questions that get a test card number

MODEL = "claude-sonnet-5-5"


def read_json(name):
    return json.loads((DATA / name).read_text(encoding="utf-8"))


def write_json(name, obj, indent=None):
    DATA.mkdir(parents=True, exist_ok=True)
    text = json.dumps(obj, ensure_ascii=False, indent=indent, separators=None if indent else (",", ":"))
    (DATA / name).write_text(text + "\n", encoding="utf-8")


def canonical(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def sha256_text(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()
