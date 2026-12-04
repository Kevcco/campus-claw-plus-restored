FROM python@sha256:5862d971d1f0ae26b258cefa4e893556b1d3aba81bd2ff30888704ad378bab67
RUN apk add --no-cache libcrypto3=3.5.10-r0 libssl3=3.5.10-r0 busybox=1.37.0-r32 busybox-binsh=1.37.0-r32 ssl_client=1.37.0-r32
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
RUN rm -rf /usr/local/lib/python3.14/ensurepip \
    /usr/local/lib/python3.14/site-packages/pip \
    /usr/local/lib/python3.14/site-packages/pip-*.dist-info /usr/local/bin/pip*
COPY budget.py embeddings.py google_embeddings.py transport_pool.py runtime_wallet.py gateway_core.py gateway_http.py gateway_main.py profile-v1.json /app/
USER 65532:65532
HEALTHCHECK --interval=10s --timeout=1s --start-period=5s --retries=2 CMD ["python","-I","-B","/app/gateway_main.py","--probe"]
ENTRYPOINT ["python","-I","-B","/app/gateway_main.py"]
