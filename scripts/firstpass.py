"""Step 3. The non-AI first pass: a stand-in for an NLU first pass such as Lex. Not Lex.

What it is, exactly: scikit-learn TfidfVectorizer (lowercase, word unigrams and bigrams,
sublinear tf) feeding LogisticRegression (lbfgs, C=10, max_iter=3000), trained on all 10,003
Banking77 train-split questions. Settings were fixed before scoring and never tuned on the test
questions. Output: top-1 intent and its probability for the 770 sample questions and for the 40
redacted mock questions.

Run: uv run --no-project --with pyarrow==26.0.1 --with scikit-learn==1.10.0 python -I scripts/firstpass.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pyarrow.parquet as pq  # noqa: E402
import sklearn  # noqa: E402
from sklearn.feature_extraction.text import TfidfVectorizer  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402
from sklearn.pipeline import make_pipeline  # noqa: E402

from common import CACHE, read_json, write_json  # noqa: E402
from redact import redact  # noqa: E402


def main():
    labels = read_json("labels.json")
    train = pq.read_table(CACHE / "banking77_train.parquet").to_pylist()
    X = [r["text"] for r in train]
    y = [labels[r["label"]] for r in train]
    model = make_pipeline(
        TfidfVectorizer(lowercase=True, ngram_range=(1, 2), sublinear_tf=True),
        LogisticRegression(C=10, max_iter=3000),
    )
    model.fit(X, y)

    sample = read_json("sample.json")["items"]
    mock = read_json("mock_cards.json")["items"]
    rows = [(i["id"], redact(i["text"]), i["label"]) for i in sample] + \
           [(i["id"], i["redacted_text"], i["label"]) for i in mock]
    proba = model.predict_proba([t for _, t, _ in rows])
    classes = list(model.classes_)
    preds = []
    for (rid, _, gold), p in zip(rows, proba):
        k = int(p.argmax())
        preds.append({"id": rid, "intent": classes[k], "probability": round(float(p[k]), 4)})
    main_preds = preds[:len(sample)]
    acc = sum(p["intent"] == s["label"] for p, s in zip(main_preds, sample))
    write_json("firstpass.json", {
        "label": "First pass: a stand-in for an NLU first pass such as Lex. Not Lex.",
        "method": "TF-IDF (word 1-2 grams, sublinear tf, lowercase) + logistic regression (C=10, lbfgs, max_iter=3000), trained on the 10,003 Banking77 train questions. Not tuned on test.",
        "sklearn_version": sklearn.__version__,
        "train_size": len(train),
        "accuracy_on_770": {"correct": acc, "total": len(sample)},
        "predictions": preds,
    })
    print("first pass accuracy on 770:", acc, "/", len(sample))


if __name__ == "__main__":
    main()
