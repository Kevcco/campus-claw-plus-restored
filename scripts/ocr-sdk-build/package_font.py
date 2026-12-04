"""Package the fixed FreeType artifact. Never read or print key bytes."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def main():
    profile = json.loads(Path('/profile.json').read_text(encoding='utf-8'))
    assert profile['status'] == 'frozen-isolated-font-package'
    assert profile['runtime_activation'] is False
    source = Path('/input')
    meta = json.loads((source/'font-result.json').read_text(encoding='utf-8'))
    library, license_file = source/'libfreetype.so.6', source/'font-LICENSE.txt'
    assert meta['exit_code'] == 0 and meta['version'] == '2.15.0'
    assert meta['source_sha256'] == profile['source_sha256']
    assert meta['library_sha256'] == profile['library_sha256'] == digest(library)
    assert meta['library_bytes'] == profile['library_bytes'] == library.stat().st_size
    assert digest(license_file) == profile['license_sha256']
    root = Path('/tmp/package-root')
    assert not root.exists()
    for name, original in zip(profile['payload'], [library, license_file], strict=True):
        destination = root/name
        assert destination.resolve().is_relative_to(root)
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(original, destination)
        destination.chmod(0o644)
    assert sorted(p.relative_to(root).as_posix() for p in root.rglob('*') if p.is_file()) == sorted(profile['payload'])
    output = Path('/output/freetype-2.15.0-r0.apk')
    args = ['apk','mkpkg','--sign-key','/signing/private.pem','--files',str(root),'--output',str(output)]
    for key, value in profile['package'].items():
        args += ['--info',key+':'+value]
    subprocess.run(args,check=True)
    signature = subprocess.run(['apk','--keys-dir','/public','verify',str(output)],capture_output=True,text=True)
    assert signature.returncode == 0, 'Package signature/integrity check failed'
    untrusted = Path('/tmp/untrusted')
    untrusted.mkdir()
    rejection = subprocess.run(['apk','--keys-dir',str(untrusted),'verify',str(output)],capture_output=True,text=True)
    assert rejection.returncode != 0, 'Untrusted package must be refused'
    damaged = Path('/tmp/tampered.apk')
    data = bytearray(output.read_bytes())
    data[-32] ^= 1
    damaged.write_bytes(data)
    tampered = subprocess.run(['apk','--keys-dir','/public','verify',str(damaged)],capture_output=True,text=True)
    assert tampered.returncode != 0, 'Damaged package must be refused'
    report = dict(scope='本地签名字体包；未安装/组装SDK运行镜像',exit_code=0,
        profile_sha256=digest('/profile.json'),source_sha256=profile['source_sha256'],
        library_sha256=digest(library),package=profile['package'],
        artifact_sha256=digest(output),artifact_bytes=output.stat().st_size,
        signature_exit_code=signature.returncode,untrusted_exit_code=rejection.returncode,
        tampered_exit_code=tampered.returncode,root_owned=all(p.stat().st_uid == 0 for p in root.rglob('*')))
    assert report['root_owned']
    Path('/output/package-result.json').write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
    print('Exact FreeType package: signature accepted; untrusted and tampered packages rejected')


if __name__ == '__main__':
    main()
