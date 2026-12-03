"""Prepare only declared public inputs. No credentials, network or implicit reset."""
import json
from pathlib import Path
import shutil
import sys
from common import digest, validate_profile, verify, write_json


def validate_context(context, expected):
    root = Path(context).resolve()
    actual = set()
    for path in root.rglob('*'):
        if path.is_symlink():
            raise ValueError('Symlink in build context')
        if path.is_file():
            actual.add(path.relative_to(root).as_posix())
    if actual != set(expected):
        raise ValueError('Undeclared or missing build context files')


def copy_inputs(items, root, context):
    root, context = Path(root).resolve(), Path(context).resolve()
    # Validate every input before changing the context.
    for item in items:
        path = root / item['legacy_cache']
        if not path.resolve().is_relative_to(root):
            raise ValueError('Input cache outside workspace')
        verify(path, item)
    for item in items:
        output = context / item['group'] / item['file']
        if not output.resolve().is_relative_to(context):
            raise ValueError('Output outside build context')
        output.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(root / item['legacy_cache'], output)


def main():
    if len(sys.argv) != 1:
        raise ValueError('No alternate profiles or destinations')
    root = Path(__file__).resolve().parents[2]
    profile_path = root / 'docs/contracts/ocr-v2/sdk-source-build.json'
    profile = json.loads(profile_path.read_text(encoding='utf-8'))
    validate_profile(profile)
    context = root / 'output/ocr-sdk-build/context'
    copy_inputs(profile['inputs'], root, context)
    shutil.copyfile(profile_path, context / 'profile.json')
    tools = context / 'tools'
    tools.mkdir(exist_ok=True)
    code = ['common.py', 'build.py', 'font.py']
    for name in code:
        shutil.copyfile(Path(__file__).parent / name, tools / name)
    shutil.copyfile(Path(__file__).parent / 'Builder.Dockerfile', context / 'Dockerfile')
    (context / '.dockerignore').write_bytes(b'**\n!Dockerfile\n!profile.json\n!apks/**\n!sources/**\n!tools/**\n')
    validate_context(context, [item['group']+'/'+item['file'] for item in profile['inputs']]
        + ['profile.json','Dockerfile','.dockerignore',*[ 'tools/'+name for name in code ]])
    sources = [profile_path, *[Path(__file__).parent / name for name in [*code, 'prepare.py', 'Builder.Dockerfile']]]
    write_json(context.parent / 'preparation.json', dict(scope='仅准备SDK构建上下文，未编译或激活', inputs=len(profile['inputs']),
        sources=[dict(path=str(p.relative_to(root)).replace('\\', '/'), sha256=digest(p)) for p in sources]))
    print('DI-SC-19: prepared169 exact public inputs; no credentials or default activation')


if __name__ == '__main__':
    main()
