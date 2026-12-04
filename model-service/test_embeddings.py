"""Client unit fixtures are synthetic, never real embedding/quality evidence."""
from copy import deepcopy
from contextlib import closing
from decimal import Decimal
import io
import json
import math
from pathlib import Path
import sqlite3
import ssl
import tempfile
import unittest
from unittest.mock import patch
import uuid

from budget import Ledger, initialize, MAXIMUM
import embeddings as e


class ClientTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.path=Path(self.temp.name)/'budget.sqlite'
        initialize(self.path,MAXIMUM)
        with closing(sqlite3.connect(self.path)) as db:self.identity=db.execute('SELECT identity FROM budget').fetchone()[0]
        self.ledger=Ledger(self.path,MAXIMUM,self.identity)
        self.secret='fixture-key-123456';self.client=e.Client(self.secret,self.ledger)
        self.connections=[];self.sent=[]

    def tearDown(self):self.temp.cleanup()

    def state(self,identifier):
        with closing(sqlite3.connect(self.path)) as db:return db.execute('SELECT state,actual FROM attempts WHERE id=?',(identifier,)).fetchone()

    def response(self,count=1):
        return dict(model=e.MODEL,object='list',usage=dict(prompt_tokens=10,total_tokens=10,cost=0.0000001,is_byok=False),
                    data=[dict(index=i,object='embedding',embedding=[1 if j==i else 0 for j in range(4096)]) for i in reversed(range(count))])

    def invoke(self,data=None,*,inputs=None,identifier=None,status=200,fail=None,content_type='application/json'):
        owner=self;data=self.response() if data is None else data;inputs=['course text'] if inputs is None else inputs
        identifier=identifier or uuid.uuid4().hex
        raw=json.dumps(data).encode() if not isinstance(data,bytes) else data
        class Peer:
            def settimeout(self,_):pass
        class Response:
            def __init__(self):self.status=status;self.stream=io.BytesIO(raw);self.length=len(raw)
            def getheader(self,_,default=''):return content_type
            def close(self):self.stream.close()
            def isclosed(self):return self.length==0
            def read1(self,n):
                if fail=='read':raise TimeoutError()
                part=self.stream.read(n);self.length-=len(part);return part
        class Connection:
            def __init__(self,address,deadline):self.peer=Peer();self.closed=False;owner.connections.append(self)
            def connect(self):
                if fail=='tls':raise ssl.SSLCertVerificationError('untrusted fixture')
            def request(self,method,path,body,headers):
                self.asserted=(method,path)
                assert owner.state(identifier)[0]=='sent', 'body before durable send grant'
                payload=json.loads(body);assert payload['provider']['allow_fallbacks'] is False
                assert payload['provider']['only']==['nebius/bf16'] and payload['provider']['order']==['nebius/bf16']
                assert payload['provider']['max_price']==dict(prompt='0.01',completion='0',request='0')
                assert payload['provider']['data_collection']=='deny'
                assert payload['model']==e.MODEL and payload['encoding_format']=='float'
                assert 'dimensions' not in payload and payload['input']==inputs
                assert owner.secret not in body.decode() and headers['Authorization']=='Bearer '+owner.secret
                owner.sent.append(payload)
                if fail=='send':raise OSError('upstream text includes '+owner.secret)
            def getresponse(self):return Response()
            def abort(self):self.closed=True
            def close(self):self.closed=True
        with patch.object(e,'resolve',return_value=['1.1.1.1']),patch.object(e,'Connection',Connection):
            return self.client.embed(inputs,identifier,purpose='document')

    def test_success_charges_once_normalizes_float32_and_reorders_by_input_index(self):
        identifier=uuid.uuid4().hex
        result=self.invoke(self.response(2),inputs=['first','second'],identifier=identifier)
        self.assertEqual(result['reserved_units'],8192)
        self.assertEqual(result['usage']['budget_units'],1)
        self.assertEqual(result['usage']['provider_cost_usd'],'1E-7')
        self.assertEqual(result['vectors'][0][0],1);self.assertEqual(result['vectors'][1][1],1)
        self.assertEqual(len(result['vectors'][0]),4096)
        self.assertAlmostEqual(sum(x*x for x in result['vectors'][0]),1)
        self.assertEqual(self.state(identifier),('settled',1));self.assertEqual(self.ledger.state()['held'],0)
        self.assertTrue(all(c.closed for c in self.connections))
        with self.assertRaises(e.EmbeddingError):self.invoke(identifier=identifier)
        self.assertEqual(len(self.sent),1)

    def test_connect_or_certificate_failure_cancels_only_unsent_credit(self):
        identifier=uuid.uuid4().hex
        with self.assertRaises(e.EmbeddingError):self.invoke(identifier=identifier,fail='tls')
        self.assertEqual(self.state(identifier),('canceled',None));self.assertEqual(self.ledger.state()['held'],0)
        self.assertEqual(self.sent,[])

    def test_partial_send_timeout_error_status_and_redirect_remain_held_without_retry(self):
        for options in [dict(fail='send'),dict(fail='read'),dict(status=503),dict(status=302),dict(content_type='text/event-stream')]:
            with self.subTest(options=options):
                identifier=uuid.uuid4().hex;count=len(self.sent)
                with self.assertRaises(e.EmbeddingError) as error:self.invoke(identifier=identifier,**options)
                self.assertNotIn(self.secret,str(error.exception));self.assertEqual(self.state(identifier),('unknown',None))
                self.assertEqual(len(self.sent),count+1)

    def test_missing_or_untrusted_receipts_never_become_free(self):
        for change in [lambda d:d.pop('usage'),lambda d:d['usage'].pop('cost'),lambda d:d['usage'].pop('is_byok'),
                       lambda d:d['usage'].update(is_byok=True),lambda d:d['usage'].update(cost=-1),
                       lambda d:d['usage'].update(total_tokens=11),lambda d:d['usage'].update(prompt_tokens=True)]:
            data=self.response();change(data);identifier=uuid.uuid4().hex
            with self.assertRaises(e.EmbeddingError):self.invoke(data,identifier=identifier)
            self.assertEqual(self.state(identifier),('unknown',None))
        duplicated=json.dumps(self.response()).replace('"cost": 1e-07','"cost": 1e-07, "cost": 0')
        self.assertNotEqual(duplicated,json.dumps(self.response()))
        identifier=uuid.uuid4().hex
        with self.assertRaisesRegex(e.EmbeddingError,'response ambiguous'):self.invoke(duplicated.encode(),identifier=identifier)
        self.assertEqual(self.state(identifier),('unknown',None))

    def test_invalid_vectors_keep_trustworthy_actual_charge(self):
        for change in [lambda d:d.update(model='other-model'),lambda d:d['data'][0].update(index=True),
                       lambda d:d['data'][0].update(index=1),lambda d:d['data'][0].update(embedding=[0]*4096),
                       lambda d:d['data'][0].update(embedding=[1]*4095),lambda d:d['data'][0]['embedding'].__setitem__(0,True),
                       lambda d:d['data'][0]['embedding'].__setitem__(0,10**200)]:
            data=self.response();change(data);identifier=uuid.uuid4().hex
            with self.assertRaises(e.EmbeddingError):self.invoke(data,identifier=identifier)
            self.assertEqual(self.state(identifier),('settled',1))
        data=self.response(2);data['data'][0]['index']=0
        with self.assertRaises(e.EmbeddingError):self.invoke(data,inputs=['a','b'])

    def test_price_violation_records_actual_then_blocks_all_future_services(self):
        data=self.response();data['usage'].update(prompt_tokens=1,total_tokens=1,cost=0.00001)
        identifier=uuid.uuid4().hex
        with self.assertRaises(e.EmbeddingError):self.invoke(data,identifier=identifier)
        self.assertEqual(self.state(identifier),('overrun',100))
        self.assertTrue(self.ledger.state()['breached']);self.assertEqual(self.ledger.state()['available'],0)
        count=len(self.sent)
        with self.assertRaises(e.EmbeddingError):self.invoke()
        self.assertEqual(len(self.sent),count)

    def test_empty_invalid_oversized_inputs_and_unbound_ledger_refuse(self):
        with self.assertRaises(e.EmbeddingError):e.Client(self.secret,Ledger(self.path,MAXIMUM))
        for data in [[],[''],['  '],['x\x00'],['\ud800'],['a'*12289],['a']*17,['a'*12288]*11]:
            with self.subTest(data_type=type(data).__name__):
                with patch.object(e,'resolve',side_effect=AssertionError('DNS must not run')):
                    with self.assertRaises(e.EmbeddingError):self.client.embed(data,uuid.uuid4().hex,purpose='query')
        self.assertEqual(self.ledger.state()['held'],0)

    def test_dns_rejects_non_global_and_mixed_answers(self):
        for values in [[],['127.0.0.1'],['169.254.169.254'],['100.64.0.1'],['::1'],['::ffff:127.0.0.1'],['1.1.1.1','10.0.0.1'],['224.0.0.1'],
                       ['fec0::1'],['64:ff9b::a00:1'],['64:ff9b::7f00:1'],['2002:808:808::1'],['::ffff:8.8.8.8'],['2606:4700:4700::1111%1'],[16843009]]:
            with self.assertRaises(e.EmbeddingError):e.public_addresses(values)
        self.assertEqual(e.public_addresses(['2606:4700:4700::1111','1.1.1.1']),['1.1.1.1','2606:4700:4700::1111'])

    def test_decimal_rounding_and_context_upper_bound_are_not_float_money(self):
        self.assertEqual(e.units(Decimal('0.0000000001')),1)
        self.assertEqual(e.units(Decimal('0.0000001')),1)
        self.assertEqual(e.units(Decimal('0.00000010000000000000000000000000001')),2)
        self.assertEqual(e.units(Decimal('1e-1000000')),1)
        self.assertEqual(e.input_bound(['x']),4096)
        self.assertEqual(e.input_bound(['x']*16),65536)
        for bad in [float('nan'),Decimal('NaN'),True,-1,None,Decimal('1e1000000'),Decimal('0.'+'1'*33)]:
            with self.assertRaises(e.EmbeddingError):e.units(bad)


if __name__=='__main__':unittest.main(verbosity=2)
