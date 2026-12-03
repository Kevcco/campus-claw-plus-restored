"""DI-SC-20..24: scoring boundaries, complete timings and authoritative citations."""
import unittest,math,copy
from semantic_formal_protocol import performance,public_citation,Actor
class ProtocolTests(unittest.TestCase):
 def test_missing_server_correlation_is_retained_as_failed_sample_never_no_answer(self):
  from unittest.mock import patch
  class Peer:
   def settimeout(self,x):pass
   def version(self):return 'TLSv1.3'
  peer=Peer()
  class Context:
   def wrap_socket(self,raw,server_hostname):return peer
  class Response:
   status=200;length=0
   def isclosed(self):return True
   def read1(self,n):return b''
   def getheader(self,key):return None
  class Connection:
   def __init__(self,*a,**kw):pass
   def request(self,*a):pass
   def getresponse(self):return Response()
   def close(self):pass
  class H:
   port=443;origin='https://campus.test';context=Context();proof={};private=[]
  actor=Actor(H())
  with patch('semantic_formal_protocol.socket.create_connection',return_value=peer),patch('semantic_formal_protocol.http.client.HTTPSConnection',Connection):
   row=actor.call('GET','/api/v1/document-search?mode=vector&q=synthetic')
   self.assertEqual(row['contract_error'],'AssertionError');self.assertIsNone(row['request_id']);self.assertIsNone(row['body']);self.assertEqual(len(actor.http.proof['http']),1)
   with self.assertRaises(AssertionError):actor.call('GET','/api/v1/document-index',want=200)
 def test_perf_retains_outliers_and_requires_all_responses(self):
  rows=[dict(duration_ms=6000,status=200,valid_semantic=True) for _ in range(100)]
  self.assertTrue(performance(rows)['passed']);rows[-1]['duration_ms']=90000
  self.assertEqual(performance(rows)['maximum_ms'],90000);self.assertTrue(performance(rows)['passed'])
  rows[0]['status']=504;self.assertFalse(performance(rows)['passed']);rows[0]['status']=200
  for r in rows[:6]:r['duration_ms']=6000.001
  self.assertFalse(performance(rows)['passed'])
  for bad in [rows[:99],[dict(duration_ms=math.nan,status=200,valid_semantic=True)]*100]:
   with self.assertRaises(AssertionError):performance(bad)
 def test_auth_mutations_have_actual_empty_body(self):
  calls=[]
  class H:private=[]
  actor=Actor(H());actor.access='synthetic';actor.refresh_cookie='synthetic-cookie'
  def call(method,path,body=None,**kw):
   calls.append((path,body))
   if path.endswith('/csrf'):return {'body':{'csrf_token':'synthetic-csrf'}}
   return {'body':{'token_type':'Bearer','access_token':'synthetic-new','principal':{'class_id':'9'}}}
  actor.call=call;actor.refresh();actor.logout()
  self.assertTrue(all(body is None for path,body in calls))
 def test_flat_source_is_exact(self):
  row=dict(document_id='7',chunk_id='8',version=1,title='Title',unit=2,char_start=3,char_end=6,quote='资料A')
  item=dict(document_id='7',chunk_id='8',document_version=1,title='Title',location=dict(kind='docx_paragraph',unit=2,char_start=3,char_end=6),quote='资料A',url='/api/v1/documents/7')
  public_citation(item,row)
  for mutate in [lambda x:x.update(document_id='9'),lambda x:x.update(document_version=2),lambda x:x.update(quote='资料B'),lambda x:x['location'].update(char_end=7),lambda x:x.update(score=.9)]:
   bad=copy.deepcopy(item);mutate(bad)
   with self.assertRaises(AssertionError):public_citation(bad,row)
if __name__=='__main__':unittest.main()
