from array import array
from concurrent.futures import ThreadPoolExecutor
import json
import threading
import time
import unittest
import uuid
from pathlib import Path
import sys

import embeddings as e
from runtime_wallet import prepare_marker
import test_runtime_wallet as wallet_fixtures
from gateway_core import Gateway, Failure, PROFILE, INSTRUCTION


class CoreTests(unittest.TestCase):
    def setUp(self):
        self.f=wallet_fixtures.RuntimeWalletTests();self.f.setUp();prepare_marker(self.f.root,self.f.expected)
        self.wallet=self.f.runtime();self.calls=0;self.block=False;self.bad=False;self.unknown=False;self.deadlines=[]
        self.ready=threading.Event();self.release=threading.Event();self.lock=threading.Lock()
        owner=self
        class Fake:
            def __init__(self,key,ledger):self.ledger=ledger;self.stopped=False
            def cancel(self):self.stopped=True;owner.release.set()
            def embed(self,inputs,identifier,*,purpose,deadline):
                self.ledger.reserve(identifier,'embedding',4096*len(inputs),deadline=deadline)
                self.ledger.begin_send(identifier,deadline=deadline)
                with owner.lock:
                    owner.calls+=1
                    owner.deadlines.append((purpose,deadline-time.monotonic()))
                    if owner.calls==3:owner.ready.set()
                if owner.block:owner.release.wait(1)
                if owner.unknown or self.stopped:
                    self.ledger.unknown(identifier)
                    raise e.EmbeddingError('synthetic unavailable')
                self.ledger.settle(identifier,1)
                return {'vectors':[array('f',[2 if owner.bad else 1]+[0]*4095) for _ in inputs],
                        'usage':{'prompt_tokens':1,'total_tokens':1,'provider_cost_usd':'0.00000001','budget_units':1}}
        self.gateway=Gateway('x'*32,self.wallet,Fake)

    def tearDown(self):self.f.tearDown()
    def raw(self,purpose='document',identifier=None):
        return json.dumps({'attempt_id':identifier or uuid.uuid4().hex,'profile_id':PROFILE,'purpose':purpose,
                           'inputs':[INSTRUCTION+'course' if purpose=='query' else 'title\ncourse']}).encode()
    def failure(self,status,reason,callback):
        with self.assertRaises(Failure) as caught:callback()
        self.assertEqual(caught.exception.status,status);self.assertEqual(caught.exception.body['reason'],reason)
        return caught.exception

    def test_success_exact_bytes_settlement_and_duplicate_no_repay(self):
        raw=self.raw();result=self.gateway.embed(raw)
        self.assertEqual(result['dimensions'],4096);self.assertEqual(len(result['vectors'][0]['f32le_base64']),21848)
        self.assertEqual(self.wallet.state()['charged'],1)
        self.failure(409,'attempt_exists',lambda:self.gateway.embed(raw))
        self.assertEqual(self.calls,1)

    def test_invalid_input_before_any_budget_or_provider(self):
        before=self.wallet.state()
        for raw in [b'{}',b'{"inputs":[],"inputs":[]}',b'\xff',b'null',self.raw('calibration_batch')]:
            self.failure(400,'invalid_request',lambda:self.gateway.embed(raw))
        value=json.loads(self.raw('query'));value['inputs']=[INSTRUCTION+'\x85course']
        self.failure(400,'invalid_request',lambda:self.gateway.embed(json.dumps(value).encode()))
        self.assertEqual(before,self.wallet.state());self.assertEqual(self.calls,0)

    def test_bad_vector_does_not_erase_settled_fee(self):
        self.bad=True
        failure=self.failure(503,'model_unavailable',lambda:self.gateway.embed(self.raw()))
        self.assertEqual(failure.body['attempt_state'],'settled')
        self.assertEqual(self.wallet.state()['charged'],1)

    def test_unknown_charge_stays_held_and_no_replay(self):
        self.unknown=True;raw=self.raw()
        failure=self.failure(503,'billing_unconfirmed',lambda:self.gateway.embed(raw))
        self.assertEqual(failure.body['attempt_state'],'unknown')
        self.failure(409,'attempt_exists',lambda:self.gateway.embed(raw))
        self.assertEqual(self.wallet.state()['held'],4096);self.assertEqual(self.calls,1)

    def test_two_queries_plus_one_document_independent_no_queue(self):
        self.block=True
        with ThreadPoolExecutor(max_workers=3) as pool:
            jobs=[pool.submit(self.gateway.embed,self.raw(mode)) for mode in ['query','query','document']]
            self.assertTrue(self.ready.wait(0.6))
            self.failure(429,'busy',lambda:self.gateway.embed(self.raw('query')))
            self.failure(429,'busy',lambda:self.gateway.embed(self.raw('document')))
            self.release.set()
            for job in jobs:self.assertEqual(job.result()['dimensions'],4096)
        self.assertEqual(self.calls,3);self.assertEqual(self.wallet.state()['charged'],3)
        self.assertEqual(sorted(p for p,_ in self.deadlines),['document','query','query'])
        for purpose,left in self.deadlines:
            self.assertGreater(left,9.5 if purpose=='query' else 19.5)
            self.assertLessEqual(left,10 if purpose=='query' else 20)

    def test_expired_deadline_and_health_do_not_call_provider(self):
        self.failure(504,'model_timeout',lambda:self.gateway.embed(self.raw('query'),started=time.monotonic()-11))
        self.assertEqual(self.gateway.health(),{'status':'ready','profile_id':PROFILE})
        self.assertEqual(self.calls,0)
        (self.f.root/'runtime-binding-v1.json').unlink()
        self.failure(503,'budget_unavailable',self.gateway.health)


if __name__=='__main__':unittest.main()
