"""DI-SC-19: bounded, hash-bound inputs for the isolated SDK builder."""
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import tarfile


def digest(path):
    value = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1 << 20), b''):
            value.update(block)
    return value.hexdigest()


def verify(path, item):
    path = Path(path)
    if path.is_symlink() or not path.is_file() or path.stat().st_size != item['bytes'] or digest(path) != item['sha256']:
        raise ValueError('Pinned build input mismatch: ' + item['file'])


def validate_profile(profile):
    assert profile['status'] == 'frozen-isolated-sdk-builder'
    assert profile['runtime_activation'] is False
    assert profile['pdfium_version'] == '159.0.8149.0'
    assert re.fullmatch(r'[0-9a-f]{40}', profile['pdfium_commit'])
    assert re.fullmatch(r'[0-9a-f]{40}', profile['chromium_commit'])
    assert profile['resources'] == dict(network='none', cpus=1, memory_bytes=1073741824,
        pids=64, jobs=1, deadline_ms=1800000, read_only_inputs=True, host_credentials=False)
    assert profile['features'] and all(value is False for value in profile['features'].values())
    assert len(profile['inputs']) == 169
    assert profile['freetype_override']['version'] == '2.15.0'
    assert profile['bundled_libraries'] == ['openjpeg']
    assert 'openjpeg' not in profile['system_libraries']
    assert sum(item['group'] == 'apks' for item in profile['inputs']) == 158
    seen = set()
    for item in profile['inputs']:
        assert item['group'] in ('apks', 'sources')
        assert re.fullmatch(r'[A-Za-z0-9+_.-]+', item['file']) and item['file'] not in ('.', '..')
        key = (item['group'], item['file'])
        assert key not in seen
        seen.add(key)
        assert type(item['bytes']) is int and 0 < item['bytes'] <= 100000000
        assert re.fullmatch(r'[0-9a-f]{64}', item['sha256'])


def extract(archive, destination, limits, usage):
    """Validate the entire member list before extracting; data_filter checks links."""
    destination = Path(destination)
    destination.mkdir(parents=True, exist_ok=True)
    with tarfile.open(archive, 'r:gz') as source:
        members = source.getmembers()
        total = sum(member.size for member in members)
        if usage['members'] + len(members) > limits['members'] or usage['bytes'] + total > limits['total_expanded_bytes']:
            raise ValueError('Source archive expansion bound')
        for member in members:
            path = PurePosixPath(member.name)
            if path.is_absolute() or '..' in path.parts or '\\' in member.name or member.size > limits['file_bytes']:
                raise ValueError('Unsafe source archive member')
            tarfile.data_filter(member, str(destination))
        source.extractall(destination, filter='data')
        usage['members'] += len(members)
        usage['bytes'] += total


def offline_checkout(name, target, revision, expected):
    if name not in expected:
        raise ValueError('Undeclared source checkout')
    path, pinned = expected[name]
    if Path(target).resolve() != Path(path).resolve() or revision != pinned or not Path(path).is_dir():
        raise ValueError('Source checkout does not match frozen input')


def source_patch(root, patch):
    root = Path(root).resolve()
    path = root / patch['file']
    if not path.resolve().is_relative_to(root) or path.is_symlink() or digest(path) != patch['before_sha256']:
        raise ValueError('Source patch preimage mismatch')
    original = path.read_text(encoding='utf-8')
    if original.count(patch['replace_from']) != 1:
        raise ValueError('Source patch context mismatch')
    updated = original.replace(patch['replace_from'], patch['replace_to']).encode()
    if hashlib.sha256(updated).hexdigest() != patch['after_sha256']:
        raise ValueError('Source patch postimage mismatch')
    path.write_bytes(updated)


def check_system_config(config, features):
    required = dict(use_system_freetype=True, pdf_bundle_freetype=False, use_system_libjpeg=True,
        use_system_libpng=True, use_system_zlib=True, use_system_harfbuzz=True, use_system_lcms2=True,
        use_system_libopenjpeg2=False, use_system_libtiff=True, use_custom_libcxx=False, **features)
    if any(config.get(key) is not value for key, value in required.items()):
        raise ValueError('SDK build must use the frozen system libraries and features')


def check_dynamic(text, required=('libz.so.1',), forbidden=()):
    needed = re.findall(r'\(NEEDED\).*?\[([^\]]+)\]', text)
    if not set(required).issubset(needed):
        raise ValueError('SDK is missing a required audited dynamic library')
    if set(forbidden).intersection(needed):
        raise ValueError('SDK uses an excluded native dependency')
    if any('/' in name or re.match(r'lib(?:stdc\+\+|gcc_s)-', name) for name in needed):
        raise ValueError('Bundled or absolute native dependency')
    return needed


def check_dependency_graph(text):
    targets = {line.strip().split('(', 1)[0] for line in text.splitlines() if line.strip()}
    forbidden = {'//third_party:fx_lcms2', '//third_party:fx_tiff',
        '//third_party/libjpeg_turbo:libjpeg', '//third_party/libpng:libpng', '//third_party/zlib:zlib'}
    if not targets or targets.intersection(forbidden) or any(t.startswith('//third_party/freetype:') for t in targets):
        raise ValueError('GN graph contains an undeclared bundled native implementation')
    if '//third_party:fx_libopenjpeg' not in targets:
        raise ValueError('GN graph must use the hash-bound patched OpenJPEG fork')
    return sorted(targets)


def write_json(path, value):
    Path(path).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode())
