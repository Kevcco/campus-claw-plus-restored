"""Classroom startup must route teaching requests to the real budgeted gateway."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'model-service'))
import generation_main as main
from generation import Generation, GenerationHandler, Provider
from generation import GenerationServer
from local_delivery_generation import run_fixture
import http.client
import json
import threading
import test_gateway_core as core_fixtures


class ClassroomWiring(unittest.TestCase):
    def exercise_embedding_route(self, personal):
        fixture = core_fixtures.CoreTests(); fixture.setUp()
        def start():
            server = GenerationServer(('127.0.0.1', 0), fixture.gateway, 'a'*64, None)
            server.audit = lambda event: None
            thread = threading.Thread(target=server.serve_forever, kwargs={'poll_interval': .01})
            thread.start()
            try:
                def call(path, body, authenticated=True):
                    c = http.client.HTTPConnection('127.0.0.1', server.server_port, timeout=3)
                    headers = {'Content-Type': 'application/json'}
                    if authenticated: headers['Authorization'] = 'Bearer '+'a'*64
                    c.request('POST', path, body, headers)
                    response = c.getresponse(); result = response.status, json.loads(response.read()); c.close()
                    return result
                self.assertEqual(call('/internal/embeddings', b'{', False)[0], 401 if personal else 400)
                self.assertEqual(fixture.calls, 0)
                self.assertEqual(call('/internal/embeddings', b'{}')[0], 400)
                self.assertEqual(call('/internal/unknown', b'{}')[0], 400)
                self.assertEqual(fixture.calls, 0)
                status, body = call('/internal/embeddings', fixture.raw())
                self.assertEqual(status, 200 if personal else 400)
                self.assertEqual(fixture.calls, 1 if personal else 0)
                if personal: self.assertEqual(len(body['vectors']), 1)
            finally:
                server.stop(); thread.join(3); self.assertFalse(thread.is_alive())
            return 0
        try:
            with patch.object(main, 'main', side_effect=start), patch.object(main, 'Generation', Generation), \
                    patch.object(main, 'Provider', Provider), \
                    patch.object(GenerationHandler, 'do_POST', GenerationHandler.do_POST):
                self.assertEqual(run_fixture(personal=personal), 0)
        finally:
            fixture.tearDown()

    def test_personal_classroom_embedding_reaches_authenticated_budgeted_gateway(self):
        self.exercise_embedding_route(True)

    def test_offline_drill_still_rejects_embeddings_before_model(self):
        self.exercise_embedding_route(False)

    def test_personal_classroom_routes_all_teaching_purposes_through_real_generation(self):
        purposes = ('grading', 'guided-solving', 'materials_question', 'error-explanation',
                    'personal-tutor', 'personal-tool-choice')

        def start():
            self.assertIs(main.Provider, Provider)
            service = main.Generation(None, None)
            for purpose in purposes:
                service.run({'purpose': purpose}, 1, None, None, None)
            return 0

        with patch.object(main, 'main', side_effect=start), \
                patch.object(main, 'Generation', Generation), \
                patch.object(GenerationHandler, 'do_POST', GenerationHandler.do_POST), \
                patch.object(Generation, 'run') as run:
            self.assertEqual(run_fixture(personal=True), 0)
            self.assertEqual([call.args[0]['purpose'] for call in run.call_args_list], list(purposes))


if __name__ == '__main__':
    unittest.main()
