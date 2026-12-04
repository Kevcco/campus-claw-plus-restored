"""DI-SC-24: proactive TLS spare, hard expiry and active-lease ownership."""
import time,unittest
from unittest.mock import patch
import transport_pool as p
import embeddings as e
class Connection:
 def __init__(self,address,deadline,owner):self.address,self.deadline,self.owner=address,deadline,owner;self.closed=False;self.requests=0;self.peer=self
 def connect(self):
  if self.owner.fail:raise OSError('synthetic unpaid preparation failure')
  self.owner.prepared_with_ready.append(len(self.owner.pool._idle))
 def abort(self):self.closed=True
 def close(self):self.closed=True
 def settimeout(self,x):pass
class TLSPreparationTests(unittest.TestCase):
 def setUp(self):
  self.now=100.;self.fail=False;self.prepared_with_ready=[];self.connections=[]
  self.clock=patch.object(p.time,'monotonic',side_effect=lambda:self.now);self.clock.start();self.usable=patch.object(p,'usable',side_effect=lambda c:not c.closed);self.usable.start()
  def factory(address,deadline):c=Connection(address,deadline,self);self.connections.append(c);return c
  self.pool=p.TransportPool(lambda d:['8.8.8.8'],factory,start=False)
 def tearDown(self):self.pool.stop();self.usable.stop();self.clock.stop()
 def two(self):self.assertTrue(self.pool.prepare_one());self.assertTrue(self.pool.prepare_one());return self.connections[:]
 def test_spare_exists_before_old_idle_is_retired(self):
  old=self.two();self.now+=5;self.assertTrue(self.pool.prepare_one());self.assertEqual(len(self.pool._all),3);self.assertTrue(all(not c.closed for c in old));self.assertEqual(self.prepared_with_ready[-1],2)
  self.assertTrue(self.pool.prepare_one());self.assertEqual(sum(c.closed for c in old),1);self.assertEqual(len(self.pool._idle),3);self.assertGreaterEqual(self.prepared_with_ready[-1],2)
 def test_failed_spare_never_discards_last_two_ready(self):
  old=self.two();self.now+=5;self.fail=True;self.assertFalse(self.pool.prepare_one());self.assertEqual(len(self.pool._idle),2);self.assertTrue(all(not c.closed for c in old));self.fail=False;self.assertTrue(self.pool.prepare_one())
 def test_active_lease_is_not_retired_or_aborted(self):
  old=self.two();lease=self.pool.acquire(['8.8.8.8'],self.now+8,'document');self.now+=5;self.assertTrue(self.pool.prepare_one());self.assertFalse(lease.connection.closed);self.assertFalse(self.pool.prepare_one());self.assertFalse(lease.connection.closed);lease.finish(True);self.pool.prepare_one();self.assertFalse(old[0].closed)
 def test_idle20_and_lifetime300_still_fail_closed(self):
  self.two();self.now+=20
  with self.assertRaises(e.EmbeddingError):self.pool.acquire(['8.8.8.8'],self.now+1,'query')
  self.assertEqual(len(self.pool._all),0);self.pool.prepare_one();c=self.pool._idle[0];self.pool._all[c]=(self.now-300,self.now)
  with self.assertRaises(e.EmbeddingError):self.pool.acquire(['8.8.8.8'],self.now+1,'query')
 def test_total_capacity_and_zero_model_requests_are_unchanged(self):
  self.two();a=self.pool.acquire(['8.8.8.8'],self.now+1,'query');b=self.pool.acquire(['8.8.8.8'],self.now+1,'query');self.assertTrue(self.pool.prepare_one());c=self.pool.acquire(['8.8.8.8'],self.now+1,'query');self.assertFalse(self.pool.prepare_one());self.assertEqual(len(self.pool._all),3);self.assertEqual(sum(x.requests for x in self.connections),0);a.close();b.close();c.close()
 def test_lifetime_renewal_starts_before_original300_deadline(self):
  old=self.two();self.now=370
  for c in old:self.pool._all[c]=(100,369.9)
  self.assertTrue(self.pool.prepare_one());self.assertTrue(all(not c.closed for c in old));self.assertEqual(len(self.pool._idle),3)
if __name__=='__main__':unittest.main(verbosity=2)
