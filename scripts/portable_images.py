"""Use digest-verified Docker image cache as local OCI build contexts.

This copies public base images only, never project runtime images or containers.
Classic Docker archives without OCI blobs fall back to normal registry loading.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import tarfile


def extract_oci(archive,destination,expected):
    destination=Path(destination)
    with tarfile.open(archive) as stream:
        members=stream.getmembers()
        if not any(x.name=='oci-layout' for x in members): return False
        files=[x for x in members if x.isfile() and re.fullmatch('blobs/sha256/[a-f0-9]{64}',x.name)]
        if len(files)>10000 or sum(x.size for x in files)>4*1024**3 or any(x.size>2*1024**3 for x in files):
            raise ValueError('Public image archive exceeds bound')
        if len({x.name for x in files})!=len(files):raise ValueError('Duplicate image blob')
        for member in files:
            path=destination/member.name
            path.parent.mkdir(parents=True,exist_ok=True)
            sha=hashlib.sha256()
            with stream.extractfile(member) as source,path.open('wb') as output:
                while chunk:=source.read(1024*1024):
                    sha.update(chunk);output.write(chunk)
            if sha.hexdigest()!=path.name: raise ValueError('Public image blob checksum mismatch')
        manifest=destination/'blobs/sha256'/expected
        if not manifest.is_file():raise ValueError('Saved image does not contain the pinned digest')
        descriptor=json.loads(manifest.read_bytes())
        index=dict(schemaVersion=2,manifests=[dict(mediaType=descriptor['mediaType'],digest='sha256:'+expected,
            size=manifest.stat().st_size,annotations={'org.opencontainers.image.ref.name':'base'})])
        (destination/'index.json').write_text(json.dumps(index),encoding='utf-8')
        (destination/'oci-layout').write_text('{"imageLayoutVersion":"1.0.0"}',encoding='utf-8')
    return True


def local_base(image,directory,run,ensure_image):
    if not re.fullmatch(r'[a-z0-9./_-]+@sha256:[a-f0-9]{64}',image):
        raise ValueError('Only pinned public base images may be exported')
    expected=image.rsplit(':',1)[1]
    destination=Path(directory)/expected
    marker=destination/'verified.json'
    if marker.exists():
        blob=destination/'blobs/sha256'/expected
        if hashlib.sha256(blob.read_bytes()).hexdigest()!=expected:raise ValueError('Cached image digest changed')
        return destination
    ensure_image(image)
    destination.mkdir(parents=True,exist_ok=True)
    if shutil.disk_usage(destination).free < 2*1024**3:
        raise RuntimeError('At least 2 GiB free disk space required for public image preparation')
    archive=destination/'image.tar'
    try:
        run(['docker','image','save','-o',archive,image],timeout=240)
        if not extract_oci(archive,destination,expected):return None
        marker.write_text(json.dumps(dict(image=image,digest=expected)),encoding='utf-8')
        return destination
    finally:archive.unlink(missing_ok=True)


def build_contexts(dockerfile,directory,run,ensure_image):
    text=Path(dockerfile).read_text(encoding='utf-8')
    images=list(dict.fromkeys(re.findall(r'^FROM ([a-z0-9./_-]+@sha256:[a-f0-9]{64})(?:\s|$)',text,re.M)))
    flags=[]
    for index,image in enumerate(images):
        path=local_base(image,directory,run,ensure_image)
        if path:
            name='portable-base-'+str(index)
            text=text.replace('FROM '+image,'FROM '+name)
            # Explicit tag avoids digest-only parsing regressions in Buildx 0.33.
            # Buildx treats a Windows drive colon as the OCI tag separator.
            # The portable builder runs with the repository as its working directory.
            layout=path.resolve()
            if os.name=='nt':
                layout=layout.relative_to(Path(__file__).resolve().parents[1])
            flags+=['--build-context',name+'=oci-layout://'+layout.as_posix()+':base']
    return text,flags
