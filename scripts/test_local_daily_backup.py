"""Schedule, retention and interrupted publication for the local MySQL vault."""
import sqlite3
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path

from local_daily_backup import DAY, backup_due, export_snapshot, schedule
from local_mysql_backup import read_for_restore


class DailyBackups(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.vault = Path(self.temp.name) / 'daily.sqlite'
        self.project = 'fixture'
        self.start = 20000 * DAY

    def days(self):
        with closing(sqlite3.connect(self.vault)) as db:
            return [r[0] for r in db.execute('SELECT day FROM snapshots ORDER BY day')]

    def test_utc_midnights_and_rolling_retention(self):
        receipts = []
        now = self.start
        class Clock:
            def is_set(self):
                return len(receipts) >= 9
            def wait(self, seconds):
                nonlocal now
                delays.append(seconds)
                now += round(seconds * 1e9)
        delays = []
        schedule(self.vault, self.project, lambda: str(now).encode(), Clock(), receipts.append, clock=lambda: now)
        self.assertEqual(delays, [86400] * 9)
        self.assertEqual([r['expired_removed'] for r in receipts], [0]*7 + [1,1])
        self.assertEqual(self.days(), list(range(20002,20009)))
        out = self.vault.parent / 'export.dpapi'
        export_snapshot(self.vault, 20008, out)
        self.assertEqual(read_for_restore(out, now_ns=self.start+8*DAY), str(self.start+8*DAY).encode())

    def test_age_is_seven_full_days_not_just_calendar_date(self):
        def save(t):
            return backup_due(self.vault,self.project,lambda:b'data',clock=lambda:t)
        self.assertTrue(save(self.start + 123)['created'])
        self.assertEqual(save(self.start + 7*DAY + 122)['expired_removed'],0)
        self.assertEqual(save(self.start + 7*DAY + 123)['expired_removed'],1)

    def test_transient_error_is_reported_and_service_catches_up(self):
        now = self.start + DAY // 2
        results, delays = [], []
        class Clock:
            def is_set(self):
                return len(results) == 2
            def wait(self, seconds):
                nonlocal now
                delays.append(seconds)
                now += round(seconds * 1e9)
        def dump():
            if not results:
                raise OSError('test database not ready')
            return b'recovered'
        schedule(self.vault, self.project, dump, Clock(), results.append, clock=lambda: now)
        self.assertEqual([r['status'] for r in results], ['backup_failed', 'ready'])
        self.assertEqual(delays, [60, 12 * 3600 - 60])
        destination = self.vault.parent / 'existing.dpapi'
        destination.write_bytes(b'previous export')
        with self.assertRaises(FileExistsError):
            export_snapshot(self.vault, 20000, destination)
        self.assertEqual(destination.read_bytes(), b'previous export')

    def test_concurrent_writers_skip_duplicate_capture(self):
        barrier = threading.Barrier(2)
        calls = []
        def save():
            barrier.wait(5)
            def capture():
                calls.append(1)
                return b'concurrent'
            return backup_due(self.vault,self.project,capture,clock=lambda:self.start)
        with ThreadPoolExecutor(max_workers=2) as pool:
            rows = list(pool.map(lambda _: save(), range(2)))
        self.assertEqual(sorted(r['created'] for r in rows),[False,True])
        self.assertEqual(calls,[1])

    def test_failed_dump_preserves_previous_backup_and_retries(self):
        backup_due(self.vault,self.project,lambda:b'prior',clock=lambda:self.start)
        def fail():
            raise OSError('fixture failure')
        with self.assertRaises(OSError):
            backup_due(self.vault,self.project,fail,clock=lambda:self.start+8*DAY)
        self.assertEqual(self.days(),[20000])
        with self.assertRaisesRegex(ValueError,'another project'):
            backup_due(self.vault,'other',lambda:b'wrong',clock=lambda:self.start+8*DAY)
        with self.assertRaisesRegex(ValueError,'Clock precedes'):
            backup_due(self.vault,self.project,fail,clock=lambda:self.start-1)
        row = backup_due(self.vault,self.project,lambda:b'new',clock=lambda:self.start+8*DAY)
        self.assertEqual((row['created'],row['expired_removed'],self.days()),(True,1,[20008]))


if __name__ == '__main__':
    unittest.main()
