"""Intent clients for the Lambda. Each returns the model's raw response as a JSON string.

- RecordedClient replays answers saved in the recorded run (data/run_*.json). Used by the tests.
- BedrockClient calls the Bedrock Converse API. Written, never run: no AWS account was used.
"""
import json
from pathlib import Path


class ModelTimeout(Exception):
    """The model did not answer inside its time budget."""


class RecordedClient:
    """Replays saved answers, keyed by the exact redacted text that was sent to the model."""

    def __init__(self, answers, model_id="claude-sonnet-5-5"):
        self.answers = dict(answers)
        self.model_id = model_id

    @classmethod
    def from_runs(cls, *paths):
        answers, model = {}, None
        for path in paths:
            run = json.loads(Path(path).read_text(encoding="utf-8"))
            model = run.get("model_requested", model)
            for r in run["records"]:
                if r["status"] == "ok" and r.get("raw_result") is not None:
                    answers.setdefault(r["redacted_text"], r["raw_result"])
        return cls(answers, model or "claude-sonnet-5-5")

    def classify(self, text, timeout_s):
        if text not in self.answers:
            raise LookupError("no recorded answer for this text")
        return self.answers[text]


class BedrockClient:
    """Bedrock Converse with one forced tool whose input schema is the frozen output schema.

    Written to show the shape of a real deploy. It has never been run.
    """

    TOOL = "route_intent"

    def __init__(self, model_id, prompt, region=None):
        import boto3  # Present in the Lambda Python runtime; not needed for the tests.
        from botocore.config import Config

        self.model_id = model_id
        self.prompt = prompt
        self._timeout_error = _botocore_timeouts()
        cfg = Config(connect_timeout=1, read_timeout=5, retries={"total_max_attempts": 1})
        self._client = boto3.client("bedrock-runtime", region_name=region, config=cfg)

    def classify(self, text, timeout_s):
        try:
            resp = self._client.converse(
                modelId=self.model_id,
                system=[{"text": self.prompt["system_prompt"]}],
                messages=[{
                    "role": "user",
                    "content": [{"text": self.prompt["user_template"].format(text=text)}],
                }],
                inferenceConfig={"maxTokens": 300, "temperature": 0},
                toolConfig={
                    "tools": [{"toolSpec": {
                        "name": self.TOOL,
                        "description": "Record the intent of the customer message.",
                        "inputSchema": {"json": self.prompt["json_schema"]},
                    }}],
                    "toolChoice": {"tool": {"name": self.TOOL}},
                },
            )
        except self._timeout_error as e:
            raise ModelTimeout(str(e)) from e
        for block in resp["output"]["message"]["content"]:
            if "toolUse" in block and block["toolUse"].get("name") == self.TOOL:
                return json.dumps(block["toolUse"]["input"])
        return ""  # No tool call: the gate treats this as unreadable and sends the call to an agent.


def _botocore_timeouts():
    from botocore.exceptions import ConnectTimeoutError, ReadTimeoutError

    return (ConnectTimeoutError, ReadTimeoutError)
