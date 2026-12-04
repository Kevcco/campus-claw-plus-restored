"""Rehydrate hash-bound historical test inputs; never read classroom data."""
import base64
import gzip
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / 'reports/changes/github-delivery-20261203/rollback8-inputs'


def digest(path):
    result = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            result.update(block)
    return result.hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def safe_name(name):
    require(isinstance(name, str) and name and '\\' not in name and ':' not in name
            and not name.startswith('/') and '..' not in name.split('/'), 'Invalid fixture path')
    return name


def restore_source(target, fixtures=FIXTURES, repository=ROOT):
    inventory = json.loads((fixtures / 'inputs.json').read_text(encoding='utf-8'))
    recipe_path = fixtures / 'source-recipe.json'
    require(digest(recipe_path) == inventory['source_recipe_sha256'], 'Source recipe changed')
    recipe = json.loads(recipe_path.read_text(encoding='utf-8'))
    snapshots = fixtures / 'source-differences.zip'
    require(digest(snapshots) == recipe['snapshot_sha256'], 'Historical source snapshot changed')
    process = subprocess.Popen(['git', 'cat-file', '--batch'], cwd=repository,
                               stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    try:
        with zipfile.ZipFile(snapshots) as old, target.open('xb') as output:
            for entry in recipe['entries']:
                safe_name(entry['path'])
                if 'git_blob' in entry:
                    oid = entry['git_blob']
                    require(len(oid) == 40 and all(c in '0123456789abcdef' for c in oid), 'Invalid Git object')
                    process.stdin.write((oid + '\n').encode('ascii'))
                    process.stdin.flush()
                    header = process.stdout.readline().decode('ascii').strip().split()
                    require(header == [oid, 'blob', str(entry['bytes'])],
                            'Historical Git object unavailable; use a full clone (git fetch --unshallow for a shallow clone)')
                    data = process.stdout.read(entry['bytes'])
                    require(process.stdout.read(1) == b'\n', 'Invalid Git object response')
                else:
                    require(entry['snapshot'] == entry['path'], 'Invalid snapshot member')
                    data = old.read(entry['snapshot'])
                require(len(data) == entry['bytes'] and hashlib.sha256(data).hexdigest() == entry['sha256'],
                        'Historical source content changed: ' + entry['path'])
                output.write(base64.b64decode(entry['header'], validate=True))
                output.write(data)
            output.write(base64.b64decode(recipe['tail'], validate=True))
        require(target.stat().st_size == recipe['archive_bytes'] and digest(target) == recipe['archive_sha256'],
                'Reconstructed source archive does not match the accepted original')
    finally:
        process.stdin.close()
        process.stdout.close()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def prepare(destination=None, fixtures=FIXTURES):
    contract = json.loads((ROOT / 'docs/contracts/semantic-https-rollback8-v1.json').read_text(encoding='utf-8'))
    retained = contract['retained8']
    record = ROOT / retained['path']
    require(digest(record) == retained['sha256'], 'Accepted retention record changed')
    record = json.loads(record.read_text(encoding='utf-8'))
    destination = Path(destination) if destination else ROOT / retained['directory']
    require(not destination.is_symlink(), 'Refuse a symlink destination')
    destination.mkdir(parents=True, exist_ok=True)
    inventory = json.loads((fixtures / 'inputs.json').read_text(encoding='utf-8'))
    compressed = {item['file']: item for item in inventory['images']}
    inputs = [(record['source']['archive'], record['source']['bytes'], record['source']['sha256'], 'source')]
    manifest = retained['source_manifest']
    inputs.append((manifest['file'], None, manifest['sha256'], 'copy'))
    for image in record['images']:
        if image['service'] not in ['backend', 'admin', 'frontend']:
            continue
        inputs.append((image['archive'], image['bytes'], image['sha256'], 'image'))
        inputs.append((image['inspect'], None, image['inspect_sha256'], 'copy'))
    # Check every preexisting file before creating anything. Never overwrite an
    # existing mismatch, even when a valid replacement could be reconstructed.
    missing = []
    for name, size, expected, kind in inputs:
        target = destination / safe_name(name)
        require(target.parent == destination, 'Only direct retained inputs are allowed')
        if target.exists() or target.is_symlink():
            require(target.is_file() and not target.is_symlink() and digest(target) == expected
                    and (size is None or target.stat().st_size == size), 'Existing retained input differs: ' + name)
        else:
            missing.append((name, size, expected, kind))
    with tempfile.TemporaryDirectory(prefix='.prepare-', dir=destination) as temporary:
        for name, size, expected, kind in missing:
            target = Path(temporary) / name
            if kind == 'source':
                restore_source(target, fixtures)
            elif kind == 'copy':
                shutil.copyfile(fixtures / name, target)
            else:
                entry = compressed[name + '.gz']
                packed = fixtures / entry['file']
                require(packed.stat().st_size == entry['bytes'] and digest(packed) == entry['sha256'], 'Image fixture changed')
                with gzip.open(packed, 'rb') as source, target.open('xb') as output:
                    shutil.copyfileobj(source, output, 1024 * 1024)
            require(digest(target) == expected and (size is None or target.stat().st_size == size), 'Retained input mismatch: ' + name)
        for name, _, _, _ in missing:
            # Hard-link is an atomic no-clobber publication on the same disk.
            os.link(Path(temporary) / name, destination / name)
    return {'verified': len(inputs), 'created': len(missing), 'database_access': False, 'docker_access': False}


def prepare_seed(destination=None, fixtures=FIXTURES):
    contract = json.loads((ROOT / 'docs/contracts/semantic-https-rollback8-v1.json').read_text(encoding='utf-8'))['prepared8_seed']
    target = Path(destination) if destination else ROOT / contract['path']
    if target.exists() or target.is_symlink():
        require(target.is_file() and not target.is_symlink() and target.stat().st_size == contract['bytes']
                and digest(target) == contract['sha256'], 'Existing synthetic seed differs')
        return {'verified': 1, 'created': 0}
    entry = json.loads((fixtures / 'inputs.json').read_text(encoding='utf-8'))['synthetic_seed']
    packed = fixtures / safe_name(entry['file'])
    require(packed.stat().st_size == entry['bytes'] and digest(packed) == entry['sha256'], 'Synthetic seed fixture changed')
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.seed-', dir=target.parent) as temporary:
        staged = Path(temporary) / 'backup8.sql'
        with gzip.open(packed, 'rb') as source, staged.open('xb') as output:
            shutil.copyfileobj(source, output, 1024 * 1024)
        require(staged.stat().st_size == contract['bytes'] and digest(staged) == contract['sha256'], 'Synthetic seed differs from the frozen contract')
        os.link(staged, target)
    return {'verified': 1, 'created': 1}


if __name__ == '__main__':
    result = prepare()
    result['synthetic_seed'] = prepare_seed()
    print(json.dumps(result))
