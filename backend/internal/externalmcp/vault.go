package externalmcp

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/json"
	"errors"
	"os"
)

// Vault authenticates the owning scope as well as the ciphertext. Copying a DB
// row to another owner cannot turn it into a usable credential.
type Vault struct{ aead cipher.AEAD }

func NewVault(key []byte) (*Vault, error) {
	if len(key) != 32 {
		return nil, errors.New("MCP key must contain 32 bytes")
	}
	b, e := aes.NewCipher(key)
	if e != nil {
		return nil, e
	}
	a, e := cipher.NewGCM(b)
	return &Vault{a}, e
}
func LoadVault(path string) (*Vault, error) {
	s, e := os.Stat(path)
	if e != nil || !s.Mode().IsRegular() || s.Size() != 32 {
		return nil, errors.New("MCP key file unavailable")
	}
	b, e := os.ReadFile(path)
	if e != nil {
		return nil, errors.New("MCP key file unavailable")
	}
	v, e := NewVault(b)
	for i := range b {
		b[i] = 0
	}
	return v, e
}
func (v *Vault) Seal(c Credential, scope string) ([]byte, error) {
	if v == nil || !c.Valid() {
		return nil, ErrArguments
	}
	plain, e := json.Marshal(c)
	if e != nil {
		return nil, ErrArguments
	}
	defer func() {
		for i := range plain {
			plain[i] = 0
		}
	}()
	nonce := make([]byte, v.aead.NonceSize())
	if _, e = rand.Read(nonce); e != nil {
		return nil, e
	}
	return v.aead.Seal(nonce, nonce, plain, []byte(scope)), nil
}
func (v *Vault) Open(raw []byte, scope string) (Credential, error) {
	var c Credential
	if v == nil || len(raw) < v.aead.NonceSize() {
		return c, ErrAuth
	}
	n := v.aead.NonceSize()
	plain, e := v.aead.Open(nil, raw[:n], raw[n:], []byte(scope))
	if e != nil {
		return c, ErrAuth
	}
	defer func() {
		for i := range plain {
			plain[i] = 0
		}
	}()
	if json.Unmarshal(plain, &c) != nil || !c.Valid() {
		return Credential{}, ErrAuth
	}
	return c, nil
}
