package externalmcp

import (
	"bytes"
	"testing"
)

func TestEMCCredentialScopeAndTampering(t *testing.T) {
	v, e := NewVault(bytes.Repeat([]byte{7}, 32))
	if e != nil {
		t.Fatal(e)
	}
	c := Credential{Mode: "bearer", Secret: "test-only-credential"}
	sealed, e := v.Seal(c, "user:1/class:2/connection:3")
	if e != nil || bytes.Contains(sealed, []byte(c.Secret)) {
		t.Fatal("not encrypted", e)
	}
	got, e := v.Open(sealed, "user:1/class:2/connection:3")
	if e != nil || got != c {
		t.Fatal(e)
	}
	for _, scope := range []string{"user:2/class:2/connection:3", "user:1/class:3/connection:3", "user:1/class:2/connection:4"} {
		if _, e = v.Open(sealed, scope); e == nil {
			t.Fatal("scope copied")
		}
	}
	sealed[len(sealed)-1] ^= 1
	if _, e = v.Open(sealed, "user:1/class:2/connection:3"); e == nil {
		t.Fatal("tamper accepted")
	}
	if _, e = NewVault([]byte("short")); e == nil {
		t.Fatal("short key accepted")
	}
}
