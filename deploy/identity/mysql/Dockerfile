FROM golang@sha256:205c7636d74e0ffbe3d007162df7d74f859f5a8c8322dfb9f907977686c126cf AS gosu
WORKDIR /src
# Unmodified gosu 1.19 (6456aaa0f3c854d199d0f037f068eb97515b7513), Apache-2.0.
# The archive checksum fails closed if the upstream tag is moved.
ADD --checksum=sha256:cd9719b775dbfedae53923c9b0dc792b66d42c51e0b36652ed6f747fbadc0164 https://codeload.github.com/tianon/gosu/tar.gz/refs/tags/1.19 /tmp/gosu.tar.gz
RUN tar -xzf /tmp/gosu.tar.gz --strip-components=1 -C /src \
    && GOTOOLCHAIN=local CGO_ENABLED=0 go build -trimpath -buildvcs=false -o /out/gosu .

FROM mysql@sha256:a81d043930e51745522bd5c430961cf8286f0a23f0a9a2a6e0108f7ea71b0902 AS security-rpms
# Owner-frozen ELSA-2026-98519/99715 inputs, verified against Oracle updateinfo.
ADD --checksum=sha256:a813cd0981f32be4fc91ee23093d23467dc011cc7d9dcf4166325580e6bc862b https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/libblkid-2.37.4-28.0.1.el9_9.1.x86_64.rpm /security-rpms/libblkid.rpm
ADD --checksum=sha256:de6281b1c12cf0133d946455fd417bc7ea1610db6ff1eea3c20640d92c8ba010 https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/libmount-2.37.4-28.0.1.el9_9.1.x86_64.rpm /security-rpms/libmount.rpm
ADD --checksum=sha256:c5b2f13377c8d2be5d2eb7408fee5b57e99bc34d185d021526dae1a585eba041 https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/libsmartcols-2.37.4-28.0.1.el9_9.1.x86_64.rpm /security-rpms/libsmartcols.rpm
ADD --checksum=sha256:8db6da6e9f7613dedf06a2becf5202c3e5ab02fdb0380366ea514cf7a68d40ce https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/libuuid-2.37.4-28.0.1.el9_9.1.x86_64.rpm /security-rpms/libuuid.rpm
ADD --checksum=sha256:683ac9421e2990abd3acfeb9178bed78864db9d32baed0000d0f088ff1db5501 https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/krb5-libs-1.21.1-10.0.1.el9_9.2.x86_64.rpm /security-rpms/krb5-libs.rpm
ADD --checksum=sha256:865577de2da2d184bab0513f90f299e90290870ceaa5eabca274c1c074267248 https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/libxml2-2.9.13-18.el9_9.1.x86_64.rpm /security-rpms/libxml2.rpm

ADD --checksum=sha256:23638b167b22d02f086de25c38a2d6d9ec4f0c436ff0e84976d115262c5f2e36 https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/curl-7.76.1-44.el9_9.1.x86_64.rpm /security-rpms/curl.rpm
ADD --checksum=sha256:037397cf7078fc04a24b3a5a5bbda620d82adaea68e8df203e6731fc44b40ba8 https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/libcurl-7.76.1-44.el9_9.1.x86_64.rpm /security-rpms/libcurl.rpm

ADD --checksum=sha256:04ad86cd91eba58771ac488bb609a72ebb7888b512deedb60c12865fa42730e2 https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/openssl-3.5.9-1.0.1.el9_9.x86_64.rpm /security-rpms/openssl.rpm
ADD --checksum=sha256:f659af5819a46f3fe6ab23ed7b7c0a3429bd8727eb5847d939cc92753208f1cc https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/openssl-libs-3.5.9-1.0.1.el9_9.x86_64.rpm /security-rpms/openssl-libs.rpm

ADD --checksum=sha256:8ba774bbc930c441df492a80c894b37ed69729dcc6751ed096bfb5e434faddc9 https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/sqlite-libs-3.34.1-12.el9_9.x86_64.rpm /security-rpms/sqlite-libs.rpm

ADD --checksum=sha256:94288bd06c95526f4ab4db902c00778dea12386fd7b0b9ec92ffd34218b247bf https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/libzstd-1.5.5-1.el9_9.1.x86_64.rpm /security-rpms/libzstd.rpm
ADD --checksum=sha256:b03b465e102b068b95c59be1972aad94290a84d962412bce86b4cec170a655f7 https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/zstd-1.5.5-1.el9_9.1.x86_64.rpm /security-rpms/zstd.rpm

FROM mysql@sha256:a81d043930e51745522bd5c430961cf8286f0a23f0a9a2a6e0108f7ea71b0902 AS runtime
RUN --network=none --mount=type=bind,from=security-rpms,source=/security-rpms,target=/security-rpms \
    test "$(uname -m)" = x86_64 \
    && rpm -Kv /security-rpms/*.rpm > /tmp/campus-rpm-signatures \
    && cat /tmp/campus-rpm-signatures \
    && ! grep -E 'NOKEY|NOT OK|NOTTRUSTED' /tmp/campus-rpm-signatures \
    && test "$(grep -c 'Signature, key ID 8d8b756f: OK' /tmp/campus-rpm-signatures)" = 13 \
    && rpm -Uvh /security-rpms/*.rpm \
    && for package in libblkid libmount libsmartcols libuuid; do \
        test "$(rpm -q --qf '%{VERSION}-%{RELEASE}.%{ARCH}' "$package")" = 2.37.4-28.0.1.el9_9.1.x86_64 || exit 1; \
       done \
    && test "$(rpm -q --qf '%{VERSION}-%{RELEASE}.%{ARCH}' krb5-libs)" = 1.21.1-10.0.1.el9_9.2.x86_64 \
    && test "$(rpm -q --qf '%{VERSION}-%{RELEASE}.%{ARCH}' libxml2)" = 2.9.13-18.el9_9.1.x86_64 \
    && for package in curl libcurl; do \
        test "$(rpm -q --qf '%{VERSION}-%{RELEASE}.%{ARCH}' "$package")" = 7.76.1-44.el9_9.1.x86_64 || exit 1; \
       done \
    && for package in openssl openssl-libs; do \
        test "$(rpm -q --qf '%{VERSION}-%{RELEASE}.%{ARCH}' "$package")" = 3.5.9-1.0.1.el9_9.x86_64 || exit 1; \
       done \
    && test "$(rpm -q --qf '%{VERSION}-%{RELEASE}.%{ARCH}' sqlite-libs)" = 3.34.1-12.el9_9.x86_64 \
    && for package in libzstd zstd; do \
        test "$(rpm -q --qf '%{VERSION}-%{RELEASE}.%{ARCH}' "$package")" = 1.5.5-1.el9_9.1.x86_64 || exit 1; \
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

# Materialize every active file, including RPM metadata and all licenses.
# This omits only deleted historical payload; no runtime file is selected out.
FROM scratch
COPY --from=runtime / /
ENV PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
ENV GOSU_VERSION="1.19"
ENV MYSQL_MAJOR="8.4"
ENV MYSQL_VERSION="8.4.13-1.el9"
ENV MYSQL_SHELL_VERSION="8.4.10-1.el9"
EXPOSE 3306/tcp 33060/tcp
VOLUME ["/var/lib/mysql"]
WORKDIR /
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["mysqld"]
