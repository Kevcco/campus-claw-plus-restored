"""Prepare the exact public source-SDK runtime context; never fetch secrets."""
import hashlib
import json
from pathlib import Path
import shutil
from common import verify
from prepare import validate_context


def main():
    root=Path(__file__).resolve().parents[2]
    profile_path=root/'docs/contracts/ocr-v2/source-runtime.json'
    profile=json.loads(profile_path.read_text(encoding='utf-8'))
    assert profile['status']=='frozen-source-runtime-candidate' and not profile['runtime_activation']
    assert len(profile['official_packages'])==52 and len(profile['code_files'])==12
    context=root/'output/ocr-source-runtime/context'
    objects={}
    def add(name,source,sha256,size=None):
        assert name not in objects
        path=Path(source).resolve()
        assert path.is_relative_to(root) and not Path(source).is_symlink()
        objects[name]=(path,dict(file=name,bytes=path.stat().st_size if size is None else size,sha256=sha256))
    for item in profile['official_packages']:
        add('packages/'+item['file'],root/item['legacy_cache'],item['sha256'],item['bytes'])
    font=root/profile['local_font']['package_directory']
    add('packages/freetype-2.15.0-r0.apk',font/'result/freetype-2.15.0-r0.apk',profile['local_font']['package_sha256'])
    add('packages/campus-ocr-font-20261119.rsa.pub',font/'public/campus-ocr-font-20261119.rsa.pub',profile['local_font']['public_key_sha256'])
    sdk=root/profile['sdk_run']
    add('native/libpdfium.so',sdk/'result/libpdfium.so',profile['sdk_library_sha256'],profile['sdk_library_bytes'])
    add('provenance/sdk-result.json',sdk/'result/build-result.json',profile['sdk_build_result_sha256'])
    add('provenance/sdk-run.json',sdk/'results.json',profile['sdk_run_results_sha256'])
    add('provenance/sdk-profile.json',root/'docs/contracts/ocr-v2/sdk-source-build.json',profile['sdk_profile_sha256'])
    supervision=profile['process_supervision']
    add('provenance/process-supervision.json',root/supervision['contract'],supervision['sha256'])
    for name,item in profile['native_payload'].items():
        add('payload/'+name,root/'output/ocr-source-runtime/payload'/name,item['sha256'],item['bytes'])
    for name,sha in profile['code_files'].items():
        add('code/'+name,root/'document-parser'/name,sha)
    item=profile['wrapper']
    add('wrapper/pdfium.whl',root/'output/ocr-native-build/sources/pdfium.whl',item['sha256'],item['bytes'])
    # All inputs are validated before any context is changed.
    for path,item in objects.values(): verify(path,item)
    for name,(path,_) in objects.items():
        target=context/name
        assert target.resolve().is_relative_to(context)
        target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(path,target)
    shutil.copyfile(profile_path,context/'profile.json')
    for name,target in [('SourceRuntime.Dockerfile','Dockerfile'),('runtime_inside.py','runtime_inside.py')]:
        shutil.copyfile(Path(__file__).with_name(name),context/target)
    (context/'.dockerignore').write_bytes(b'**\n!Dockerfile\n!profile.json\n!runtime_inside.py\n!packages/**\n!payload/**\n!code/**\n!wrapper/**\n!native/**\n!provenance/**\n')
    validate_context(context,[*objects,'profile.json','Dockerfile','runtime_inside.py','.dockerignore'])
    print('Exact source-SDK runtime public context prepared; no credentials, corpus or default activation')


if __name__=='__main__': main()
