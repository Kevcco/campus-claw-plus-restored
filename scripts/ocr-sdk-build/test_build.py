import contextlib
import hashlib
import io
import json
from pathlib import Path
import shutil
import tarfile
import tempfile
import unittest
from common import check_dynamic, check_dependency_graph, check_system_config, digest, extract, offline_checkout, source_patch, validate_profile, verify
from prepare import copy_inputs, validate_context


@contextlib.contextmanager
def fixture():
    root = Path(tempfile.mkdtemp(prefix='campus-sdk-')).resolve()
    try:
        yield root
    finally:
        assert root.parent == Path(tempfile.gettempdir()).resolve()
        assert root.name.startswith('campus-sdk-')
        shutil.rmtree(root)


def archive(path, entries):
    with tarfile.open(path, 'w:gz') as target:
        for name, body, link in entries:
            item = tarfile.TarInfo(name)
            if link:
                item.type = tarfile.SYMTYPE
                item.linkname = link
                target.addfile(item)
            else:
                item.size = len(body)
                target.addfile(item, io.BytesIO(body))


class BuildTests(unittest.TestCase):
    limits = dict(members=10, total_expanded_bytes=20, file_bytes=10)

    def test_hash_and_length_reject_same_size_corruption(self):
        with fixture() as root:
            path = root / 'source'
            path.write_bytes(b'abc')
            item = dict(file='source', bytes=3, sha256=hashlib.sha256(b'abc').hexdigest())
            verify(path, item)
            path.write_bytes(b'abd')
            with self.assertRaises(ValueError): verify(path, item)
            path.write_bytes(b'ab')
            with self.assertRaises(ValueError): verify(path, item)

    def test_exact_context_ignores_secrets_and_validates_before_copy(self):
        with fixture() as root:
            (root / '.env').write_text('private fixture never enters context')
            (root / 'public').write_bytes(b'abc')
            item = dict(file='source', legacy_cache='public', group='sources', bytes=3,
                sha256=hashlib.sha256(b'abc').hexdigest())
            output = root / 'context'
            copy_inputs([item], root, output)
            self.assertEqual(list(output.rglob('*')), [output / 'sources', output / 'sources/source'])
            bad = dict(item, sha256='0'*64)
            with self.assertRaises(ValueError): copy_inputs([bad], root, root / 'refused')
            self.assertFalse((root / 'refused').exists())
            with self.assertRaises(ValueError): copy_inputs([dict(item, group='../escape')], root, output)
            self.assertFalse((root / 'escape').exists())

    def test_archive_valid_source_and_cumulative_expansion_bound(self):
        with fixture() as root:
            path = root / 'source.tar.gz'
            archive(path, [('dir/file', b'abc', None)])
            usage = dict(members=0, bytes=0)
            extract(path, root / 'ok', self.limits, usage)
            self.assertEqual((root / 'ok/dir/file').read_bytes(), b'abc')
            self.assertEqual(usage, dict(members=1, bytes=3))
            with self.assertRaises(ValueError): extract(path, root / 'too-much', dict(self.limits, total_expanded_bytes=5), usage)
            self.assertFalse((root / 'too-much/dir/file').exists())

    def test_stale_context_cannot_smuggle_an_extra_package_or_key(self):
        with fixture() as root:
            (root / 'public').write_bytes(b'abc')
            validate_context(root, ['public'])
            (root / 'unexpected.apk').write_bytes(b'not part of frozen plan')
            with self.assertRaises(ValueError): validate_context(root, ['public'])
            with self.assertRaises(ValueError): validate_context(root, ['public','unexpected.apk','missing'])

    def test_archive_paths_and_link_escape_do_not_write_outside(self):
        with fixture() as root:
            outside = root / 'outside'
            outside.write_bytes(b'unchanged')
            for entries in [[('../outside', b'bad', None)], [('/outside', b'bad', None)],
                [('dir/link', b'', '../../outside'), ('dir/link/file', b'bad', None)]]:
                archive(root / 'bad.tar.gz', entries)
                with self.assertRaises((ValueError, tarfile.FilterError)):
                    extract(root / 'bad.tar.gz', root / 'destination', self.limits, dict(members=0, bytes=0))
                self.assertEqual(outside.read_bytes(), b'unchanged')

    def test_checkout_cannot_fetch_new_revision_or_different_path(self):
        with fixture() as root:
            expected = dict(pdfium=(root, 'a'*40))
            offline_checkout('pdfium', root, 'a'*40, expected)
            for name, path, revision in [('new',root,'a'*40),('pdfium',root,'b'*40),('pdfium',root/'other','a'*40)]:
                with self.assertRaises(ValueError): offline_checkout(name,path,revision,expected)

    def test_frozen_profile_cannot_enable_runtime_or_widen_limits(self):
        profile = json.loads(Path(__file__).with_name('profile.json').read_text(encoding='utf-8'))
        validate_profile(profile)
        for change in ['runtime', 'network', 'v8', 'duplicate', 'path']:
            altered = json.loads(json.dumps(profile))
            if change == 'runtime': altered['runtime_activation'] = True
            if change == 'network': altered['resources']['network'] = 'bridge'
            if change == 'v8': altered['features']['pdf_enable_v8'] = True
            if change == 'duplicate': altered['inputs'][-1] = altered['inputs'][0]
            if change == 'path': altered['inputs'][0]['file'] = '../source'
            with self.assertRaises(AssertionError): validate_profile(altered)

    def test_actual_dynamic_evidence_requires_system_zlib(self):
        valid = '(NEEDED) Shared library: [libz.so.1]\n(NEEDED) Shared library: [libstdc++.so.6]'
        self.assertEqual(check_dynamic(valid), ['libz.so.1','libstdc++.so.6'])
        for text in ['', valid+'\n(NEEDED) Shared library: [libstdc++-old.so.6]', valid+'\n(NEEDED) Shared library: [/tmp/lib.so]']:
            with self.assertRaises(ValueError): check_dynamic(text)

    def test_portability_patch_checks_exact_preimage_and_postimage(self):
        with fixture() as root:
            path = root / 'BUILD.gn'
            path.write_bytes(b'old target\n')
            patch = dict(file='BUILD.gn', before_sha256=digest(path), after_sha256=hashlib.sha256(b'new target\n').hexdigest(),
                replace_from='old target', replace_to='new target')
            with self.assertRaises(ValueError): source_patch(root,dict(patch,after_sha256='0'*64))
            self.assertEqual(path.read_bytes(),b'old target\n')
            source_patch(root,patch)
            self.assertEqual(path.read_bytes(),b'new target\n')
            with self.assertRaises(ValueError): source_patch(root,patch)

    def test_gn_patch_cannot_be_used_to_build_vendored_jpeg_or_zlib(self):
        config = dict(use_system_freetype=True,pdf_bundle_freetype=False,use_system_libjpeg=True,
            use_system_libpng=True,use_system_zlib=True,use_system_harfbuzz=True,use_system_lcms2=True,
            use_system_libopenjpeg2=False,use_system_libtiff=True,use_custom_libcxx=False,pdf_enable_v8=False)
        check_system_config(config,dict(pdf_enable_v8=False))
        for key in config:
            wrong=dict(config);wrong[key]=not wrong[key]
            with self.assertRaises(ValueError): check_system_config(wrong,dict(pdf_enable_v8=False))

    def test_prior_real_compiled_graph_with_direct_lcms_dependency_is_rejected(self):
        graph=Path(__file__).with_name('prior-compiled-deps.txt').read_text(encoding='utf-8')
        with self.assertRaises(ValueError): check_dependency_graph(graph)
        updated=graph.replace('//third_party:fx_lcms2\n','')+'\n//third_party:fx_libopenjpeg\n'
        self.assertIn('//third_party:lcms2',check_dependency_graph(updated))

    def test_actual_system_openjpeg_graph_is_not_accepted_as_patched_fork(self):
        graph=Path(__file__).with_name('prior-system-openjpeg-deps.txt').read_text(encoding='utf-8')
        with self.assertRaises(ValueError): check_dependency_graph(graph)
        fixed=graph+'\n//third_party:fx_libopenjpeg\n'
        self.assertIn('//third_party:fx_libopenjpeg',check_dependency_graph(fixed))

    def test_dynamic_link_cannot_fall_back_to_distro_openjpeg(self):
        dynamic='(NEEDED) Shared library: [libz.so.1]'
        self.assertEqual(check_dynamic(dynamic,forbidden=('libopenjp2.so.7',)),['libz.so.1'])
        with self.assertRaises(ValueError):
            check_dynamic(dynamic+'\n(NEEDED) Shared library: [libopenjp2.so.7]',forbidden=('libopenjp2.so.7',))


if __name__ == '__main__':
    unittest.main(verbosity=2)
