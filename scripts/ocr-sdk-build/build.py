"""Offline adapter for the pinned upstream native build procedure."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import zipfile
from common import check_dynamic, check_dependency_graph, check_system_config, digest, extract, offline_checkout, source_patch, validate_profile, verify, write_json
from font import build_font


def main():
    if sys.argv[1:] not in ([], ['--font-only']):
        raise ValueError('No build overrides')
    font_only = sys.argv[1:] == ['--font-only']
    profile_path = Path('/inputs/profile.json')
    profile = json.loads(profile_path.read_text(encoding='utf-8'))
    validate_profile(profile)
    # Image construction already verified APK signatures; the build checks all
    # non-APK inputs again before executing any upstream source.
    items = {item.get('name'): item for item in profile['inputs'] if item['group'] == 'sources'}
    if {p.name for p in Path('/inputs').iterdir()} != {'profile.json', *[item['file'] for item in items.values()]}:
        raise ValueError('Undeclared SDK source input')
    for item in items.values():
        verify(Path('/inputs') / item['file'], item)
    usage = dict(members=0, bytes=0)
    work = Path('/build')
    font = build_font(profile, items['freetype_release'], usage)
    if font_only:
        return
    # A rerun cannot silently use partially patched source or previous objects.
    build_root = work / 'upstream'
    build_root.mkdir(exist_ok=False)
    extract('/inputs/' + items['builder']['file'], build_root, profile['archive_limits'], usage)
    upstream = build_root / 'pypdfium2-5.15.2'
    pdfium = upstream / 'sbuild/native/pdfium'
    paths = dict(pdfium=pdfium, build=pdfium / 'build', abseil=pdfium / 'third_party/abseil-cpp',
        fast_float=pdfium / 'third_party/fast_float/src', simdutf=pdfium / 'third_party/simdutf',
        dragonbox=pdfium / 'third_party/dragonbox/src', highway=pdfium / 'third_party/highway/src')
    for name, target in paths.items():
        extract('/inputs/' + items[name]['file'], target, profile['archive_limits'], usage)
    for patch in profile['source_patches']:
        source_patch(pdfium, patch)
    # Preserve the audited PDFium OpenJPEG fork. The distro package's source
    # lacks three later PDFium security fixes even when its OS scan is clean.
    for name, pinned in profile['bundled_openjpeg']['files'].items():
        path = pdfium / name
        if not path.resolve().is_relative_to(pdfium):
            raise ValueError('Bundled source outside PDFium')
        verify(path,dict(file=name,**pinned))
    readme = (pdfium/'third_party/libopenjpeg/README.pdfium').read_text(encoding='utf-8')
    if any(name not in readme for name in profile['bundled_openjpeg']['required_security_patches']):
        raise ValueError('Required OpenJPEG security patch not declared')
    shim = pdfium / 'tools/generate_shim_headers/generate_shim_headers.py'
    shim.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile('/inputs/' + items['shimheaders']['file'], shim)
    gn_dir = work / 'gn-wheel'
    gn_payload = ['gn_dist/bin/gn', 'gn_dist.libs/libgcc_s-0cd532bd.so.1',
        'gn_dist.libs/libstdc++-5d72f927.so.6.0.33']
    with zipfile.ZipFile('/inputs/' + items['gn']['file']) as wheel:
        # Preserve the wheel's RPATH layout. These three fixed paths are build
        # tools only; no arbitrary archive paths or bundled SDK runtime libs.
        for name in gn_payload:
            if wheel.getinfo(name).file_size > profile['maximum_library_bytes']:
                raise ValueError('GN tool output bound')
            path = gn_dir / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(wheel.read(name))
        (gn_dir / 'gn_dist/bin/gn').chmod(0o755)
    os.environ['PATH'] = str(gn_dir / 'gn_dist/bin') + os.pathsep + os.environ['PATH']
    gn_version = subprocess.run(['gn', '--version'], check=True, capture_output=True, text=True, timeout=10).stdout.strip()
    sys.path.insert(0, str(upstream / 'setupsrc'))
    import build_native as native
    expected = {name: (target, items[name]['revision']) for name, target in paths.items()}

    def fetch(self, name, target_dir, reset=False):
        if reset:
            raise ValueError('No source resets allowed')
        offline_checkout(name, target_dir, self.deps_info[name], expected)
        return True  # Apply the unmodified upstream portability patches once.

    native.DepsFetcher.fetch = fetch
    # This replaces upstream branch/tag discovery, not the source or patches.
    native.handle_sbuild_vers = lambda _: (native.PdfiumVer.scheme(159, 0, 8149, 0),
        profile['pdfium_commit'], profile['chromium_commit'])
    config = native.DefaultConfig.copy()
    config.update(profile['features'])
    vendor = {'openjpeg'}
    config['use_system_libopenjpeg2'] = False
    deps = native.handle_deps(config, vendor, False)
    full_version = native.get_sources(deps, '8149', False, native.Compiler.gcc, None, None,
        False, False, vendor, False)
    native.configure(config, native.Compiler.gcc, None, None, False)
    check_system_config(config, profile['features'])
    output = pdfium / 'out/Default'
    dependencies = None
    original_run = native.run_cmd

    def guarded_run(command, **kwargs):
        nonlocal dependencies
        if command and str(command[0]) == 'ninja':
            dependencies = subprocess.run(['gn', 'desc', 'out/Default', '//:pdfium', 'deps', '--all'],
                cwd=pdfium, check=True, capture_output=True, text=True, timeout=30).stdout
            check_dependency_graph(dependencies)
        return original_run(command, **kwargs)

    native.run_cmd = guarded_run
    native.build(output, config, False, profile['resources']['jobs'], False)
    library = output / 'libpdfium.so'
    if library.is_symlink() or not 0 < library.stat().st_size <= profile['maximum_library_bytes']:
        raise ValueError('Invalid SDK artifact')
    dynamic = subprocess.run(['readelf', '-d', str(library)], check=True, capture_output=True, text=True, timeout=10).stdout
    needed = check_dynamic(dynamic, profile['required_dynamic_libraries'], profile['forbidden_dynamic_libraries'])
    if dependencies is None:
        raise ValueError('Missing pre-compile dependency graph validation')
    target = Path('/result')
    shutil.copyfile(library, target / 'libpdfium.so')
    shutil.copyfile(output / 'args.gn', target / 'args.gn')
    (target / 'dynamic.txt').write_text(dynamic, encoding='utf-8')
    (target / 'deps.txt').write_text(dependencies, encoding='utf-8')
    write_json(target / 'build-result.json', dict(scope='准确源码SDK组件，未组装应用或完成安全/质量验收', exit_code=0,
        version=str(full_version), pdfium_commit=profile['pdfium_commit'], chromium_commit=profile['chromium_commit'],
        profile_sha256=digest(profile_path), driver_sha256=digest(__file__), native_builder_sha256=digest(upstream / 'setupsrc/build_native.py'),
        library_sha256=digest(library), library_bytes=library.stat().st_size, needed=needed, configured_flags=config, archive_usage=usage,
        source_patches=profile['source_patches'], bundled_openjpeg=profile['bundled_openjpeg'], freetype=font, gn_version=gn_version,
        build_only_gn_payload=[dict(path=name, sha256=digest(gn_dir / name)) for name in gn_payload]))


if __name__ == '__main__':
    main()
