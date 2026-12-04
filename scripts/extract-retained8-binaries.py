"""Read exact accepted8 executables from retained OCI archives; never rebuild."""
import hashlib
import io
import json
import os
import re
import sys
import tarfile
from pathlib import Path

root = Path.cwd().resolve()
assert len(sys.argv) == 2
output = Path(sys.argv[1]).resolve()
assert output.parent == root / 'output/identity' and re.fullmatch(r'campus-idf-[0-9a-f]{12}', output.name)
contract = json.loads((root / 'docs/contracts/semantic-runtime-verification-v1.json').read_text(encoding='utf-8'))
assert contract['retained8']['path'] == 'reports/changes/10/security-maintenance-20261120/schema8-retention.json'
assert contract['retained8']['roles'] == {'pre09-server': 'backend', 'pre09-admin': 'admin'}
path = root / contract['retained8']['path']
sha = lambda b: hashlib.sha256(b).hexdigest()
assert sha(path.read_bytes()) == contract['retained8']['sha256']
retention = json.loads(path.read_text(encoding='utf-8'))
assert retention['schema_target'] == 8 and retention['go_version'] == '1.27.4'
assert retention['status'] == 'accepted-local-schema8-original-full-gate' and retention['confirming_gate']['exit_code'] == 0
result = {'retention': contract['retained8'], 'schema_target': 8, 'go_version': retention['go_version'], 'artifacts': []}

for role, service in contract['retained8']['roles'].items():
    image = next(v for v in retention['images'] if v['service'] == service)
    archive = (root / retention['directory'] / image['archive']).resolve()
    assert archive.parent.is_relative_to(root / 'output/semantic-runtime-baseline')
    content = archive.read_bytes()
    assert len(content) == image['bytes'] and sha(content) == image['sha256']
    with tarfile.open(fileobj=io.BytesIO(content)) as outer:
        def blob(digest):
            assert re.fullmatch(r'sha256:[0-9a-f]{64}', digest)
            member = outer.getmember('blobs/sha256/' + digest[7:])
            assert member.isfile() and member.size <= 20 * 1024 * 1024
            data = outer.extractfile(member).read()
            assert sha(data) == digest[7:]
            return data

        index = json.loads(blob(image['image_id']))
        manifests = [json.loads(blob(v['digest'])) for v in index['manifests']]
        docker = json.load(outer.extractfile('manifest.json'))
        assert len(docker) == 1
        config_digest = 'sha256:' + docker[0]['Config'].split('/')[-1]
        selected = [v for v in manifests if v.get('config', {}).get('digest') == config_digest]
        assert len(selected) == 1
        manifest = selected[0]
        json.loads(blob(config_digest))
        assert [v['digest'][7:] for v in manifest['layers']] == [v.split('/')[-1] for v in docker[0]['Layers']]
        matches = []
        name = 'server' if service == 'backend' else 'identity-admin'
        for layer in manifest['layers']:
            with tarfile.open(fileobj=io.BytesIO(blob(layer['digest'])), mode='r:*') as filesystem:
                for member in filesystem.getmembers():
                    if member.name.lstrip('./') == name:
                        assert member.isfile() and member.size <= 20 * 1024 * 1024
                        matches.append(filesystem.extractfile(member).read())
        assert len(matches) == 1
        binary = matches[0]
        target = output / role
        assert target.parent == output and not target.exists()
        with target.open('xb') as file:
            file.write(binary)
        os.chmod(target, 0o755)
        result['artifacts'].append({'role': role, 'service': service, 'image_id': image['image_id'],
            'archive_sha256': image['sha256'], 'binary_sha256': sha(binary), 'bytes': len(binary)})

(output / 'retained8-artifacts.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(result, ensure_ascii=False))
