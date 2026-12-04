import sys
from pathlib import Path

from contextlib import closing
import sqlite3
import threading
import time
import unittest
from unittest.mock import patch
import uuid
import embeddings as e
import test_embeddings as embedding_fixtures

class CancelTests(unittest.TestCase):
 def setUp(self):self.f=embedding_fixtures.ClientTests();self.f.setUp()
 def tearDown(self):self.f.tearDown()
 def test_deadline_cannot_extend_or_start_after_expiry(self):
  for deadline in (time.monotonic()-1,float('inf'),True):
   with patch.object(self.f.client,'resolve') as dns:
    with self.assertRaises((e.EmbeddingError,TimeoutError)):
     self.f.client.embed(['text'],uuid.uuid4().hex,purpose='query',deadline=deadline)
    dns.assert_not_called()
  self.assertEqual(self.f.ledger.state()['held'],0)
 def test_cancel_before_dns_has_no_dispatch_or_charge(self):
  self.f.client.cancel()
  with patch.object(self.f.client,'resolve') as dns:
   with self.assertRaises(e.EmbeddingError):self.f.client.embed(['text'],uuid.uuid4().hex,purpose='document')
   dns.assert_not_called()
  self.assertEqual(self.f.ledger.state()['available'],20000000)
 def test_cancel_after_send_aborts_and_keeps_unknown(self):
  owner=self;sent=threading.Event();closed=threading.Event();errors=[];identifier=uuid.uuid4().hex
  class Conn:
   peer=None
   def __init__(self):self.peer=self
   def connect(self):pass
   def settimeout(self,n):pass
   def request(self,*a,**k):sent.set()
   def getresponse(self):closed.wait(2);raise OSError('synthetic canceled transport')
   def abort(self):closed.set()
   def close(self):closed.set()
  def run():
   try:self.f.client.embed(['text'],identifier,purpose='document')
   except e.EmbeddingError:errors.append(True)
  with patch.object(self.f.client,'resolve',return_value=['1.1.1.1']),patch.object(self.f.client,'connection',return_value=Conn()):
   t=threading.Thread(target=run);t.start();self.assertTrue(sent.wait(1));start=time.monotonic();self.f.client.cancel();t.join(1)
   self.assertFalse(t.is_alive());self.assertTrue(errors);self.assertLess(time.monotonic()-start,1)
  with closing(sqlite3.connect(self.f.path)) as db:self.assertEqual(db.execute('SELECT state FROM attempts WHERE id=?',(identifier,)).fetchone(),('unknown',))
  self.assertEqual(self.f.ledger.state()['held'],4096)

if __name__=='__main__':unittest.main()
