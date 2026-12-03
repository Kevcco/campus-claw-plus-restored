"""Bind the scanner's config digest to the single Linux image actually selected by Docker."""
import hashlib
import json
import re
import sys
import tarfile


def check(path, image, config):
    with tarfile.open(path) as archive:
        def blob(sha):
            assert re.fullmatch(r'sha256:[0-9a-f]{64}', sha)
            data = archive.extractfile('blobs/sha256/'+sha[7:]).read()
            assert 'sha256:'+hashlib.sha256(data).hexdigest() == sha
            return data
        refs = json.load(archive.extractfile('index.json'))['manifests']
        assert len(refs) == 1 and refs[0]['digest'] == image
        manifest = json.loads(blob(image))
        if 'manifests' in manifest:
            actual = [v for v in manifest['manifests'] if v.get('platform',{}).get('os') == 'linux'
                      and v['platform'].get('architecture') == 'amd64']
            assert len(actual) == 1
            manifest = json.loads(blob(actual[0]['digest']))
        assert manifest['config']['digest'] == config
        assert json.loads(blob(config))['os'] == 'linux'
        for layer in manifest['layers']:
            blob(layer['digest'])


if __name__ == '__main__':
    check(*sys.argv[1:])
