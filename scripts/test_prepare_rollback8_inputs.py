import importlib.util
import json
import tempfile
import unittest
import zipfile
import hashlib
from pathlib import Path

spec = importlib.util.spec_from_file_location('retained_inputs', Path(__file__).with_name('prepare-rollback8-inputs.py'))
inputs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(inputs)


class RetainedInputsTest(unittest.TestCase):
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
