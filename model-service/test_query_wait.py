"""Approved query10s with real local TLS; shorter caller deadlines still win."""
from pathlib import Path
import sys
import time
import uuid
import unittest
from unittest.mock import patch
import embeddings as e
import google_embeddings as g
import test_embedding_transport as fixtures


class QueryWaitTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):cls.certs=Path(sys.argv[1]).resolve()
    def setUp(self):
        fixtures.TransportTests.setUp(self)
        self.client=g.GoogleClient(self.client._credential,self.ledger)
    tearDown=fixtures.TransportTests.tearDown
    state=fixtures.TransportTests.state
    server=fixtures.TransportTests.server
    body=fixtures.TransportTests.body
    reply=fixtures.TransportTests.reply

    def delayed(self,peer,stop):
        if not stop.wait(2):self.reply(peer,stop)

    def test_new_default_accepts_verified_two_second_response_and_settles_once(self):
        with patch.object(g,'resolve',return_value=['1.1.1.1']),self.server(self.delayed):
            started=time.monotonic()
            result=self.client.embed(['self-authored query'],self.identifier,purpose='query')
            elapsed=time.monotonic()-started
        self.assertGreater(elapsed,1.9);self.assertLess(elapsed,5)
        self.assertEqual(self.client.timings['operation_budget_seconds'],10)
        self.assertEqual(len(result['vectors'][0]),4096)
        self.assertEqual(self.state(),('settled',1));self.assertEqual(len(self.requests),1)

        # A distinct synthetic attempt exceeds both old5 and document8. The
        # original2s assertions above stay intact; no provider/key is involved.
        self.identifier=uuid.uuid4().hex
        def delayed_long(peer,stop):
            if not stop.wait(9):self.reply(peer,stop)
        with patch.object(g,'resolve',return_value=['1.1.1.1']),self.server(delayed_long):
            started=time.monotonic()
            result=self.client.embed(['independent long-wait query'],self.identifier,purpose='query')
            elapsed=time.monotonic()-started
        self.assertGreater(elapsed,8.9);self.assertLess(elapsed,10)
        self.assertEqual(self.client.timings['operation_budget_seconds'],10)
        self.assertEqual(len(result['vectors'][0]),4096)
        self.assertEqual(self.state(),('settled',1));self.assertEqual(len(self.requests),2)
        self.assertEqual(self.ledger.state()['charged'],2)

    def test_shorter_deadline_cancels_sent_response_and_keeps_full_unknown_hold(self):
        with patch.object(g,'resolve',return_value=['1.1.1.1']),self.server(self.delayed):
            started=time.monotonic()
            with self.assertRaises(e.EmbeddingError):
                self.client.embed(['self-authored query'],self.identifier,purpose='query',deadline=started+.2)
            self.assertLess(time.monotonic()-started,.7)
        self.assertEqual(self.state(),('unknown',None));self.assertEqual(len(self.requests),1)
        self.assertEqual(self.ledger.state()['held'],4096)


if __name__=='__main__':
    suite=unittest.defaultTestLoader.loadTestsFromTestCase(QueryWaitTests)
    sys.exit(0 if unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful() else 1)
