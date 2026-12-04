// Generates private credentials and certificates for the loopback-only local
// installation. It is invoked explicitly by campus.py, never by server.
package main

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/hex"
	"encoding/pem"
	"fmt"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"time"
)

func must(err error) { if err != nil { panic("local installation preparation failed; private values omitted") } }
func main() {
	if len(os.Args) != 2 { panic("local state directory required") }
	dir := os.Args[1]
	must(os.MkdirAll(dir, 0700))
	write := func(name string, data []byte) {
		mode := os.FileMode(0600)
		if filepath.Ext(name) == ".pem" { mode = 0644 }
		f, err := os.OpenFile(filepath.Join(dir, name), os.O_WRONLY|os.O_CREATE|os.O_EXCL, mode)
		must(err); _, err = f.Write(data); must(err); must(f.Close())
	}
	secret := func() string { b := make([]byte, 32); _, err := rand.Read(b); must(err); return hex.EncodeToString(b) }
	caKey, err := rsa.GenerateKey(rand.Reader, 2048); must(err)
	caID := sha256.Sum256(x509.MarshalPKCS1PublicKey(&caKey.PublicKey))
	now := time.Now()
	ca := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "CampusClawPlus local installation CA"}, NotBefore: now.Add(-time.Hour), NotAfter: now.AddDate(1, 0, 0), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign}
	ca.SubjectKeyId = caID[:20]
	caDER, err := x509.CreateCertificate(rand.Reader, ca, ca, &caKey.PublicKey, caKey); must(err)
	write("ca.pem", pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: caDER}))
	// The signing key stays in memory. No OS-wide trust is installed.
	for index, host := range []string{"mysql", "localhost"} {
		key, err := rsa.GenerateKey(rand.Reader, 2048); must(err)
		cert := &x509.Certificate{SerialNumber: big.NewInt(int64(index+2)), DNSNames: []string{host}, NotBefore: now.Add(-time.Hour), NotAfter: now.AddDate(1, 0, 0), KeyUsage: x509.KeyUsageDigitalSignature | x509.KeyUsageKeyEncipherment, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
		if host == "localhost" { cert.IPAddresses = []net.IP{net.ParseIP("127.0.0.1")} }
		cert.Subject = pkix.Name{CommonName: host}
		cert.AuthorityKeyId = ca.SubjectKeyId
		der, err := x509.CreateCertificate(rand.Reader, cert, ca, &key.PublicKey, caKey); must(err)
		name := "server"; if host == "localhost" { name = "https" }
		write(name+".pem", pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}))
		write(name+".key", pem.EncodeToMemory(&pem.Block{Type: "RSA PRIVATE KEY", Bytes: x509.MarshalPKCS1PrivateKey(key)}))
	}
	root, app, migration := secret(), secret(), secret()
	token := make([]byte, 32); _, err = rand.Read(token); must(err)
 ocrToken := make([]byte, 32); _, err = rand.Read(ocrToken); must(err)
	write("root-password", []byte(root))
	write("initialize.sql", []byte(fmt.Sprintf("CREATE DATABASE campus_local CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;\nCREATE USER 'idf_app'@'%%' IDENTIFIED BY '%s' REQUIRE SSL;\nCREATE USER 'idf_migration'@'%%' IDENTIFIED BY '%s' REQUIRE SSL;\nGRANT SELECT,INSERT,UPDATE,DELETE ON campus_local.* TO 'idf_app'@'%%';\nGRANT SELECT,INSERT,UPDATE,DELETE,CREATE,ALTER,DROP,INDEX,REFERENCES ON campus_local.* TO 'idf_migration'@'%%';\n", app, migration)))
	write("private.env", []byte(fmt.Sprintf("MYSQL_DSN=idf_app:%s@tcp(mysql:3306)/campus_local?tls=true\nMYSQL_MIGRATION_DSN=idf_migration:%s@tcp(mysql:3306)/campus_local?tls=true&multiStatements=true\nMYSQL_CA_FILE=/fixtures/ca.pem\nDOCUMENT_PARSER_TOKEN=%s\nDOCUMENT_OCR_TOKEN=%s\n", app, migration, base64.RawURLEncoding.EncodeToString(token), base64.RawURLEncoding.EncodeToString(ocrToken))))
	fmt.Println("Local certificates and private credentials prepared; values omitted")
}
