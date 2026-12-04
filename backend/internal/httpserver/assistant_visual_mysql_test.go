package httpserver_test

import (
	"bytes"
	"context"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"testing"
)

func testAssistantVisualOriginalIsolation(t *testing.T, store assistant.Store, auth assistantAuthFixture) {
	ctx := context.Background()
	repo := &mysqlstore.Store{DB: store.DB}
	if err := repo.InstallAssignmentGrading(ctx); err != nil {
		t.Fatal(err)
	}
	if err := repo.InstallVisualGrading(ctx); err != nil {
		t.Fatal(err)
	}
	p := auth["peer"]
	id, err := store.Create(ctx, p)
	if err != nil {
		t.Fatal(err)
	}
	original := []byte("private original fixture; upload validation is tested separately")
	if err = store.AttachOriginal(ctx, p, id, "answer.png", "", original); err != nil {
		t.Fatal(err)
	}
	check := func() {
		t.Helper()
		files, e := store.VisualOriginals(ctx, p, id)
		if e != nil || len(files) != 1 || !bytes.Equal(files[0].Data, original) || len(files[0].ID) != 32 {
			t.Fatal("original mismatch", e)
		}
	}
	check()
	for _, role := range []string{"owner", "outsider", "class-teacher", "file-peer"} {
		if files, e := store.VisualOriginals(ctx, auth[role], id); e == nil || len(files) > 0 {
			t.Fatal("foreign visual original leaked", role)
		}
	}
	mutations := []struct{ name, deny, restore string }{
		{"switched class", "UPDATE sessions SET class_id=2 WHERE id=?", "UPDATE sessions SET class_id=1 WHERE id=?"},
		{"revoked session", "UPDATE sessions SET revoked=1 WHERE id=?", "UPDATE sessions SET revoked=0 WHERE id=?"},
		{"expired session", "UPDATE sessions SET refresh_expires=UTC_TIMESTAMP(3)-INTERVAL 1 SECOND WHERE id=?", "UPDATE sessions SET refresh_expires=UTC_TIMESTAMP(3)+INTERVAL 1 HOUR WHERE id=?"},
	}
	for _, m := range mutations {
		t.Run(m.name, func(t *testing.T) {
			if _, e := store.DB.ExecContext(ctx, m.deny, p.SessionID); e != nil {
				t.Fatal(e)
			}
			defer func() {
				if _, e := store.DB.ExecContext(ctx, m.restore, p.SessionID); e != nil {
					t.Fatal(e)
				}
			}()
			if files, e := store.VisualOriginals(ctx, p, id); e == nil || len(files) > 0 {
				t.Fatal("revoked visual read succeeded")
			}
			if store.AttachOriginal(ctx, p, id, "forbidden.png", "", original) == nil {
				t.Fatal("revoked original write succeeded")
			}
		})
		check()
	}
}
