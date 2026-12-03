"""Glue tests with simulated fees only; never evidence of provider quality."""
from array import array
from contextlib import closing
import hashlib
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch
import uuid
sys.path.insert(0,str(Path(__file__).resolve().parent))
import development_probe as p
from budget import initialize, MAXIMUM


class ProbeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):cls.prepared=json.loads(Path(sys.argv[1]).read_text())
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.directory=Path(self.temp.name);self.file=self.directory/'ledger.sqlite'
        initialize(self.file,MAXIMUM)
        with closing(sqlite3.connect(self.file)) as db:identity=db.execute('SELECT identity FROM budget').fetchone()[0]
        self.request=dict(identity=identity,attempt_id=uuid.uuid4().hex,credential='x'*32,input=self.prepared['input'],input_sha256=self.prepared['input_sha256'])
        self.dispatches=[]
    def tearDown(self):self.temp.cleanup()
    def invoke(self,failure=False,metadata_failure=False):
        owner=self
        class Client:
            def __init__(self,credential,ledger):owner.assertEqual(credential,'x'*32);self.ledger=ledger
            def embed(self,inputs,identifier,*,purpose):
                owner.dispatches.append(identifier);owner.assertEqual(inputs,[owner.prepared['input']]);owner.assertEqual(purpose,'document')
                self.ledger.reserve(identifier,'embedding',4096);self.ledger.begin_send(identifier)
                if failure:
                    self.ledger.unknown(identifier);raise p.e.EmbeddingError('receipt unconfirmed')
                self.ledger.settle(identifier,1)
                return dict(vectors=[array('f',[1]+[0]*4095)],usage=dict(prompt_tokens=3,total_tokens=3,budget_units=1,provider_cost_usd='0.0000001'),duration_ms=1)
        with patch.object(p,'FILE',self.file),patch.object(p,'OUTPUT',self.directory),patch.object(p,'GoogleClient',Client), \
             patch.object(p,'public_metadata',side_effect=p.e.EmbeddingError('price metadata unavailable') if metadata_failure else None,return_value={'scope':'synthetic-unit-only'}):
            return p.run(self.request)
    def test_known_input_one_send_and_only_vector_digest_in_report(self):
        result=self.invoke();self.assertTrue(result['success']);self.assertEqual(len(self.dispatches),1)
        self.assertEqual(result['after']['charged'],1);self.assertEqual(result['after']['held'],0)
        self.assertEqual(result['dimension'],4096);self.assertEqual((self.directory/'vector.f32').stat().st_size,16384)
        self.assertEqual(hashlib.sha256((self.directory/'vector.f32').read_bytes()).hexdigest(),result['vector_sha256'])
        self.assertNotIn(self.request['credential'],json.dumps(result))
    def test_uncertain_receipt_stays_held_and_is_reported_as_failure(self):
        result=self.invoke(failure=True);self.assertFalse(result['success']);self.assertEqual(result['attempt']['state'],'unknown')
        self.assertEqual(result['after']['charged'],0);self.assertEqual(result['after']['held'],4096)
        self.assertFalse((self.directory/'vector.f32').exists());self.assertEqual(len(self.dispatches),1)
    def test_price_metadata_failure_sends_no_model_request(self):
        result=self.invoke(metadata_failure=True);self.assertFalse(result['success']);self.assertIsNone(result['attempt'])
        self.assertEqual(result['after']['available'],MAXIMUM);self.assertEqual(self.dispatches,[])
    def test_formal_or_modified_text_and_extra_fields_refuse_before_dispatch(self):
        original=self.request.copy();self.request['input']+=' changed'
        with self.assertRaises(p.e.EmbeddingError):self.invoke()
        self.request=original;self.request['extra']='unregistered'
        with self.assertRaises(p.e.EmbeddingError):self.invoke()
        self.assertEqual(self.dispatches,[])


if __name__=='__main__':unittest.main(argv=[sys.argv[0]]+sys.argv[2:],verbosity=2)
