package assistant

import (
	"bytes"
	"encoding/json"
	"github.com/zwh9616/campus-claw-plus/backend/internal/externalmcp"
	"testing"
)

// PMC-01/02: ownership, version binding and malicious save inputs.
func TestPersonalCredentialScope(t *testing.T) {
	vault, e := externalmcp.NewVault(bytes.Repeat([]byte{27}, 32))
	if e != nil {
		t.Fatal(e)
	}
	m := PersonalModel{Purpose: "chat", Version: 1, Endpoint: "https://provider.example/v1", Model: "model"}
	secret := externalmcp.Credential{Mode: "bearer", Secret: "synthetic-test-value"}
	raw, e := vault.Seal(secret, modelScope("1", m))
	if e != nil {
		t.Fatal(e)
	}
	if bytes.Contains(raw, []byte(secret.Secret)) {
		t.Fatal("plaintext persisted")
	}
	if c, e := vault.Open(raw, modelScope("1", m)); e != nil || c.Secret != secret.Secret {
		t.Fatal("roundtrip", e)
	}
	variants := []PersonalModel{m, m, m, m}
	variants[0].Purpose = "vision"
	variants[1].Version++
	variants[2].Endpoint = "https://other.example/v1"
	variants[3].Model = "other"
	for _, v := range variants {
		if _, e := vault.Open(raw, modelScope("1", v)); e == nil {
			t.Fatal("scope replacement accepted")
		}
	}
	if _, e := vault.Open(raw, modelScope("2", m)); e == nil {
		t.Fatal("cross-account replacement accepted")
	}
	other, _ := externalmcp.NewVault(bytes.Repeat([]byte{28}, 32))
	if _, e := other.Open(raw, modelScope("1", m)); e == nil {
		t.Fatal("wrong backup key accepted")
	}
	encoded, _ := json.Marshal(m)
	if bytes.Contains(encoded, []byte("credential")) || bytes.Contains(encoded, []byte("api_key")) {
		t.Fatal("secret field exposed")
	}
}
func TestPersonalSaveBoundaries(t *testing.T) {
	version := 0
	key := "synthetic-test-value"
	in := PersonalModelSave{Purpose: "chat", Version: &version, Endpoint: "https://provider.example/v1", Model: "model", Key: &key}
	if !validModelSave(in) {
		t.Fatal("valid save rejected")
	}
	for _, target := range []string{"http://provider.example/v1", "https://127.0.0.1/v1", "https://localhost/v1", "https://provider.example:8443/v1", "https://name:password@provider.example/v1", "https://provider.example/v1?", "https://provider.example/v1?x=1", "https://provider.example/v1#secret", "https://provider.example/../internal", "https://provider.example/v1/"} {
		next := in
		next.Endpoint = target
		if validModelSave(next) {
			t.Errorf("unsafe endpoint accepted: %s", target)
		}
	}
	next := in
	next.Version = nil
	if validModelSave(next) {
		t.Fatal("missing version accepted")
	}
	next = in
	next.Purpose = "all"
	if validModelSave(next) {
		t.Fatal("unknown purpose accepted")
	}
	next = in
	next.Model = "model\nheader"
	if validModelSave(next) {
		t.Fatal("model newline accepted")
	}
}
func TestPersonalEmbeddingCompatibility(t *testing.T) {
	m := PersonalModel{Purpose: "embedding", Endpoint: "https://openrouter.ai/api/v1", Model: "qwen/qwen3-embedding-8b", Dimensions: 4096}
	if !CompatiblePersonalEmbedding(m) {
		t.Fatal("same vector space rejected")
	}
	for _, f := range []func(*PersonalModel){func(v *PersonalModel) { v.Endpoint = "https://other.example/v1" }, func(v *PersonalModel) { v.Model = "another-model" }, func(v *PersonalModel) { v.Dimensions = 1024 }} {
		n := m
		f(&n)
		if CompatiblePersonalEmbedding(n) {
			t.Fatal("incompatible vector space accepted")
		}
	}
}
