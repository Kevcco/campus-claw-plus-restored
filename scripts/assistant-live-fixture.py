"""Restricted two-question harness for the ordinary generation gateway."""
import json
import sys
import threading
import time

sys.path.insert(0, "/app")
import generation_main as main
from gateway_core import Failure
from generation import Generation, GenerationHandler, Provider

QUESTIONS = {
    "完整生成 请用一句话说明校历测试日": "complete",
    "中途取消 请逐条列出至少一百项校历检查并解释每项": "cancel",
}
context = threading.local()


class TestProvider(Provider):
    def open(self, deadline):
        connection = super().open(deadline)
        context.connection = connection
        return connection


class TwoQuestions(Generation):
    def __init__(self, ledger, provider):
        super().__init__(ledger, provider)
        self.claimed = set()
        self.lock = threading.Lock()

    def run(self, data, deadline, admit, emit, disconnected):
        case = QUESTIONS.get(data["question"])
        with self.lock:
            if case is None or case in self.claimed:
                raise Failure(429, "generation_validation_limit")
            self.claimed.add(case)
        context.connection = None
        start = time.monotonic()
        tokens = 0
        def record(frame):
            nonlocal tokens
            if frame["kind"] == "token":
                tokens += 1
            emit(frame)
        try:
            return super().run(data, deadline, admit, record, disconnected)
        finally:
            peer = context.connection.peer if context.connection else None
            print(json.dumps({"event":"assistant_validation_closed","case":case,
                              "upstream_opened":peer is not None,
                              "upstream_closed":peer is not None and peer.fileno()==-1,
                              "token_frames":tokens,"duration_ms":round((time.monotonic()-start)*1000)}),
                  flush=True)


original_post = GenerationHandler.do_POST
def generation_only(handler):
    if handler.path != "/internal/generations":
        handler.send_error(400)
        return
    return original_post(handler)


if __name__ == "__main__":
    GenerationHandler.do_POST = generation_only
    main.Generation = TwoQuestions
    main.Provider = TestProvider
    sys.exit(main.main())
