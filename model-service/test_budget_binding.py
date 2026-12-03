"""Real SQLite identity/receipt controls. All amounts are simulated, no API."""
import sqlite3
from contextlib import closing
from pathlib import Path
import tempfile
import time
import unittest
import uuid
from budget import Ledger, initialize, MAXIMUM, BudgetError, Denied, Overrun


class BindingTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory();self.path = Path(self.temp.name)/'ledger.sqlite'
        initialize(self.path, MAXIMUM)
        with closing(sqlite3.connect(self.path)) as db:
            self.identity = db.execute('SELECT identity FROM budget').fetchone()[0]
        self.ledger = Ledger(self.path, MAXIMUM, self.identity)

    def tearDown(self): self.temp.cleanup()

    def test_identity_is_checked_for_every_transaction(self):
        with self.assertRaises(BudgetError): Ledger(self.path, MAXIMUM, 'f'*32)
        for bad in ('', True, 17, 'z'*32):
            with self.assertRaises(BudgetError): Ledger(self.path, MAXIMUM, bad)
        with closing(sqlite3.connect(self.path)) as db:
            db.execute('UPDATE budget SET identity=?',(uuid.uuid4().hex,));db.commit()
        with self.assertRaises(BudgetError): self.ledger.state()
        with self.assertRaises(BudgetError): self.ledger.reserve(uuid.uuid4().hex,'embedding',1)

    def test_actual_fee_is_recorded_before_policy_breach(self):
        identifier=uuid.uuid4().hex;self.ledger.reserve(identifier,'embedding',100)
        self.ledger.begin_send(identifier)
        with self.assertRaises(Overrun): self.ledger.settle(identifier,3,force_block=True)
        state=self.ledger.state();self.assertEqual((state['charged'],state['held'],state['available']),(3,0,0));self.assertTrue(state['breached'])
        with self.assertRaises(Denied): self.ledger.reserve(uuid.uuid4().hex,'chat',1)
        with self.assertRaises(Denied): self.ledger.settle(identifier,0)

    def test_invalid_policy_flag_leaves_sent_reservation_held(self):
        identifier=uuid.uuid4().hex;self.ledger.reserve(identifier,'embedding',100);self.ledger.begin_send(identifier)
        with self.assertRaises(BudgetError): self.ledger.settle(identifier,1,force_block=1)
        self.assertEqual(self.ledger.state()['held'],100)
        self.ledger.unknown(identifier)
        with self.assertRaises(Denied): self.ledger.cancel_before_send(identifier)

    def test_lock_wait_and_expired_operations_cannot_outlive_the_call_deadline(self):
        identifier=uuid.uuid4().hex
        with closing(sqlite3.connect(self.path)) as locker:
            locker.execute('BEGIN IMMEDIATE')
            started=time.monotonic()
            with self.assertRaises(BudgetError):
                self.ledger.reserve(identifier,'embedding',1,deadline=started+0.05)
            self.assertLess(time.monotonic()-started,0.5)
            locker.rollback()
        self.assertEqual(self.ledger.state()['held'],0)
        with self.assertRaises(BudgetError):
            self.ledger.reserve(identifier,'embedding',1,deadline=time.monotonic()-1)
        for bad in (True,float('nan'),float('inf'),'1'):
            with self.assertRaises(BudgetError):self.ledger.state(deadline=bad)
        self.ledger.reserve(identifier,'embedding',1)
        with self.assertRaises(BudgetError):self.ledger.begin_send(identifier,deadline=time.monotonic()-1)
        self.ledger.cancel_before_send(identifier)


if __name__=='__main__': unittest.main(verbosity=2)
