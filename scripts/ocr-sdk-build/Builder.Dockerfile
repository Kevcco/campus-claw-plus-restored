# SDK compiler component only. No runtime API, port, credential or default route.
FROM python@sha256:5862d971d1f0ae26b258cefa4e893556b1d3aba81bd2ff30888704ad378bab67
COPY profile.json /inputs/profile.json
COPY tools/common.py /tools/common.py
COPY apks/ /packages/
RUN --network=none python -c "import json,sys;from pathlib import Path;sys.path.insert(0,'/tools');from common import verify;p=json.loads(Path('/inputs/profile.json').read_text());items=[i for i in p['inputs'] if i['group']=='apks'];assert {f.name for f in Path('/packages').iterdir()}=={i['file'] for i in items};[verify(Path('/packages')/i['file'],i) for i in items]" \
    && apk add --no-network /packages/*.apk \
    && rm -rf /packages \
    && mkdir /build /result && chown 65532:65532 /build /result
COPY sources/ /inputs/
COPY tools/build.py /tools/build.py
COPY tools/font.py /tools/font.py
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=/usr/lib/python3.14/site-packages
USER 65532:65532
WORKDIR /build
ENTRYPOINT ["python", "-B", "/tools/build.py"]
