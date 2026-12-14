"""Step 1. Download Banking77 at a pinned commit, write the 770-question sample,
the 77 labels, the 20 pilot questions (train split) and the 154 replay ids.

Run: uv run --no-project --with pyarrow==26.0.1 python -I scripts/pull.py
"""
import json
import random
import sys
import urllib.request
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pyarrow.parquet as pq  # noqa: E402

from common import (CACHE, HF_BASE, HF_FILES, HF_REVISION, PILOT_SEED,  # noqa: E402
                    REPLAY_SEED, SAMPLE_SEED, sha256_text, write_json)


def fetch(split):
    CACHE.mkdir(parents=True, exist_ok=True)
    dest = CACHE / f"banking77_{split}.parquet"
    if not dest.exists():
        url = f"{HF_BASE}/{HF_FILES[split]}"
        print("download", url)
        urllib.request.urlretrieve(url, dest)
    table = pq.read_table(dest)
    rows = table.to_pylist()
    return rows, dest


def label_names(path):
    meta = pq.read_metadata(path).metadata or {}
    info = json.loads(meta[b"huggingface"].decode())
    names = info["info"]["features"]["label"]["names"]
    return names


def main():
    train, train_path = fetch("train")
    test, test_path = fetch("test")
    labels = label_names(test_path)
    assert labels == label_names(train_path) and len(labels) == 77
    print("train", len(train), "test", len(test))

    by_label = defaultdict(list)
    for i, r in enumerate(test):
        by_label[r["label"]].append(i)
    rng = random.Random(SAMPLE_SEED)
    items = []
    for lab in range(77):
        for i in sorted(rng.sample(by_label[lab], 10)):
            items.append({"id": f"t{i:04d}", "test_index": i, "text": test[i]["text"], "label": labels[lab]})
    write_json("labels.json", labels)
    write_json("sample.json", {
        "source": f"https://huggingface.co/datasets/PolyAI/banking77 (commit {HF_REVISION}), test split",
        "licence": "CC BY 4.0",
        "seed": SAMPLE_SEED,
        "method": "for each of the 77 labels in index order, random.Random(seed).sample of 10 test rows, sorted by row index",
        "count": len(items),
        "items": items,
    })

    rng = random.Random(PILOT_SEED)
    pilot = [{"id": f"p{i:05d}", "train_index": i, "text": train[i]["text"], "label": labels[train[i]["label"]]}
             for i in sorted(rng.sample(range(len(train)), 20))]
    write_json("pilot_questions.json", {"source": "Banking77 train split", "seed": PILOT_SEED, "items": pilot}, indent=1)

    rng = random.Random(REPLAY_SEED)
    per = defaultdict(list)
    for it in items:
        per[it["label"]].append(it["id"])
    replay = [i for lab in labels for i in sorted(rng.sample(per[lab], 2))]
    write_json("replay_ids.json", {"seed": REPLAY_SEED, "method": "2 per intent from sample.json", "ids": replay})

    # The train split stays in the cache for the first pass; record its fingerprint.
    print("train sha256 of texts", sha256_text("\n".join(r["text"] for r in train)))


if __name__ == "__main__":
    main()
