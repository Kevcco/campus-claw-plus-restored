"""DI-SC-24: simulated native prices, real temporary ledger; no model calls."""
from decimal import Decimal
import unittest
import uuid

import embeddings as e
import test_embeddings as fixtures


class PriceTests(unittest.TestCase):
    def setUp(self):
        self.fixture = fixtures.ClientTests()
        self.fixture.setUp()

    def tearDown(self):
        self.fixture.tearDown()

    def test_published_price_overrun_below_user_ceiling_still_blocks(self):
        f = self.fixture
        data = f.response()
        data['usage']['cost'] = 0.0000002  # 2x published cap, below user cap.
        identifier = uuid.uuid4().hex
        with self.assertRaisesRegex(e.EmbeddingError, '^billing limit breached$'):
            f.invoke(data, identifier=identifier)
        self.assertEqual(f.state(identifier), ('overrun', 2))
        self.assertEqual(f.ledger.state()['held'], 0)
        self.assertTrue(f.ledger.state()['breached'])
        self.assertEqual(f.ledger.state()['available'], 0)
        sent = len(f.sent)
        with self.assertRaises(e.EmbeddingError):
            f.invoke()
        self.assertEqual(len(f.sent), sent)

    def test_exact_native_cap_accepts_upward_budget_rounding(self):
        usage = {'prompt_tokens': 1, 'total_tokens': 1,
                 'cost': Decimal('0.00000001'), 'is_byok': False}
        actual = e.receipt({'usage': usage}, 1)
        self.assertEqual(actual['budget_units'], 1)
        self.assertFalse(actual['force_block'])
        usage['cost'] = Decimal('0.0000000100000000000000000000001')
        actual = e.receipt({'usage': usage}, 1)
        self.assertEqual(actual['budget_units'], 1)
        self.assertTrue(actual['force_block'])

    def test_user_cap_remains_an_independent_limit(self):
        from unittest.mock import patch
        usage = {'prompt_tokens': 1, 'total_tokens': 1,
                 'cost': Decimal('0.00000001'), 'is_byok': False}
        with patch.object(e, 'INPUT_CNY_PER_MILLION', Decimal('0.01')):
            self.assertTrue(e.receipt({'usage': usage}, 1)['force_block'])


if __name__ == '__main__':
    unittest.main(verbosity=2)
