"""Few-shot prompt, added 2026-12-10 after review. Writes data/prompt_fewshot.json once.

Same system prompt text (v2, frozen), schema, user template and model as data/prompt.json, with a
block of labelled examples appended to the system prompt: 3 train-split questions per intent,
231 in all. For each of the 77 labels in index order, random.Random(FEWSHOT_SEED).sample of 3
train rows, sorted by row index. Train rows whose text matches one of the 770 test questions in
sample.json (case and spacing ignored) are left out first, so no test question is shown.

prompt_sha256 is computed the same way as prompt.py: SHA-256 of the canonical JSON of
{"system_prompt", "json_schema", "user_template", "model"}.

Frozen: refuses to run if data/prompt_fewshot.json already exists.
Run: uv run --no-project --with pyarrow==26.0.1 python -I scripts/prompt_fewshot.py
"""
import hashlib
import random
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, HF_REVISION, canonical, read_json, sha256_text, write_json  # noqa: E402
from prompt import build  # noqa: E402
from pull import fetch, label_names  # noqa: E402

FEWSHOT_SEED = 20261214
PER_INTENT = 3
OUT = "prompt_fewshot.json"
HEADER = ("Labelled examples: {n} real customer messages per intent from the Banking77 training data, "
          "to show how each label is used. The message you classify is a different one.")


def norm(text):
    return " ".join(text.lower().split())


def main():
    if (DATA / OUT).exists():
        raise SystemExit(f"data/{OUT} exists and is frozen; not rewriting it")
    labels = read_json("labels.json")
    train, train_path = fetch("train")
    assert label_names(train_path) == labels and len(train) == 10003

    test_texts = {norm(i["text"]) for i in read_json("sample.json")["items"]}
    by_label, left_out = defaultdict(list), []
    for i, r in enumerate(train):
        (left_out if norm(r["text"]) in test_texts else by_label[r["label"]]).append(i)

    rng = random.Random(FEWSHOT_SEED)
    examples = [{"id": f"r{i:05d}", "train_index": i, "text": train[i]["text"], "label": labels[lab]}
                for lab in range(77) for i in sorted(rng.sample(by_label[lab], PER_INTENT))]

    lines = [HEADER.format(n=PER_INTENT)]
    for k in range(0, len(examples), PER_INTENT):
        group = examples[k:k + PER_INTENT]
        lines.append(group[0]["label"] + ": " + " | ".join(" ".join(e["text"].split()) for e in group))

    base, base_sha = build()
    bundle = {**base, "system_prompt": base["system_prompt"] + "\n\n" + "\n".join(lines)}
    write_json(OUT, {
        **bundle,
        "prompt_sha256": sha256_text(canonical(bundle)),
        "sha256_of": "canonical JSON (sorted keys, no spaces) of system_prompt, json_schema, user_template, model",
        "base_prompt_sha256": base_sha,
        "base_prompt_note": "system_prompt is the v2 system prompt from prompt.json, unchanged, followed by the example block",
        "frozen_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "examples": {
            "source": f"https://huggingface.co/datasets/PolyAI/banking77 (commit {HF_REVISION}), train split",
            "train_parquet_sha256": hashlib.sha256(train_path.read_bytes()).hexdigest(),
            "seed": FEWSHOT_SEED,
            "per_intent": PER_INTENT,
            "method": "train rows matching a sample.json question (case and spacing ignored) left out; then for each "
                      "of the 77 labels in index order, random.Random(seed).sample of 3 train rows, sorted by row index",
            "train_rows_left_out_as_test_matches": left_out,
            "count": len(examples),
            "items": examples,
        },
    }, indent=1)
    print("wrote", OUT, sha256_text(canonical(bundle)), "examples", len(examples), "left out", len(left_out))


if __name__ == "__main__":
    main()
