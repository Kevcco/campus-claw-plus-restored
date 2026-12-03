package main

import (
	"bytes"
	"crypto/x509"
	"encoding/pem"
	"os"
	"path/filepath"
	"testing"
)

// DI-SC-20/21: disposable CA metadata must also satisfy strict TLS clients;
// this test never uses or changes a holder certificate.
func TestDisposableCertificatesCarryIssuerIdentifiers(t *testing.T) {
	dir := t.TempDir()
	previous := os.Args
	os.Args = []string{"fixture", dir}
	defer func() { os.Args = previous }()
	main()
	read := func(name string) *x509.Certificate {
		t.Helper()
		data, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			t.Fatal("disposable certificate unavailable")
		}
		block, _ := pem.Decode(data)
		if block == nil {
			t.Fatal("disposable certificate not PEM")
		}
		cert, err := x509.ParseCertificate(block.Bytes)
		if err != nil {
			t.Fatal("disposable certificate malformed")
		}
		return cert
	}
	ca := read("ca.pem")
	if !ca.IsCA || len(ca.SubjectKeyId) == 0 {
		t.Fatal("CA key identifier missing")
	}
	roots := x509.NewCertPool()
	roots.AddCert(ca)
	for file, dns := range map[string]string{"https.pem": "campus.test", "server.pem": "mysql"} {
		leaf := read(file)
		if len(leaf.AuthorityKeyId) == 0 || !bytes.Equal(leaf.AuthorityKeyId, ca.SubjectKeyId) {
			t.Fatal("leaf authority identifier must reference the actual CA")
		}
		if _, err := leaf.Verify(x509.VerifyOptions{Roots: roots, DNSName: dns}); err != nil {
			t.Fatal("disposable trusted SAN verification failed")
		}
		if _, err := leaf.Verify(x509.VerifyOptions{Roots: roots, DNSName: "wrong-host.invalid"}); err == nil {
			t.Fatal("foreign SAN accepted")
		}
	}
}
