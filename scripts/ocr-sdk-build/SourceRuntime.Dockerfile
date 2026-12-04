# Explicit native service candidate. Default Compose activation is separate.
FROM python@sha256:5862d971d1f0ae26b258cefa4e893556b1d3aba81bd2ff30888704ad378bab67
COPY profile.json /opt/native-provenance/runtime.json
COPY provenance/ /opt/native-provenance/
COPY runtime_inside.py /tools/runtime_inside.py
COPY packages/ /packages/
COPY wrapper/ /wrapper/
COPY native/ /native/
COPY payload/bin/tesseract /usr/local/bin/tesseract
COPY payload/tessdata/ /opt/tessdata/
COPY payload/licenses/ /usr/share/licenses/source-native/
COPY code/ /app/
ENV TESSDATA_PREFIX=/opt/tessdata OMP_THREAD_LIMIT=1 PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=/opt/pdfium
RUN --network=none python -B /tools/runtime_inside.py install
USER 65532:65532
WORKDIR /app
RUN --network=none python -B /tools/runtime_inside.py verify
LABEL org.opencontainers.image.description="Source-built PDFium and FreeType isolated OCR service candidate; default activation false"
ENTRYPOINT ["python", "-B", "-I", "/app/ocr_service.py"]
CMD []
