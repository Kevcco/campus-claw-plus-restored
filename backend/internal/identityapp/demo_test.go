package identityapp

import (
	"encoding/json"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"testing"
)

func TestDemoConfiguration(t *testing.T) {
	fresh := func() []httpserver.DemoAccount {
		return []httpserver.DemoAccount{
			{Alias: "student", Username: "student", Password: "synthetic-demo-password", Role: "student", ClassID: "1"},
			{Alias: "student-b", Username: "student-b", Password: "synthetic-demo-password", Role: "student", ClassID: "2"},
			{Alias: "teacher", Username: "teacher", Password: "synthetic-demo-password", Role: "teacher", ClassID: "1"},
			{Alias: "teacher-b", Username: "teacher-b", Password: "synthetic-demo-password", Role: "teacher", ClassID: "2"}}
	}
	bytes, _ := json.Marshal(fresh())
	if _, err := parseDemoAccounts(bytes); err != nil {
		t.Fatal(err)
	}
	for _, change := range []func([]httpserver.DemoAccount){func(a []httpserver.DemoAccount) { a[3].Role = "student" }, func(a []httpserver.DemoAccount) { a[1].ClassID = "1" }, func(a []httpserver.DemoAccount) { a[3].ClassID = "1" }, func(a []httpserver.DemoAccount) { a[1].Username = a[0].Username }, func(a []httpserver.DemoAccount) { a[0].Password = "short" }, func(a []httpserver.DemoAccount) { a[2].Alias = "admin" }} {
		a := fresh()
		change(a)
		bytes, _ = json.Marshal(a)
		if _, err := parseDemoAccounts(bytes); err == nil {
			t.Fatal("invalid configuration accepted")
		}
	}
	for _, raw := range []string{`null`, `[]`, `{}`, `[{"alias":"student","alias":"teacher"}]`} {
		if _, err := parseDemoAccounts([]byte(raw)); err == nil {
			t.Fatal("bad JSON accepted")
		}
	}
}
