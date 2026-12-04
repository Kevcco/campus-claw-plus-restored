from pathlib import Path
import json
import tempfile
import unittest
import uuid
import test_runtime_wallet as wallet_fixtures
from budget import BudgetError
from runtime_setup import projection, run
from runtime_wallet import read_binding

class SetupTests(unittest.TestCase):
 def setUp(self):
  self.fixture=wallet_fixtures.RuntimeWalletTests();self.fixture.setUp()
  self.root=self.fixture.root/'projection';self.root.mkdir()
 def tearDown(self):self.fixture.tearDown()
 def test_projection_exact_idempotent_and_no_ledger_change(self):
  before=self.fixture.ledger.state();projection(self.root,self.fixture.expected)
  original=(self.root/'binding.json').read_bytes()
  projection(self.root,self.fixture.expected)
  self.assertEqual(read_binding(self.root/'binding.json'),self.fixture.expected)
  self.assertEqual(original,(self.root/'binding.json').read_bytes());self.assertEqual(before,self.fixture.ledger.state())
 def test_different_binding_never_overwrites(self):
  projection(self.root,self.fixture.expected);original=(self.root/'binding.json').read_bytes()
  with self.assertRaises(BudgetError):projection(self.root,{**self.fixture.expected,'nonce':uuid.uuid4().hex})
  self.assertEqual(original,(self.root/'binding.json').read_bytes())
 def test_extra_file_or_partial_file_refused(self):
  p=self.root/'other';p.write_text('fixture')
  with self.assertRaises(BudgetError):projection(self.root,self.fixture.expected)
  self.assertFalse((self.root/'binding.json').exists());p.unlink()
  p=self.root/'binding.json';p.write_bytes(b'{');p.chmod(0o600)
  with self.assertRaises(BudgetError):projection(self.root,self.fixture.expected)
  self.assertEqual(p.read_bytes(),b'{')
 def test_closed_request_and_relative_location_refused(self):
  with self.assertRaises(BudgetError):projection(self.root,{**self.fixture.expected,'credential':'x'*32})
  with self.assertRaises(BudgetError):projection(Path('relative'),self.fixture.expected)
  with self.assertRaises(BudgetError):run('initialize',{})

if __name__=='__main__':unittest.main()
