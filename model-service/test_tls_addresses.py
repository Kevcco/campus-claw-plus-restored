"""Unpaid TLS preparation rotates only live authenticated DNS addresses."""
import unittest
from unittest.mock import patch
import transport_pool as p
class Connection:
 def __init__(self,address,deadline,owner):self.address,self.deadline,self.owner=address,deadline,owner;self.closed=False
 def connect(self):
  self.owner.opened.append(self.address)
  if self.owner.fail_first and self.address=='1.1.1.1':raise OSError('unpaid synthetic timeout')
 def abort(self):self.closed=True
 def close(self):self.closed=True
 def settimeout(self,x):pass
class AddressTests(unittest.TestCase):
 def setUp(self):
  self.now=100.;self.opened=[];self.fail_first=False;self.addresses=['8.8.8.8','1.1.1.1']
  self.clock=patch.object(p.time,'monotonic',side_effect=lambda:self.now);self.clock.start();self.usable=patch.object(p,'usable',side_effect=lambda c:not c.closed);self.usable.start()
  self.pool=p.TransportPool(lambda deadline:self.addresses,lambda address,deadline:Connection(address,deadline,self),start=False)
 def tearDown(self):self.pool.stop();self.usable.stop();self.clock.stop()
 def test_preparation_rotates_only_between_validated_addresses(self):
  self.assertTrue(self.pool.prepare_one());self.assertTrue(self.pool.prepare_one());self.assertEqual(self.opened,['1.1.1.1','8.8.8.8']);self.assertEqual(len(self.pool._all),2)
  for c in self.pool._all:self.assertLessEqual(c.deadline,self.now+2)
 def test_failed_unpaid_first_address_does_not_pin_next_attempt(self):
  self.fail_first=True;self.assertFalse(self.pool.prepare_one());self.assertTrue(self.pool.prepare_one());self.assertEqual(self.opened,['1.1.1.1','8.8.8.8']);self.assertEqual(len(self.pool._idle),1)
 def test_private_address_rejected_and_active_capacity_stays_three(self):
  self.addresses=['127.0.0.1'];self.assertFalse(self.pool.prepare_one());self.assertEqual(self.opened,[])
  self.addresses=['8.8.8.8','1.1.1.1'];self.assertTrue(self.pool.prepare_one());self.assertTrue(self.pool.prepare_one())
  a=self.pool.acquire(self.addresses,self.now+20,'document');b=self.pool.acquire(self.addresses,self.now+10,'query');self.assertTrue(self.pool.prepare_one());c=self.pool.acquire(self.addresses,self.now+10,'query');self.assertFalse(self.pool.prepare_one());self.assertEqual(len(self.pool._all),3);self.assertFalse(a.connection.closed);a.close();b.close();c.close()
if __name__=='__main__':unittest.main(verbosity=2)
