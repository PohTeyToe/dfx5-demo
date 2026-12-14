"""Step 3b. Export the first pass so the page can run it on a visitor's own question.

Refits the exact pipeline in firstpass.py (same data, same settings, so the same model) and
writes public/firstpass_model.json: the vocabulary, idf weights, and the logistic-regression
weights in hundredths, keeping only weights of 0.05 or more in size (the full set is 15 MB).
src/lib/firstpass.ts reads it. A vitest checks that the browser copy names the same intent as
the recorded first pass on all 810 saved questions, with probability within 0.02.

Run: uv run --no-project --with pyarrow==26.0.1 --with scikit-learn==1.10.0 python -I scripts/export_firstpass.py
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pyarrow.parquet as pq  # noqa: E402
from sklearn.feature_extraction.text import TfidfVectorizer  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402
from sklearn.pipeline import make_pipeline  # noqa: E402

from common import DEMO, read_json  # noqa: E402
from pull import fetch  # noqa: E402

MIN_WEIGHT = 0.05


def main():
    labels = read_json("labels.json")
    train, _ = fetch("train")
    X = [r["text"] for r in train]
    y = [labels[r["label"]] for r in train]
    model = make_pipeline(
        TfidfVectorizer(lowercase=True, ngram_range=(1, 2), sublinear_tf=True),
        LogisticRegression(C=10, max_iter=3000),
    )
    model.fit(X, y)
    vec, lr = model.steps[0][1], model.steps[1][1]
    vocab = sorted(vec.vocabulary_.items(), key=lambda kv: kv[1])
    terms = [t for t, _ in vocab]
    out = {
        "label": "First pass: a stand-in for an NLU first pass such as Lex. Not Lex.",
        "method": "TF-IDF (word 1-2 grams, sublinear tf, lowercase, token pattern \\b\\w\\w+\\b, l2 norm) + multinomial logistic regression, refit from scripts/firstpass.py settings",
        "classes": list(lr.classes_),
        "terms": terms,
        "idf": [round(float(v), 4) for v in vec.idf_],
        "min_weight": MIN_WEIGHT,
        # w[term] = [class, weight in hundredths, class, weight, ...]
        "w": [
            [x for c in range(len(lr.classes_)) if abs(lr.coef_[c, t]) >= MIN_WEIGHT
             for x in (c, int(round(float(lr.coef_[c, t]) * 100)))]
            for t in range(len(terms))
        ],
        "intercept": [round(float(v), 4) for v in lr.intercept_],
    }
    dest = DEMO / "public" / "firstpass_model.json"
    dest.write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8")
    print("terms", len(terms), "classes", len(lr.classes_), "bytes", dest.stat().st_size)


if __name__ == "__main__":
    main()
