"""Document20 actual local TLS, explicit short deadline, no provider/project ledger."""
from pathlib import Path
import sys,time,unittest
from unittest.mock import patch
import embeddings as e
import google_embeddings as g
import test_embedding_transport as fixtures

class DocumentWaitTests(unittest.TestCase):
 @classmethod
 def setUpClass(cls):cls.certs=Path(sys.argv[1]).resolve()
 def setUp(self):
  fixtures.TransportTests.setUp(self)
  self.client=g.GoogleClient(self.client._credential,self.ledger)
 tearDown=fixtures.TransportTests.tearDown
 state=fixtures.TransportTests.state
 server=fixtures.TransportTests.server
 body=fixtures.TransportTests.body
 reply=fixtures.TransportTests.reply
 def test_document_survives_old_eight_and_eleven_second_ceilings(self):
  def delayed(peer,stop):
   if not stop.wait(12):self.reply(peer,stop)
  with patch.object(g,'resolve',return_value=['1.1.1.1']),self.server(delayed):
   started=time.monotonic();r=self.client.embed(['title\nself-authored source'],self.identifier,purpose='document')
   elapsed=time.monotonic()-started
  self.assertGreater(elapsed,11.9);self.assertLess(elapsed,20)
  self.assertEqual(self.client.timings['operation_budget_seconds'],20)
  self.assertEqual(len(r['vectors'][0]),4096);self.assertEqual(self.state(),('settled',1));self.assertEqual(len(self.requests),1)
 def test_short_document_deadline_retains_unknown_and_never_replays(self):
  def delayed(peer,stop):
   if not stop.wait(2):self.reply(peer,stop)
  with patch.object(g,'resolve',return_value=['1.1.1.1']),self.server(delayed):
   started=time.monotonic()
   with self.assertRaises(e.EmbeddingError):self.client.embed(['title\nsource'],self.identifier,purpose='document',deadline=started+.2)
   self.assertLess(time.monotonic()-started,.7)
  self.assertEqual(self.state(),('unknown',None));self.assertEqual(self.ledger.state()['held'],4096);self.assertEqual(len(self.requests),1)

if __name__=='__main__':
 suite=unittest.defaultTestLoader.loadTestsFromTestCase(DocumentWaitTests)
 sys.exit(0 if unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful() else 1)
