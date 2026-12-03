"""DI-SC-24: unpaid authenticated refresh, strict expiry and bounded shutdown."""
import threading,time,unittest
from unittest.mock import patch
import google_embeddings as g
import embeddings as e
from transport_pool import TransportPool
class DNSPreparationTests(unittest.TestCase):
 def setUp(self):self.saved=g._cache,g._refresh_at;g._cache=(time.monotonic()+30,('1.1.1.1',));g._refresh_at=0
 def tearDown(self):g._cache,g._refresh_at=self.saved
 def test_unexpired_snapshot_does_not_wait_for_real_refresh_lock(self):
  entered,release=threading.Event(),threading.Event();deadlines=[]
  def fetch(deadline):deadlines.append(deadline);entered.set();self.assertTrue(release.wait(1));return ['8.8.8.8'],60
  started=time.monotonic()
  with patch.object(g,'fetch',side_effect=fetch):
   worker=threading.Thread(target=g.refresh);worker.start();self.assertTrue(entered.wait(.5))
   try:
    t=time.monotonic();self.assertEqual(g.resolve(t+.05),['1.1.1.1']);self.assertLess(time.monotonic()-t,.02)
   finally:release.set();worker.join(1)
  self.assertFalse(worker.is_alive());self.assertLessEqual(deadlines[0]-started,2.05);self.assertEqual(g._cache[1],('8.8.8.8',));self.assertLessEqual(g._cache[0]-time.monotonic(),60)
 def test_failed_refresh_preserves_exact_expiry_and_never_serves_expired(self):
  old=g._cache
  with patch.object(g,'fetch',side_effect=OSError('synthetic no network')):
   self.assertFalse(g.refresh());self.assertEqual(g._cache,old)
   g._cache=(time.monotonic()-.01,old[1])
   with self.assertRaises(e.EmbeddingError):g.resolve(time.monotonic()+.05)
  self.assertGreaterEqual(g._refresh_at,time.monotonic()+.4)
 def test_native_short_or_zero_ttl_not_extended(self):
  with patch.object(g,'fetch',return_value=(['8.8.8.8'],4)):
   before=time.monotonic();self.assertTrue(g.refresh());self.assertLessEqual(g._cache[0]-before,4.01);self.assertLessEqual(g._refresh_at-before,2.01)
  g._refresh_at=0
  with patch.object(g,'fetch',return_value=(['8.8.8.8'],0)):
   self.assertTrue(g.refresh());self.assertLessEqual(g._cache[0],time.monotonic())
 def test_invalid_answers_and_deadlines_cannot_use_cache(self):
  old=g._cache
  for value in [(['127.0.0.1'],60),(['8.8.8.8'],61),(['8.8.8.8'],True)]:
   g._refresh_at=0
   with patch.object(g,'fetch',return_value=value):self.assertFalse(g.refresh());self.assertEqual(g._cache,old)
  with self.assertRaises(e.EmbeddingError):g.resolve(time.monotonic()-1)
 def test_refresh_is_singleflight_and_not_early_or_expired(self):
  with patch.object(g,'fetch',side_effect=AssertionError('must not fetch')):
   g._refresh_at=time.monotonic()+20;self.assertFalse(g.refresh());g._refresh_at=0
   g._lock.acquire()
   try:self.assertFalse(g.refresh())
   finally:g._lock.release()
   g._cache=(time.monotonic()-1,('1.1.1.1',));self.assertFalse(g.refresh())
 def test_existing_preparation_thread_renews_and_stops_without_model(self):
  called=threading.Event();pool=TransportPool(lambda deadline:['8.8.8.8'],start=False);pool.refresher=lambda:called.set();pool.prepare_one=lambda:False
  pool._thread=threading.Thread(target=pool._run);pool._thread.start();self.assertTrue(called.wait(.5));pool.stop();self.assertFalse(pool._thread.is_alive())
if __name__=='__main__':unittest.main(verbosity=2)
