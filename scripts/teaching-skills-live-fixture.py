"""One isolated gateway for the fixed 07B validation batch."""
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import threading
import time

sys.path.insert(0, "/app")
import generation_main as main
from gateway_core import Failure
from generation import Generation, GenerationHandler


def cases():
    batch = os.environ["TEACHING_VALIDATION_BATCH"]
    if not re.fullmatch("[0-9a-f]{32}", batch):
        raise ValueError("invalid validation batch")
    rows = json.loads(Path("/input/teaching-cases.json").read_text(encoding="utf-8"))
    if len(rows) != 15 or sum("blocked" in row for row in rows) != 2:
        raise ValueError("invalid validation cases")
    return {
        hashlib.sha256((batch + ":" + row["id"]).encode()).hexdigest()[:32]: row
        for row in rows if "blocked" not in row
    }


def matches(data, row):
    if row["skill"] != data["purpose"]:
        return False
    if row["skill"] == "guided-solving":
        return row["question"] == data["question"] and data["sources"] == []
    if len(data["sources"]) != 1:
        return False
    source = json.loads(data["sources"][0])
    if row["skill"] == "grading":
        return (data["question"] == "根据题目、原作答和评分标准逐项给分。"
                and source == {"question": row["question"], "answer": row["answer"], "criteria": row["criteria"]})
    return (data["question"] == "请解释我哪里出了错，并给出订正思路。"
            and source == {"question": row["question"], "original_answer": row["answer"],
                           "published_feedback": row["feedback"]})


class ValidationGeneration(Generation):
    def __init__(self, ledger, provider):
        super().__init__(ledger, provider)
        self.allowed = cases()
        self.claimed = set()
        self.lock = threading.Lock()
        self.observed = threading.local()

    def receipt(self, usage):
        receipt = super().receipt(usage)
        if receipt is not None:
            prompt, completion, actual = receipt
            self.observed.usage = {"input_tokens": prompt, "output_tokens": completion,
                                   "cache_hit_tokens": usage["prompt_cache_hit_tokens"],
                                   "actual": actual}
        return receipt

    def run(self, data, deadline, admit, emit, disconnected):
        attempt = data["attempt_id"]
        row = self.allowed.get(attempt)
        with self.lock:
            if row is None or attempt in self.claimed or not matches(data, row):
                raise Failure(429, "generation_validation_limit")
            self.claimed.add(attempt)
        start = time.monotonic()
        self.observed.usage = None
        try:
            return super().run(data, deadline, admit, emit, disconnected)
        finally:
            print(json.dumps({"event": "teaching_validation_closed", "case": row["id"],
                              "duration_ms": round((time.monotonic() - start) * 1000),
                              "usage": self.observed.usage}), flush=True)


original_post = GenerationHandler.do_POST


def generation_only(handler):
    if handler.path != "/internal/generations":
        handler.send_error(400)
        return
    original_post(handler)


if __name__ == "__main__":
    GenerationHandler.do_POST = generation_only
    main.Generation = ValidationGeneration
    sys.exit(main.main())
