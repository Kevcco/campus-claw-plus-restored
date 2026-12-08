FROM node@sha256:fe4f6d74e20370acb04ad889077d14d0f64a9c8ea6a42bc60cddf1e844699914 AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts --prefer-offline --fetch-retries=5 --fetch-retry-mintimeout=1000 --fetch-retry-maxtimeout=10000 --fetch-timeout=60000
COPY index.html tsconfig.json build.mjs ./
COPY src ./src
COPY public ./public
ARG CAMPUS_LEARNING_UI=0
RUN CAMPUS_LEARNING_UI="$CAMPUS_LEARNING_UI" npm run build

FROM nginx@sha256:bef154735288bc38d99fac41ae63730684bcc661503673a04a0f9bc526ba8598 AS security-apks
ADD --checksum=sha256:b7d56295eab909875e724992b53ccc242fa792b40d682f303595f958a97b0224 https://dl-cdn.alpinelinux.org/alpine/v3.24/main/x86_64/libxml2-2.13.9-r5.apk /security-apks/libxml2.apk

FROM nginx@sha256:bef154735288bc38d99fac41ae63730684bcc661503673a04a0f9bc526ba8598
RUN apk add --no-cache --upgrade libxslt=1.1.43-r4 libcrypto3=3.5.10-r0 libssl3=3.5.10-r0 busybox=1.37.0-r32 busybox-binsh=1.37.0-r32 ssl_client=1.37.0-r32 xz-libs=5.8.5-r0
RUN --network=none --mount=type=bind,from=security-apks,source=/security-apks,target=/security-apks \
    apk add --no-network --no-cache /security-apks/libxml2.apk \
    && apk --no-network info --exists libxml2=2.13.9-r5
COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=build /src/dist /usr/share/nginx/html
EXPOSE 80
ENTRYPOINT []
CMD ["nginx","-g","daemon off;"]
