FROM golang@sha256:d200d2dd76b03a99b52651fd1325aff7dcd35422c35c01bac56571b0507f3deb AS gosu
WORKDIR /src
# Unmodified gosu 1.19 (6456aaa0f3c854d199d0f037f068eb97515b7513), Apache-2.0.
# The archive checksum fails closed if the upstream tag is moved.
ADD --checksum=sha256:cd9719b775dbfedae53923c9b0dc792b66d42c51e0b36652ed6f747fbadc0164 https://codeload.github.com/tianon/gosu/tar.gz/refs/tags/1.19 /tmp/gosu.tar.gz
RUN tar -xzf /tmp/gosu.tar.gz --strip-components=1 -C /src \
    && GOTOOLCHAIN=local CGO_ENABLED=0 go build -trimpath -buildvcs=false -o /out/gosu .

FROM mysql@sha256:a81d043930e51745522bd5c430961cf8286f0a23f0a9a2a6e0108f7ea71b0902 AS security-rpms
# Owner-frozen ELSA-2026-97522 inputs; hashes match Oracle's advisory.
ADD --checksum=sha256:b9797c84ed7c9781e28193862de1b8b77004d6368dd7b7f8d9c1e6262e3d7600 https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/libblkid-2.37.4-28.0.1.el9_9.x86_64.rpm /security-rpms/libblkid.rpm
ADD --checksum=sha256:be396370fc21d161cfb7fb5a9a30e2f12d79b344357c2b3e8938f0133d34a823 https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/libmount-2.37.4-28.0.1.el9_9.x86_64.rpm /security-rpms/libmount.rpm
ADD --checksum=sha256:9ee663a54fceca0508a4f3bbf3ff358f741d00ce23cfcc433febd909fea28e29 https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/libsmartcols-2.37.4-28.0.1.el9_9.x86_64.rpm /security-rpms/libsmartcols.rpm
ADD --checksum=sha256:06dc63b45e70613ab0bac449837bc29fe513a3d79a05a144851ca224f38b2d30 https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/libuuid-2.37.4-28.0.1.el9_9.x86_64.rpm /security-rpms/libuuid.rpm

FROM mysql@sha256:a81d043930e51745522bd5c430961cf8286f0a23f0a9a2a6e0108f7ea71b0902
RUN --network=none --mount=type=bind,from=security-rpms,source=/security-rpms,target=/security-rpms \
    test "$(uname -m)" = x86_64 \
    && rpm -Kv /security-rpms/*.rpm > /tmp/campus-rpm-signatures \
    && cat /tmp/campus-rpm-signatures \
    && ! grep -E 'NOKEY|NOT OK|NOTTRUSTED' /tmp/campus-rpm-signatures \
    && test "$(grep -c 'Signature, key ID 8d8b756f: OK' /tmp/campus-rpm-signatures)" = 4 \
    && rpm -Uvh /security-rpms/*.rpm \
    && for package in libblkid libmount libsmartcols libuuid; do \
        test "$(rpm -q --qf '%{VERSION}-%{RELEASE}.%{ARCH}' "$package")" = 2.37.4-28.0.1.el9_9.x86_64 || exit 1; \
       done \
    && rm /tmp/campus-rpm-signatures
# mysqlsh and its bundled Python packages are unused by the official entrypoint,
# our offline Go admin, and the mysql/mysqladmin clients. Remove the actual RPM,
# including payload; never remove only vulnerability/package metadata.
RUN microdnf remove -y mysql-shell \
    && microdnf clean all \
    && rm -rf -- /usr/lib/mysqlsh \
    && ! command -v mysqlsh \
    && test ! -d /usr/lib/mysqlsh \
    && mysqld --version | grep '8.4.13' \
    && mysql --version
COPY --from=gosu /out/gosu /usr/local/bin/gosu
COPY --from=gosu /src/LICENSE /usr/share/licenses/campus-gosu/LICENSE
RUN gosu --version \
    && test "$(gosu mysql id -u)" = 999 \
    && test "$(gosu mysql id -g)" = 999
