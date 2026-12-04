"""Isolated drill responses and an explicitly selected real classroom entrypoint."""
from email.message import Message
from io import BytesIO
import json
import os
from pathlib import Path
import sqlite3
import sys
from threading import Lock

USAGE = {'prompt_tokens': 20, 'completion_tokens': 10, 'total_tokens': 30,
         'prompt_cache_hit_tokens': 0, 'prompt_cache_miss_tokens': 20}
GUIDE = '测试引导：请先列出两个加数。'
EXPLANATION = '测试讲解：反馈要求写出加法步骤。'
ANSWER = '测试答疑：先把已知条件写下来。'
QUESTION = '课堂算式资料'
SOURCE_TITLE = '本机课堂练习出处'
SOURCE_TEXT = QUESTION + '。写出已知条件后再做加法。'
LIVE_GUIDE_QUESTION = '把12支铅笔按每盒3支分组。下一步怎样用除法表示？请只给提示，不给盒数。'


def answer(purpose, context, *, invalid_grading=False, live=False):
    if purpose == 'materials_question':
        assert context['question'] == QUESTION and SOURCE_TEXT in context['sources']
        if live:
            assert context['sources'] == [SOURCE_TEXT]
        return ANSWER
    if purpose == 'guided-solving':
        assert context['question'] == (LIVE_GUIDE_QUESTION if live else '测试引导解题')
        if live:
            assert context['sources'] == []
        value = {'kind': 'hint', 'text': GUIDE, 'citations': []}
    elif purpose == 'error-explanation':
        snapshot, = map(json.loads, context['sources'])
        assert snapshot == {'question': 'Compute 3 + 4.', 'original_answer': '7',
                            'published_feedback': 'Include the addition steps.\n评分项：Show the addition.'}
        value = {'kind': 'explanation', 'text': EXPLANATION, 'citations': []}
    elif purpose == 'grading':
        snapshot, = map(json.loads, context['sources'])
        assert context['question'] == '根据题目、原作答和评分标准逐项给分。'
        assert snapshot['question'] == 'Compute 3 + 4.'
        assert snapshot['answer'] == '7'
        assert snapshot['criteria'] == [{'criterion_id': '1', 'max_score': 10000,
                                         'description': 'Show the addition.'}]
        score = 10001 if invalid_grading else 10000
        value = {'items': [{'criterion_id': '1', 'score': score, 'max_score': 10000,
                            'reason': '正确得出结果。', 'citations': []}],
                 'total_score': score, 'max_total': 10000}
    else:
        raise ValueError('unexpected fixture purpose')
    return json.dumps(value, ensure_ascii=False)


class Response(BytesIO):
    status = 200
    headers = Message()
    headers['Content-Type'] = 'text/event-stream'


class Wire:
    def __init__(self, provider):
        self.provider = provider
        self.peer = self
        self.response = None

    def settimeout(self, timeout):
        if timeout <= 0:
            raise TimeoutError('fixture deadline elapsed')

    def request(self, method, path, payload, headers):
        from generation import INSTRUCTIONS, PATH
        assert (method, path, headers['Accept']) == ('POST', PATH, 'text/event-stream')
        data = json.loads(payload)
        assert data['model'] == self.provider.profile.model and data['stream']
        system, user = data['messages']
        purpose, = (name for name, instruction in INSTRUCTIONS.items() if system['content'] == instruction)
        body = answer(purpose, json.loads(user['content']), invalid_grading=self.provider.invalid_grading)
        with self.provider.lock:
            if purpose in self.provider.sent:
                raise ValueError('duplicate fixture provider send')
            self.provider.sent.add(purpose)
        print(json.dumps({'event': 'local_generation_fixture_send', 'purpose': purpose}), flush=True)
        frames = [
            {'choices': [{'index': 0, 'delta': {'content': body}, 'finish_reason': None}]},
            {'choices': [{'index': 0, 'delta': {}, 'finish_reason': 'stop'}]},
            {'choices': [], 'usage': USAGE},
        ]
        self.response = Response(b''.join(
            b'data: ' + json.dumps({'model': data['model'], **frame}, ensure_ascii=False).encode() + b'\n\n'
            for frame in frames) + b'data: [DONE]\n\n')

    def getresponse(self):
        return self.response

    def abort(self):
        pass

    def close(self):
        if self.response is not None:
            self.response.close()


def ledger_receipt():
    from runtime_wallet import RuntimeLedger, read_binding
    path = '/run/model-budget/binding.json'
    ledger = RuntimeLedger(path, '/ledger/shared.sqlite', read_binding(path)['identity'])
    state = ledger.state()
    with sqlite3.connect('file:/ledger/shared.sqlite?mode=ro', uri=True) as db:
        rows = db.execute('SELECT service,state,COUNT(*),SUM(actual) FROM attempts GROUP BY service,state').fetchall()
    assert rows == [('chat', 'settled', 4, 720)] and state['charged'] == 720 and state['held'] == 0
    print(json.dumps({'settled_chat': 4, 'synthetic_charge_micro_cny': 720, 'held': 0, 'real_provider_calls': 0}))


def run_fixture(*, invalid_grading=False, live=False, personal=False):
    import generation_main as main
    from generation import Generation, GenerationHandler, Provider
    from gateway_core import Failure

    generation_post = GenerationHandler.do_POST

    def local_only(handler):
        # The persistent classroom also serves semantic retrieval. Delegate to
        # the existing handler so authentication, schema, deadlines and shared
        # billing remain identical. The isolated drill never enables this path.
        personal_paths = ('/internal/vision-generations', '/internal/embeddings', '/internal/personal-model')
        if handler.path != '/internal/generations' and not (personal and handler.path in personal_paths):
            handler.send_error(503)
            return
        generation_post(handler)

    class FixtureProvider(Provider):
        def __init__(self, *args):
            super().__init__(*args)
            self.lock = Lock()
            self.sent = set()
            self.invalid_grading = invalid_grading

        def open(self, deadline):
            return Wire(self)

    class ClassroomGeneration(Generation):
        def run(self, data, deadline, admit, emit, disconnected):
            slots = Path('/run/classroom-slots')
            if not (slots / 'armed').is_file():
                raise Failure(503, 'generation_unavailable')
            purpose = data['purpose']
            try:
                answer(purpose, data, live=True)
            except (AssertionError, KeyError, TypeError, ValueError):
                raise Failure(429, 'generation_validation_limit') from None
            try:
                with (slots / purpose).open('x', encoding='ascii') as claim:
                    claim.write(data['attempt_id'])
                    claim.flush()
                    os.fsync(claim.fileno())
            except FileExistsError:
                raise Failure(429, 'generation_validation_limit') from None
            return super().run(data, deadline, admit, emit, disconnected)

    GenerationHandler.do_POST = local_only
    if personal:
        # The persistent classroom includes assignments and teaching skills,
        # not only the tutor. All requests use the real provider and shared
        # budget; authorization remains at the backend's public endpoints.
        # Isolated one-shot drill restrictions below are unchanged.
        main.Generation = Generation
    elif live:
        main.Generation = ClassroomGeneration
    else:
        main.Provider = FixtureProvider
    return main.main()


if __name__ == '__main__':
    sys.path.insert(0, '/app')
    if sys.argv[1:] == ['--receipt']:
        ledger_receipt()
    elif sys.argv[1:] == ['--invalid-grading']:
        sys.argv.pop()
        sys.exit(run_fixture(invalid_grading=True))
    elif sys.argv[1:] == ['--personal-workspace']:
        sys.argv.pop()
        sys.exit(run_fixture(personal=True))
    elif sys.argv[1:] == ['--live']:
        sys.argv.pop()
        sys.exit(run_fixture(live=True))
    elif not sys.argv[1:]:
        sys.exit(run_fixture())
    else:
        sys.exit(2)
