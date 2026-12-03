FROM python@sha256:5862d971d1f0ae26b258cefa4e893556b1d3aba81bd2ff30888704ad378bab67 AS dependencies
WORKDIR /build
COPY requirements.lock .
RUN python -m pip install --no-cache-dir --require-hashes --no-deps --target=/packages -r requirements.lock

FROM python@sha256:5862d971d1f0ae26b258cefa4e893556b1d3aba81bd2ff30888704ad378bab67
RUN apk add --no-cache libcrypto3=3.5.10-r0 libssl3=3.5.10-r0 busybox=1.37.0-r32 busybox-binsh=1.37.0-r32 ssl_client=1.37.0-r32
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
RUN rm -rf /usr/local/lib/python3.14/ensurepip \
    /usr/local/lib/python3.14/site-packages/pip \
    /usr/local/lib/python3.14/site-packages/pip-*.dist-info /usr/local/bin/pip*
COPY --from=dependencies /packages /usr/local/lib/python3.14/site-packages
COPY core.py runner.py worker.py server.py health.py /app/
# Workers start a fresh isolated interpreter for every document. Cache the
# immutable modules here, while the image filesystem can still be written.
RUN python -I -c "import sys; sys.path.insert(0, '/app'); import runner, worker; from pypdf import PdfReader"
USER 65532:65532
ENTRYPOINT ["python", "-B", "-I", "/app/runner.py"]
