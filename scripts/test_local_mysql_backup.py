"""Windows local backup admission boundaries for DO-SC-19/20."""
import tempfile
import unittest
from pathlib import Path

from local_mysql_backup import InvalidBackup, MAX_AGE_NS, read_for_restore, seal


class RestoreAdmission(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.path = Path(self.directory.name) / 'snapshot.dpapi'
        self.captured = 1_700_000_000_000_000_000
        self.path.write_bytes(seal(b'synthetic database snapshot', self.captured))

    def test_fresh_and_exactly_24h_are_eligible(self):
        for age in (0, MAX_AGE_NS):
            self.assertEqual(read_for_restore(self.path, now_ns=self.captured + age),
                             b'synthetic database snapshot')

    def test_authenticated_time_bounds(self):
        for age, reason in [(-1, 'future'), (MAX_AGE_NS + 1, 'expired')]:
            with self.subTest(reason=reason), self.assertRaisesRegex(InvalidBackup, reason):
                read_for_restore(self.path, now_ns=self.captured + age)

    def test_tampering_and_absence(self):
        encrypted = bytearray(self.path.read_bytes())
        encrypted[-1] ^= 1
        self.path.write_bytes(encrypted)
        with self.assertRaisesRegex(InvalidBackup, 'damaged'):
            read_for_restore(self.path, now_ns=self.captured)
        self.path.unlink()
        with self.assertRaisesRegex(InvalidBackup, 'missing'):
            read_for_restore(self.path, now_ns=self.captured)


if __name__ == '__main__':
    unittest.main()
