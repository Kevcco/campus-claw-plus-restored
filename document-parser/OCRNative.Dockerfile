# Native payload candidate only. No default server, credential consumer or port.
FROM python@sha256:5862d971d1f0ae26b258cefa4e893556b1d3aba81bd2ff30888704ad378bab67 AS build
WORKDIR /build
COPY apks/ /packages/
COPY build-sha256sums /build/build-sha256sums
RUN --network=none cd /packages && sha256sum -c /build/build-sha256sums \
    && apk add --no-network /packages/*.apk
COPY sources/ /build/inputs/
COPY source-sha256sums /build/source-sha256sums
RUN --network=none cd /build/inputs && sha256sum -c /build/source-sha256sums \
    && mkdir /build/source && tar -xzf tesseract-5.5.4.tar.gz --strip-components=1 -C /build/source \
    && cmake -S /build/source -B /build/obj -DCMAKE_BUILD_TYPE=Release \
        -DBUILD_TRAINING_TOOLS=OFF -DBUILD_TESTS=OFF -DOPENMP_BUILD=OFF \
        -DDISABLE_ARCHIVE=ON -DDISABLE_CURL=ON \
    && cmake --build /build/obj --parallel 1 && cmake --install /build/obj \
    && python -m zipfile -e /build/inputs/pdfium.whl /build/pdfium

FROM python@sha256:5862d971d1f0ae26b258cefa4e893556b1d3aba81bd2ff30888704ad378bab67
WORKDIR /app
COPY runtime-apks/ /packages/
COPY runtime-sha256sums /tmp/runtime-sha256sums
RUN --network=none cd /packages && sha256sum -c /tmp/runtime-sha256sums \
    && apk add --no-network /packages/*.apk \
    && apk --no-network info -v > /opt/apk-packages.txt \
    && rm -rf /packages /tmp/runtime-sha256sums /usr/local/lib/python3.14/ensurepip \
       /usr/local/lib/python3.14/site-packages/pip \
       /usr/local/lib/python3.14/site-packages/pip-*.dist-info /usr/local/bin/pip*
COPY --from=build /usr/local/bin/tesseract /usr/local/bin/tesseract
COPY --from=build /usr/local/share/tessdata/configs /opt/tessdata/configs
COPY --from=build /build/inputs/eng.traineddata /build/inputs/chi_sim.traineddata /build/inputs/osd.traineddata /opt/tessdata/
COPY --from=build /build/pdfium /opt/pdfium
COPY --from=build /build/inputs/tesseract-LICENSE.txt /usr/share/licenses/tesseract/LICENSE
COPY --from=build /build/inputs/tessdata-LICENSE.txt /usr/share/licenses/tessdata/LICENSE
COPY code/ /app/
ENV TESSDATA_PREFIX=/opt/tessdata OMP_THREAD_LIMIT=1 PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=/opt/pdfium
LABEL org.opencontainers.image.description="Isolated selected OCR native payload candidate; default activation false"
USER 65532:65532
ENTRYPOINT ["tesseract"]
