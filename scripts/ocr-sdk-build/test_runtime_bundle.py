"""DI-SC-19 restore rejection tests; synthetic packages are not runtime proof."""
import hashlib
import io
import json
from pathlib import Path
import stat
import tempfile
import unittest
import warnings
import zipfile

from restore_runtime_bundle import BundleRejected, restore


def package(entries, special=None, comment=b''):
    stream = io.BytesIO()
    with warnings.catch_warnings():
        warnings.simplefilter('ignore', UserWarning)
        with zipfile.ZipFile(stream, 'w') as archive:
            archive.comment = comment
            for name, body in entries:
                info = zipfile.ZipInfo(name)
                info.external_attr = (stat.S_IFREG | 0o644) << 16
                if special:
                    special(info)
                archive.writestr(info, body)
    return stream.getvalue()


def contract(data, entries):
    return {'archive_bytes': len(data), 'max_archive_bytes': 65536,
            'archive_sha256': hashlib.sha256(data).hexdigest(),
            'member_count': len(entries), 'total_expanded_bytes': sum(len(b) for _, b in entries),
            'max_file_bytes': 4096,
            'members': {name: {'bytes': len(body), 'sha256': hashlib.sha256(body).hexdigest()}
                        for name, body in entries}}


class BundleTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='campus-runtime-bundle-')
        self.root = Path(self.temporary.name).resolve()
        self.assertEqual(self.root.parent, Path(tempfile.gettempdir()).resolve())
        self.assertTrue(self.root.name.startswith('campus-runtime-bundle-'))
        self.addCleanup(self.safe_cleanup)
        self.archive = self.root / 'bundle.zip'
        self.destination = self.root / 'output' / 'fresh'
        self.entries = [('code/main.py', b'print(1)\n'), ('profile.json', b'{}')]
        self.data = package(self.entries)
        self.expected = contract(self.data, self.entries)

    def safe_cleanup(self):
        self.assertEqual(self.root.resolve().parent, Path(tempfile.gettempdir()).resolve())
        self.assertTrue(self.root.name.startswith('campus-runtime-bundle-'))
        self.temporary.cleanup()

    def attempt(self, data=None, expected=None, destination=None):
        self.archive.write_bytes(self.data if data is None else data)
        return restore(self.archive, destination or self.destination,
                       self.root, expected or self.expected)

    def reject(self, data, expected=None, destination=None):
        with self.assertRaises(BundleRejected):
            self.attempt(data, expected, destination)
        self.assertFalse(self.destination.exists())

    def test_exact_package_creates_fresh_complete_context(self):
        result = self.attempt()
        self.assertEqual(result['member_count'], 2)
        self.assertEqual((self.destination / 'code/main.py').read_bytes(), b'print(1)\n')
        self.assertEqual((self.destination / 'profile.json').read_bytes(), b'{}')

    def test_archive_comment_cannot_change_frozen_identity(self):
        changed = package(self.entries, comment=b'changed-envelope')
        expected = dict(self.expected, archive_bytes=len(changed))
        self.reject(changed, expected)

    def test_modified_member_even_with_matching_envelope_is_rejected(self):
        changed = package([('code/main.py', b'print(2)\n'), self.entries[1]])
        expected = dict(self.expected, archive_sha256=hashlib.sha256(changed).hexdigest())
        self.reject(changed, expected)

    def test_extra_and_duplicate_members_are_rejected(self):
        for entries in [self.entries + [('extra.env', b'unusable')], self.entries + [self.entries[0]]]:
            changed = package(entries)
            expected = dict(self.expected, archive_bytes=len(changed),
                            archive_sha256=hashlib.sha256(changed).hexdigest())
            self.reject(changed, expected)

    def test_traversal_and_windows_paths_are_rejected(self):
        for name in ['../escape', '/absolute', 'C:/outside', 'code\\outside']:
            entries = [(name, b'x')]
            changed = package(entries)
            self.reject(changed, contract(changed, entries))

    def test_case_collisions_are_rejected(self):
        entries = [('code/A.py', b'a'), ('code/a.py', b'b')]
        data = package(entries)
        self.reject(data, contract(data, entries))

    def test_link_member_is_rejected(self):
        changed = package(self.entries, lambda info: setattr(info, 'external_attr',
                                                             (stat.S_IFLNK | 0o777) << 16))
        expected = dict(self.expected, archive_sha256=hashlib.sha256(changed).hexdigest())
        self.reject(changed, expected)

    def test_declared_sizes_and_archive_bound_are_enforced(self):
        self.reject(self.data, dict(self.expected, total_expanded_bytes=1))
        self.reject(self.data, dict(self.expected, max_file_bytes=1))
        self.reject(self.data, dict(self.expected, max_archive_bytes=1))

    def test_existing_output_and_outside_paths_are_preserved(self):
        self.destination.mkdir(parents=True)
        sentinel = self.destination / 'sentinel'
        sentinel.write_bytes(b'keep')
        with self.assertRaises(BundleRejected):
            self.attempt()
        self.assertEqual(sentinel.read_bytes(), b'keep')
        with self.assertRaises(BundleRejected):
            self.attempt(destination=self.root / 'outside')
        self.assertFalse((self.root / 'outside').exists())

    def test_invalid_zip_is_rejected_before_output(self):
        data = b'not-a-zip'
        self.reject(data, contract(data, self.entries))


if __name__ == '__main__':
    result = unittest.TextTestRunner(verbosity=2).run(
        unittest.defaultTestLoader.loadTestsFromTestCase(BundleTests))
    print(json.dumps({'exit_code': 0 if result.wasSuccessful() else 1,
                      'tests': result.testsRun, 'scope': 'synthetic archive restore guards only'}))
    raise SystemExit(0 if result.wasSuccessful() else 1)
