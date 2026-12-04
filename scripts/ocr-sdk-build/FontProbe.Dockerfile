# Font installation probe only. Not an OCR application or default service.
FROM python@sha256:5862d971d1f0ae26b258cefa4e893556b1d3aba81bd2ff30888704ad378bab67
COPY profile.json /profile.json
COPY probe.py /probe.py
COPY packages/ /packages/
RUN --network=none python -B /probe.py install
USER 65532:65532
ENTRYPOINT ["python", "-B", "/probe.py", "probe"]
