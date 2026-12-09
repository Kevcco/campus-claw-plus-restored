"""Prepare verified public base images for the unchanged production Dockerfile."""
import contextlib
import json
import re
import sys
from pathlib import Path

from portable_images import local_base
from portable_support import ROOT, ensure_image, run


def main():
    dockerfile = Path(sys.argv[1]).resolve()
    if not dockerfile.is_relative_to(ROOT) or not dockerfile.is_file():
        raise ValueError('Dockerfile must belong to this repository')
    images = dict.fromkeys(re.findall(
        r'^FROM ([a-z0-9./_-]+@sha256:[a-f0-9]{64})(?:\s|$)',
        dockerfile.read_text(encoding='utf-8'), re.M))
    flags = []
    for image in images:
        with contextlib.redirect_stdout(sys.stderr):
            layout = local_base(image, ROOT / 'output/pinned-build-bases', run, ensure_image)
        if layout is not None:
            relative = layout.resolve().relative_to(ROOT).as_posix()
            flags.extend(['--build-context', image + '=oci-layout://' + relative + ':base'])
    print(json.dumps(flags))


if __name__ == '__main__':
    main()
