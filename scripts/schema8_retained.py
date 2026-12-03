"""Read exact accepted8 artifacts/source; never rebuild or edit Target/SQL."""
import hashlib
import io
import json
import re
import sys
import tarfile
import zipfile
from pathlib import Path

ROOT = Path.cwd().resolve()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def file_sha(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def owned(path):
    path = Path(path).resolve()
    assert path.parent == ROOT / 'output/schema8-image-verify'
    assert re.fullmatch(r'campus-schema8-audit-[0-9a-f]{12}', path.name)
    assert path.is_dir()
    return path


def read_image(image, directory, expected_binary=None):
    path = (ROOT / directory / image['archive']).resolve()
    assert path.parent == (ROOT / directory).resolve()
    assert path.stat().st_size == image['bytes'] and file_sha(path) == image['sha256']
    inspect = ROOT / directory / image['inspect']
    assert file_sha(inspect) == image['inspect_sha256']
    info = json.loads(inspect.read_text(encoding='utf-8'))
    if isinstance(info, list):
        assert len(info) == 1
        info = info[0]
    assert info['Id'] == image['image_id']
    with tarfile.open(path) as outer:
        def blob(digest):
            assert re.fullmatch(r'sha256:[0-9a-f]{64}', digest)
            member = outer.getmember('blobs/sha256/' + digest[7:])
            assert member.isfile() and member.size <= 32 * 1024 * 1024
            data = outer.extractfile(member).read()
            assert sha(data) == digest[7:]
            return data
        index = json.loads(blob(image['image_id']))
        manifests = [json.loads(blob(item['digest'])) for item in index['manifests']]
        docker = json.load(outer.extractfile('manifest.json'))
        assert len(docker) == 1
        config = 'sha256:' + docker[0]['Config'].split('/')[-1]
        selected = [m for m in manifests if m.get('config', {}).get('digest') == config]
        assert len(selected) == 1
        json.loads(blob(config))
        layers = selected[0]['layers']
        assert [i['digest'][7:] for i in layers] == [i.split('/')[-1] for i in docker[0]['Layers']]
        tags = docker[0].get('RepoTags') or []
        assert len(tags) <= 1
        if tags:
            assert re.fullmatch(r'campus-app-audit-[0-9a-f]{12}-' + image['service'] + r':verification', tags[0])
        binaries = []
        for layer in layers:
            raw = blob(layer['digest'])
            if expected_binary:
                with tarfile.open(fileobj=io.BytesIO(raw), mode='r:*') as fs:
                    name = 'server' if image['service'] == 'backend' else 'identity-admin'
                    for member in fs.getmembers():
                        if member.name.lstrip('./') == name:
                            assert member.isfile() and member.size <= 20 * 1024 * 1024
                            binaries.append(fs.extractfile(member).read())
        if expected_binary:
            assert len(binaries) == 1
            assert len(binaries[0]) == expected_binary['bytes']
            assert sha(binaries[0]) == expected_binary['binary_sha256']
    return {'service': image['service'], 'image_id': image['image_id'], 'archive': str(path),
            'archive_sha256': image['sha256'], 'repo_tags': tags,
            **({'binary_sha256': expected_binary['binary_sha256'], 'binary_bytes': expected_binary['bytes']} if expected_binary else {})}


def prepare(directory):
    c = json.loads((ROOT / 'docs/contracts/semantic-https-rollback8-v1.json').read_text(encoding='utf-8'))
    p = ROOT / c['retained8']['path']
    assert file_sha(p) == c['retained8']['sha256']
    r = json.loads(p.read_text(encoding='utf-8'))
    assert r['schema_target'] == 8 and r['go_version'] == '1.27.4'
    assert r['status'] == 'accepted-local-schema8-original-full-gate'
    assert r['source'] == c['retained8']['source'] and r['directory'] == c['retained8']['directory']
    prior = json.loads((ROOT / 'docs/contracts/semantic-runtime-verification-v1.json').read_text(encoding='utf-8'))['retained8']
    assert prior['path'] == c['retained8']['path'] and prior['sha256'] == c['retained8']['sha256']
    binaries = {v['service']: v for v in prior['extracted_artifacts']}
    images = []
    for service in ['backend', 'admin', 'frontend']:
        image = next(v for v in r['images'] if v['service'] == service)
        assert image == next(v for v in c['retained8']['images'] if v['service'] == service)
        images.append(read_image(image, r['directory'], binaries.get(service)))
    archive = ROOT / r['directory'] / r['source']['archive']
    assert archive.stat().st_size == r['source']['bytes'] and file_sha(archive) == r['source']['sha256']
    manifest_contract = c['retained8']['source_manifest']
    manifest_path = ROOT / r['directory'] / manifest_contract['file']
    assert file_sha(manifest_path) == manifest_contract['sha256']
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    entries = manifest['entries']
    assert len(entries) == manifest_contract['logical_entries'] == r['source']['public_inputs'] == 4040
    missing = [e for e in entries if e['sha256'] == 'missing']
    assert missing == manifest_contract['missing'] == [{'path': 'frontend/vite.config.ts', 'bytes': None, 'sha256': 'missing'}]
    assert manifest['fingerprint'] == manifest_contract['recorded_gate_fingerprint'] == r['source_fingerprint']
    payload = [[e['path'], 'deleted'] if e['sha256'] == 'missing' else [e['path'], 'file', e['sha256']] for e in entries]
    payload.sort(key=lambda e: e[0].encode('utf-16-be'))
    actual_payload = sha(json.dumps(payload, separators=(',', ':'), ensure_ascii=False).encode())
    assert actual_payload == manifest_contract['archive_payload_fingerprint']
    files = []
    source_target = []
    with zipfile.ZipFile(archive) as z:
        names = z.namelist()
        assert len(names) == manifest_contract['archive_files'] == 4039 and len(set(names)) == len(names)
        assert set(names) == {e['path'] for e in entries if e['sha256'] != 'missing'}
        for e in entries:
            if e['sha256'] == 'missing':
                assert e['path'] not in names
                continue
            data = z.read(e['path'])
            assert len(data) == e['bytes'] and sha(data) == e['sha256']
            if e['path'].startswith('backend/internal/migrations/') and e['path'].endswith('.go') and re.search(rb'\bconst Target = 8\b', data):
                source_target.append({'path': e['path'], 'sha256': e['sha256']})
        assert len(source_target) == 1, 'Archived runtime itself must be exact8, never HEAD6 or current9'
        for name in ['compose.yaml', 'deploy/identity/nginx.conf.template', 'deploy/identity/production-proxy.conf.template']:
            assert names.count(name) == 1
            raw = z.read(name)
            if name in c['source8_files']:
                assert len(raw) == c['source8_files'][name]['bytes']
                assert sha(raw) == c['source8_files'][name]['sha256']
            target = directory / 'source8' / name
            target.parent.mkdir(parents=True, exist_ok=True)
            assert target.resolve().is_relative_to(directory)
            with target.open('xb') as f:
                f.write(raw)
            files.append({'path': name, 'sha256': sha(raw), 'bytes': len(raw)})
    result = {'schema_target': 8, 'go_version': '1.27.4', 'retention_sha256': c['retained8']['sha256'],
              'source_archive_sha256': r['source']['sha256'], 'source_files': files, 'images': images,
              'logical_inputs': 4040, 'archive_files': 4039, 'missing': missing,
              'archive_payload_fingerprint': actual_payload, 'recorded_gate_fingerprint': r['source_fingerprint'],
              'source8_runtime_target': 8, 'source8_runtime_definition': source_target[0]}
    (directory / 'prepared.json').write_bytes((json.dumps(result, indent=2) + '\n').encode())
    return result


def assets(path):
    assert path.parent == owned(path.parent)
    assert path.name in ['frontend-before.tar', 'frontend-after.tar']
    rows = []
    total = 0
    with tarfile.open(path) as fs:
        for member in fs:
            name = member.name.removeprefix('./')
            if not (name == 'etc/nginx/nginx.conf' or name == 'usr/share/nginx/html' or name.startswith('usr/share/nginx/html/')):
                continue
            assert not member.issym() and not member.islnk()
            assert member.isfile() or member.isdir()
            assert member.size <= 5 * 1024 * 1024
            row = {'path': name, 'mode': member.mode, 'uid': member.uid, 'gid': member.gid,
                   'type': 'file' if member.isfile() else 'directory'}
            if member.isfile():
                raw = fs.extractfile(member).read()
                total += len(raw)
                row.update(bytes=len(raw), sha256=sha(raw))
            rows.append(row)
    assert 3 <= len(rows) <= 1000 and total <= 32 * 1024 * 1024
    assert any(r['path'].endswith('/index.html') for r in rows)
    assert any(r['path'].endswith('.js') for r in rows)
    assert any(r['path'].endswith('.css') for r in rows)
    assert any(r['path'] == 'etc/nginx/nginx.conf' for r in rows)
    rows.sort(key=lambda r: r['path'])
    result = {'files': rows, 'bytes': total, 'sha256': sha(json.dumps(rows, separators=(',', ':'), ensure_ascii=False).encode())}
    target = path.with_suffix('.assets.json')
    target.write_bytes((json.dumps(result, indent=2) + '\n').encode())
    return result


if __name__ == '__main__':
    assert len(sys.argv) == 3
    if sys.argv[1] == 'prepare':
        print(json.dumps(prepare(owned(sys.argv[2]))))
    elif sys.argv[1] == 'assets':
        print(json.dumps(assets(Path(sys.argv[2]).resolve())))
    else:
        raise AssertionError('Explicit retained8 read operation required')
