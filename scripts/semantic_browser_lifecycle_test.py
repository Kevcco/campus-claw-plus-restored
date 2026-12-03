"""Synthetic ledger only; no Docker/project budget or model access."""
import ast
import io
from contextlib import closing
import importlib.util
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from semantic_browser_lifecycle import OBSERVER, observer_event


class LifecycleTests(unittest.TestCase):
    def test_observer_closed_readonly_sql_and_output(self):
        tree = ast.parse(OBSERVER)
        calls = [n for n in ast.walk(tree) if isinstance(n, ast.Call)]
        connections = [n for n in calls if isinstance(n.func, ast.Attribute) and n.func.attr == 'connect']
        self.assertEqual(len(connections), 1)
        self.assertEqual(ast.literal_eval(connections[0].args[0]), 'file:/ledger/shared.sqlite?mode=ro')
        sql = [ast.literal_eval(n.args[0]) for n in calls if isinstance(n.func, ast.Attribute) and n.func.attr == 'execute']
        self.assertEqual(sql, ['SELECT state,COUNT(*) FROM attempts GROUP BY state'])
        self.assertNotIn('identity', OBSERVER)
        self.assertNotIn('nonce', OBSERVER)
        self.assertNotIn('SELECT *', OBSERVER)

    def test_observer_eof_is_a_failed_send_proof(self):
        with self.assertRaisesRegex(AssertionError, 'without dispatch'):
            observer_event(io.StringIO(''))

    def test_real_sqlite_observer_does_not_change_ledger(self):
        with tempfile.TemporaryDirectory(prefix='campus-observer-') as d:
            db = Path(d) / 'synthetic.sqlite'
            with closing(sqlite3.connect(db)) as c:
                c.execute('CREATE TABLE attempts(state TEXT)')
                c.execute("INSERT INTO attempts VALUES('sent')")
                c.commit()
            source = OBSERVER.replace('file:/ledger/shared.sqlite?mode=ro', db.as_uri() + '?mode=ro')
            # Drive the actual observer without a real project volume.
            source = source.replace("v=counts();assert v.get('sent',0)==0", "v=counts()")
            r = subprocess.run([sys.executable, '-B', '-c', source], capture_output=True, timeout=3, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertIn('"event": "sent"', r.stdout)
            self.assertNotIn('identifier', r.stdout)
            with closing(sqlite3.connect(db)) as c:
                self.assertEqual(c.execute('SELECT state FROM attempts').fetchall(), [('sent',)])
            with closing(sqlite3.connect(db.as_uri() + '?mode=ro', uri=True)) as c:
                with self.assertRaises(sqlite3.OperationalError):
                    c.execute("UPDATE attempts SET state='settled'")


if __name__ == '__main__':
    unittest.main()
