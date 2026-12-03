"""Real local TLS plus delayed dial: document allowance, original query limit.

Uses the existing disposable certificates/peer fixture. No project ledger,
provider key, public traffic or runtime switches are involved.
"""
from pathlib import Path
import json
import sys
import time
import unittest
from unittest.mock import patch
import embeddings as e
import google_embeddings as g
from test_embedding_transport import TransportTests


class GoogleTransport(unittest.TestCase):
    @classmethod
    def setUpClass(cls):cls.certs=Path(sys.argv[1]).resolve()
    def setUp(self):
        TransportTests.setUp(self)
        self.client=g.GoogleClient('synthetic-transport-key',self.ledger)
    tearDown=TransportTests.tearDown
    state=TransportTests.state
    server=TransportTests.server
    body=TransportTests.body
    reply=TransportTests.reply

    def delayed(self,purpose):
        with patch.object(g,'resolve',return_value=['1.1.1.1']),self.server(self.reply):
            original=e.socket.create_connection
            def delayed_dial(address,**kwargs):
                peer=original(address,**kwargs)
                time.sleep(0.7)
                return peer
            with patch.object(e.socket,'create_connection',side_effect=delayed_dial):
                return self.client.embed(['nonprivate course fixture'],self.identifier,purpose=purpose)

    def test_document_verified_tls_accepts_measured_longer_dial_once(self):
        result=self.delayed('document')
        self.assertEqual(len(result['vectors'][0]),4096)
        self.assertEqual(self.state(),('settled',1))
        self.assertEqual(self.sni,['openrouter.ai'])
        self.assertEqual(len(self.requests),1)

    def test_query_original_connect_budget_still_refuses_before_dispatch(self):
        started=time.monotonic()
        with self.assertRaises(e.EmbeddingError):self.delayed('query')
        self.assertLess(time.monotonic()-started,1.5)
        self.assertEqual(self.state(),('canceled',None))
        self.assertEqual(self.requests,[])
        self.assertEqual(self.ledger.state()['held'],0)

    def test_wrong_model_keeps_trusted_fee_and_original_native_receipt(self):
        def mismatched(peer,stop):
            data=json.loads(self.body());data['model']='other-model.invalid'
            body=json.dumps(data).encode()
            peer.sendall(b'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: '+str(len(body)).encode()+b'\r\n\r\n'+body)
        with patch.object(g,'resolve',return_value=['1.1.1.1']),self.server(mismatched):
            with self.assertRaisesRegex(e.EmbeddingError,'model response invalid'):
                self.client.embed(['nonprivate course fixture'],self.identifier,purpose='document')
        self.assertEqual(self.state(),('settled',1))
        self.assertEqual(self.client.trusted_usage['provider_cost_usd'],'1E-7')
        self.assertEqual(self.client.trusted_usage['prompt_tokens'],10)
        self.assertEqual(self.client.trusted_usage['budget_units'],1)
        self.assertFalse(self.client.receipt_shape['model_matches'])

    def test_exact_upstream_alias_keeps_original_requested_route_and_fee(self):
        original=self.body
        def alias_body():
            data=json.loads(original());data['model']='Qwen/Qwen3-Embedding-8B'
            return json.dumps(data).encode()
        with patch.object(self,'body',side_effect=alias_body),patch.object(g,'resolve',return_value=['1.1.1.1']),self.server(self.reply):
            result=self.client.embed(['nonprivate course fixture'],self.identifier,purpose='document')
        self.assertEqual(len(result['vectors'][0]),4096)
        self.assertEqual(self.requests[0][2]['model'],e.MODEL)
        self.assertEqual(self.client.receipt_shape['native_model'],'Qwen/Qwen3-Embedding-8B')
        self.assertEqual(self.state(),('settled',1))

    def test_new_failed_call_cannot_reuse_an_earlier_trusted_receipt(self):
        with patch.object(g,'resolve',return_value=['1.1.1.1']),self.server(self.reply):
            self.client.embed(['nonprivate course fixture'],self.identifier,purpose='document')
        self.assertIsNotNone(self.client.trusted_usage)
        with self.assertRaises(e.EmbeddingError):self.client.embed([],self.identifier,purpose='document')
        self.assertIsNone(self.client.trusted_usage);self.assertIsNone(self.client.receipt_shape)
        self.assertEqual(self.state(),('settled',1))

    def test_fixed_offline_batch_uses_its_own_bound_and_preserves_native_charges(self):
        def reply(peer,stop):
            data=json.loads(self.body())
            data['data']=[dict(object='embedding',index=n,embedding=[1]+[0]*4095) for n in range(4)]
            data['usage'].update(prompt_tokens=40,total_tokens=40,cost=0.0000004)
            body=json.dumps(data).encode()
            peer.sendall(b'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: '+str(len(body)).encode()+b'\r\n\r\n'+body)
        with patch.object(g,'resolve',return_value=['1.1.1.1']),self.server(reply):
            result=self.client.embed(['nonprivate course fixture']*4,self.identifier,purpose='calibration_batch')
        self.assertEqual(len(result['vectors']),4)
        self.assertEqual(self.client.timings['operation_budget_seconds'],32)
        self.assertEqual(self.state(),('settled',4))


if __name__=='__main__':
    suite=unittest.defaultTestLoader.loadTestsFromTestCase(GoogleTransport)
    sys.exit(0 if unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful() else 1)
