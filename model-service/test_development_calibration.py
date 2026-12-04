"""Owned temporary SQLite, synthetic vectors/fees; no model or project budget."""
from array import array
from contextlib import closing
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch
import uuid
import development_calibration as c
from budget import initialize,MAXIMUM


class CalibrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):cls.plan=json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name)
        self.file=self.root/'ledger.sqlite';initialize(self.file,MAXIMUM)
        with closing(sqlite3.connect(self.file)) as db:self.identity=db.execute('SELECT identity FROM budget').fetchone()[0]
        self.path=self.root/'plan.json';self.plan_copy=deepcopy(self.plan);self.sends=[]
        self.output=self.root
    def tearDown(self):self.temp.cleanup()
    def request(self):
        raw=json.dumps(self.plan_copy).encode();self.path.write_bytes(raw)
        return dict(identity=self.identity,credential='synthetic-calibration-key',plan_sha256=hashlib.sha256(raw).hexdigest(),attempt_ids=[uuid.uuid4().hex for _ in range(90)])
    def invoke(self,request,fail_at=None,bad_vector=False,offline_batch=False):
        owner=self
        class Client:
            def __init__(self,credential,ledger):self.ledger=ledger;self.receipt_shape=self.trusted_usage=None
            def embed(self,inputs,identifier,*,purpose):
                owner.assertEqual(purpose,'calibration_batch' if offline_batch else 'document');self.receipt_shape=self.trusted_usage=None
                self.ledger.reserve(identifier,'embedding',c.e.input_bound(inputs));self.ledger.begin_send(identifier)
                owner.sends.append(identifier)
                if len(owner.sends)==fail_at:
                    self.ledger.unknown(identifier);raise c.e.EmbeddingError('simulated unconfirmed receipt')
                self.ledger.settle(identifier,1)
                self.trusted_usage=dict(prompt_tokens=10,total_tokens=10,budget_units=1,provider_cost_usd='1E-7')
                self.receipt_shape={'scope':'synthetic-only','native_model':c.e.MODEL}
                return dict(vectors=[array('f',[1]+[0]*(4094 if bad_vector else 4095)) for _ in inputs],usage=self.trusted_usage,duration_ms=1)
        with patch.object(c,'PLAN',self.path),patch.object(c,'FILE',self.file),patch.object(c,'OUTPUT',self.output),patch.object(c,'SEED_PROGRESS',self.root/'seed-progress.json'),patch.object(c,'SEED_VECTORS',self.root/'seed-vectors.f32'),patch.object(c,'GoogleClient',Client),patch.object(c,'public_metadata',return_value={'scope':'synthetic-only'}):
            return c.run(request,offline_batch=offline_batch)
    def test_all_batches_have_unique_sources_fixed_dimensions_and_durable_fees(self):
        result=self.invoke(self.request())
        self.assertTrue(result['success']);self.assertEqual(len(self.sends),90);self.assertEqual(len(result['vectors']),358)
        self.assertEqual(result['after']['charged'],90);self.assertEqual(result['after']['held'],0)
        self.assertEqual((self.root/'vectors.f32').stat().st_size,358*16384)
        self.assertEqual(result['vectors_sha256'],hashlib.sha256((self.root/'vectors.f32').read_bytes()).hexdigest())
        self.assertEqual(json.loads((self.root/'progress.json').read_text())['success'],True)
    def test_ambiguous_second_batch_stops_and_keeps_the_whole_reservation(self):
        result=self.invoke(self.request(),fail_at=2)
        self.assertFalse(result['success']);self.assertEqual(len(self.sends),2)
        self.assertEqual(result['after']['charged'],1);self.assertEqual(result['after']['held'],4*4096)
        self.assertEqual(len(result['vectors']),4)
        self.assertIsNone(result['batches'][1]['trusted_usage'])
    def test_wrong_vector_cannot_erase_a_known_charge_or_start_later_batches(self):
        result=self.invoke(self.request(),bad_vector=True)
        self.assertFalse(result['success']);self.assertEqual(len(self.sends),1)
        self.assertEqual(result['after']['charged'],1);self.assertEqual(result['after']['held'],0)
        self.assertEqual(result['batches'][0]['trusted_usage']['provider_cost_usd'],'1E-7')
    def test_formal_scope_and_changed_input_refuse_before_any_dispatch(self):
        for kind in ('formal','changed-input','duplicate-attempt'):
            self.plan_copy=deepcopy(self.plan)
            if kind=='formal':self.plan_copy['cohort']='formal'
            if kind=='changed-input':self.plan_copy['batches'][0]['items'][0]['input']+=' changed'
            request=self.request()
            if kind=='duplicate-attempt':request['attempt_ids'][1]=request['attempt_ids'][0]
            with self.subTest(kind=kind),self.assertRaises(c.e.EmbeddingError):self.invoke(request)
        self.assertEqual(self.sends,[])

    def prepare_recovery(self):
        request=self.request();first=self.invoke(request,fail_at=3)
        self.assertFalse(first['success']);self.assertEqual(len(first['vectors']),8)
        progress=(self.root/'progress.json').read_bytes();data=(self.root/'vectors.f32').read_bytes()
        (self.root/'seed-progress.json').write_bytes(progress);(self.root/'seed-vectors.f32').write_bytes(data)
        retry=deepcopy(request);retry['attempt_ids'][2]=uuid.uuid4().hex
        retry['recovery']=dict(start_batch=2,progress_sha256=hashlib.sha256(progress).hexdigest(),vectors_sha256=hashlib.sha256(data).hexdigest())
        self.output=self.root/'resumed';self.output.mkdir();self.sends=[]
        return retry,request['attempt_ids'][2]
    def test_recovery_reuses_complete_prefix_without_releasing_uncertain_charge(self):
        request,old=self.prepare_recovery();result=self.invoke(request)
        self.assertTrue(result['success']);self.assertEqual(len(self.sends),88)
        self.assertEqual(result['inherited_batches'],2);self.assertEqual(len(result['vectors']),358)
        self.assertEqual(result['after']['charged'],90);self.assertEqual(result['after']['held'],16384)
        with closing(sqlite3.connect(self.file)) as db:self.assertEqual(db.execute('SELECT state,ceiling FROM attempts WHERE id=?',(old,)).fetchone(),('unknown',16384))
    def test_corrupt_recovery_prefix_or_fee_refuses_before_new_dispatch(self):
        request,_=self.prepare_recovery();original=(self.root/'seed-progress.json').read_bytes();data=(self.root/'seed-vectors.f32').read_bytes()
        for kind in ('bytes','fee','model'):
            proof=json.loads(original);binary=data
            if kind=='bytes':binary=bytes([data[0]^1])+data[1:]
            if kind=='fee':proof['batches'][0]['usage']['budget_units']+=1
            if kind=='model':proof['batches'][0]['receipt_shape']['native_model']='different-model'
            progress=json.dumps(proof).encode()
            (self.root/'seed-progress.json').write_bytes(progress);(self.root/'seed-vectors.f32').write_bytes(binary)
            request['recovery']['progress_sha256']=hashlib.sha256(progress).hexdigest();request['recovery']['vectors_sha256']=hashlib.sha256(binary).hexdigest()
            with self.subTest(kind=kind),self.assertRaises(c.e.EmbeddingError):self.invoke(request)
        self.assertEqual(self.sends,[])
    def test_offline_profile_is_explicit_and_cannot_be_enabled_by_request_json(self):
        request=self.request();request['offline_batch']=True
        with self.assertRaises(c.e.EmbeddingError):self.invoke(request)
        self.assertEqual(self.sends,[]);request.pop('offline_batch')
        result=self.invoke(request,offline_batch=True)
        self.assertTrue(result['success']);self.assertEqual(result['operation_profile'],'offline-batch32')


if __name__=='__main__':unittest.main(argv=[sys.argv[0]]+sys.argv[2:],verbosity=2)
