import importlib.util
import json
import tempfile
import unittest
import zipfile
import hashlib
import gzip
import re
from pathlib import Path

spec = importlib.util.spec_from_file_location('retained_inputs', Path(__file__).with_name('prepare-rollback8-inputs.py'))
inputs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(inputs)


class RetainedInputsTest(unittest.TestCase):
    def test_seed_has_only_unusable_test_user_and_no_sessions(self):
        raw = gzip.decompress((inputs.FIXTURES / 'synthetic-seed8.sql.gz').read_bytes())
        self.assertEqual(hashlib.sha256(raw).hexdigest(), '444c6c9e3a89a0be0c8d927a819dd5329d907d633f07c1fcef11025dd378f082')
        sql = raw.decode('utf-8')
        rows = re.findall(r'^INSERT INTO `users` VALUES (.*);$', sql, re.M)
        self.assertEqual(rows, ["(1,'ocr_migration_teacher','unusable','teacher',1,1)"])
        tables = set(re.findall(r'^INSERT INTO `([^`]+)`', sql, re.M))
        self.assertEqual(tables, {'classes', 'document_idempotency', 'document_ocr_chunks', 'document_ocr_heads',
            'document_ocr_jobs', 'document_ocr_review_keys', 'document_ocr_revisions', 'document_ocr_sources',
            'document_parse_jobs', 'documents', 'identity_migration_checksums', 'material_idempotency',
            'materials', 'schema_migrations', 'users'})
        with tempfile.TemporaryDirectory(prefix='campus-seed8-') as name:
            target = Path(name) / 'backup8.sql'
            self.assertEqual(inputs.prepare_seed(target), {'verified': 1, 'created': 1})
            self.assertEqual(inputs.prepare_seed(target), {'verified': 1, 'created': 0})
            target.write_bytes(b'foreign contents')
            with self.assertRaisesRegex(ValueError, 'Existing synthetic seed differs'):
                inputs.prepare_seed(target)
            self.assertEqual(target.read_bytes(), b'foreign contents')

    def test_relocated_findings_are_exact_previously_reviewed_public_hashes(self):
        review = json.loads((inputs.FIXTURES / 'relocated-secret-review.json').read_text(encoding='utf-8'))
        archive = inputs.FIXTURES / 'source-differences.zip'
        with zipfile.ZipFile(archive) as source:
            original = json.loads(source.read('docs/contracts/public-source-secret-review.json'))
            self.assertEqual(len(review['entries']), 4)
            for entry in review['entries']:
                outer, member = entry['file'].split('!')
                self.assertEqual(inputs.ROOT / outer, archive)
                self.assertEqual(entry['outer_sha256'], inputs.digest(archive))
                data = source.read(member)
                self.assertEqual(entry['member_sha256'], hashlib.sha256(data).hexdigest())
                self.assertEqual(entry['line_sha256'], hashlib.sha256(data.splitlines()[entry['line']-1]).hexdigest())
                prior = [e for e in original['entries'] if e['file'] == member and e['line'] == entry['line']]
                self.assertEqual(len(prior), 1)
                for field in ['rule', 'member_sha256', 'line_sha256', 'classification', 'occurrences']:
                    self.assertEqual(entry[field], prior[0][field])
                self.assertEqual(entry['classification'], 'verified-public-file-sha256')

    def test_exact_reconstruction_and_idempotence(self):
        with tempfile.TemporaryDirectory(prefix='campus-retained8-') as name:
            destination = Path(name)
            self.assertEqual(inputs.prepare(destination), {
                'verified': 8, 'created': 8, 'database_access': False, 'docker_access': False})
            before = {p.name: inputs.digest(p) for p in destination.iterdir()}
            self.assertEqual(inputs.prepare(destination)['created'], 0)
            self.assertEqual(before, {p.name: inputs.digest(p) for p in destination.iterdir()})
            # The original strict verifier must accept the rehydrated bytes.
            expected = json.loads((inputs.ROOT / 'docs/contracts/semantic-https-rollback8-v1.json').read_text(encoding='utf-8'))['retained8']
            self.assertEqual(before['public-source.zip'], expected['source']['sha256'])

    def test_existing_mismatch_is_never_overwritten(self):
        with tempfile.TemporaryDirectory(prefix='campus-retained8-') as name:
            destination = Path(name)
            target = destination / 'backend-image.tar'
            target.write_bytes(b'preexisting unrelated data')
            with self.assertRaisesRegex(ValueError, 'Existing retained input differs'):
                inputs.prepare(destination)
            self.assertEqual(target.read_bytes(), b'preexisting unrelated data')
            self.assertEqual(list(destination.iterdir()), [target])

    def test_changed_recipe_is_rejected_before_git_or_output(self):
        with tempfile.TemporaryDirectory(prefix='campus-retained8-') as name:
            directory = Path(name)
            (directory / 'inputs.json').write_bytes((inputs.FIXTURES / 'inputs.json').read_bytes())
            (directory / 'source-recipe.json').write_bytes(b'changed')
            with self.assertRaisesRegex(ValueError, 'Source recipe changed'):
                inputs.restore_source(directory / 'result.zip', directory)
            self.assertFalse((directory / 'result.zip').exists())


if __name__ == '__main__':
    unittest.main()
