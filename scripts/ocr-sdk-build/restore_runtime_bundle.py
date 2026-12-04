"""Restore the frozen public OCR build inputs; never read runtime credentials."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import stat
import sys
import zipfile


class BundleRejected(ValueError):
    pass


def digest(data):
    return hashlib.sha256(data).hexdigest()


def verified_members(data, contract):
    if len(data) > contract['max_archive_bytes'] or len(data) != contract['archive_bytes']:
        raise BundleRejected('archive size mismatch')
    if digest(data) != contract['archive_sha256']:
        raise BundleRejected('archive identity mismatch')
    expected = contract['members']
    if len(expected) != contract['member_count']:
        raise BundleRejected('member count mismatch')
    total = sum(item['bytes'] for item in expected.values())
    if total != contract['total_expanded_bytes']:
        raise BundleRejected('expanded size mismatch')
    payload = {}
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            infos = archive.infolist()
            names = [item.filename for item in infos]
            if (len(names) != len(expected) or len(set(names)) != len(names)
                    or len({name.casefold() for name in names}) != len(names)
                    or set(names) != set(expected)):
                raise BundleRejected('unexpected or duplicate member')
            for item in infos:
                name = PurePosixPath(item.filename)
                if (name.is_absolute() or '..' in name.parts or '\\' in item.filename
                        or ':' in item.filename or name.as_posix() != item.filename
                        or item.is_dir() or item.flag_bits & 1
                        or stat.S_IFMT(item.external_attr >> 16) != stat.S_IFREG
                        or item.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)):
                    raise BundleRejected('unsafe member')
                spec = expected[item.filename]
                if item.file_size != spec['bytes'] or item.file_size > contract['max_file_bytes']:
                    raise BundleRejected('member size mismatch')
                body = archive.read(item)
                if len(body) != spec['bytes'] or digest(body) != spec['sha256']:
                    raise BundleRejected('member identity mismatch')
                payload[item.filename] = body
    except (zipfile.BadZipFile, RuntimeError, NotImplementedError) as error:
        raise BundleRejected('invalid archive') from error
    return payload


def restore(archive_path, destination, workspace, contract):
    workspace = Path(workspace).resolve(strict=True)
    output = workspace / 'output'
    if output.is_symlink() or not output.resolve().is_relative_to(workspace):
        raise BundleRejected('unsafe output root')
    destination = Path(destination).absolute()
    resolved = destination.resolve()
    if resolved == output.resolve() or not resolved.is_relative_to(output.resolve()):
        raise BundleRejected('destination outside workspace output')
    for parent in [destination, *destination.parents]:
        if parent == workspace:
            break
        if parent.is_symlink():
            raise BundleRejected('linked destination')
    if destination.exists():
        raise BundleRejected('destination already exists')
    archive_path = Path(archive_path)
    if archive_path.stat().st_size > contract['max_archive_bytes']:
        raise BundleRejected('archive exceeds bound')
    # An immutable in-memory snapshot prevents changes between validation and
    # extraction. Every member is verified before any output is created.
    payload = verified_members(archive_path.read_bytes(), contract)
    destination.mkdir(parents=True, exist_ok=False)
    for name, body in payload.items():
        target = destination / name
        if not target.resolve().is_relative_to(resolved):
            raise BundleRejected('unsafe output member')
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open('xb') as output_file:
            output_file.write(body)
        os.chmod(target, 0o644)
    return {'exit_code': 0, 'member_count': len(payload),
            'expanded_bytes': sum(map(len, payload.values())),
            'directory': str(destination), 'archive_sha256': contract['archive_sha256']}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive', required=True)
    parser.add_argument('--directory', required=True)
    args = parser.parse_args()
    workspace = Path(__file__).resolve().parents[2]
    contract = json.loads((workspace / 'docs/contracts/ocr-v2/runtime-bundle.json').read_bytes())
    if (contract['status'] != 'owner-frozen-preparation' or contract['runtime_activation']
            or contract['member_count'] != 109
            or digest((workspace / contract['runtime_profile']).read_bytes()) != contract['runtime_profile_sha256']):
        raise BundleRejected('frozen runtime contract mismatch')
    print(json.dumps(restore(args.archive, args.directory, workspace, contract), ensure_ascii=False))


if __name__ == '__main__':
    try:
        main()
    except (BundleRejected, OSError, ValueError, KeyError) as error:
        print(json.dumps({'exit_code': 1, 'error': type(error).__name__}))
        sys.exit(1)
