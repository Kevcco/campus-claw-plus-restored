package httpserver_test

import (
	"context"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"testing"
)

// VI-02: the real SQL guard must see changes made after a task was dispatched.
func testVisualSendAuthority(t *testing.T, ctx context.Context, repo *mysqlstore.Store, lease assignments.Lease) {
	t.Helper()
	if err := repo.AuthorizeVisualSend(ctx, lease); err != nil {
		t.Fatal("valid dispatched task rejected", err)
	}
	mutations := []struct{ name, disable, restore string }{
		{"student membership", "UPDATE class_memberships SET active=0 WHERE user_id=1 AND class_id=1", "UPDATE class_memberships SET active=1 WHERE user_id=1 AND class_id=1"},
		{"teacher membership", "UPDATE class_memberships SET active=0 WHERE user_id=2 AND class_id=1", "UPDATE class_memberships SET active=1 WHERE user_id=2 AND class_id=1"},
		{"disabled student", "UPDATE users SET enabled=0 WHERE id=1", "UPDATE users SET enabled=1 WHERE id=1"},
		{"inactive class", "UPDATE classes SET active=0 WHERE id=1", "UPDATE classes SET active=1 WHERE id=1"},
		{"cancelled task", "UPDATE tasks SET cancel_requested=1 WHERE id=" + lease.TaskID, "UPDATE tasks SET cancel_requested=0 WHERE id=" + lease.TaskID},
	}
	for _, m := range mutations {
		t.Run(m.name, func(t *testing.T) {
			if _, err := repo.DB.ExecContext(ctx, m.disable); err != nil {
				t.Fatal(err)
			}
			defer func() {
				if _, err := repo.DB.ExecContext(ctx, m.restore); err != nil {
					t.Fatal(err)
				}
			}()
			if repo.AuthorizeVisualSend(ctx, lease) == nil {
				t.Fatal("revoked authority reached send boundary")
			}
		})
		if err := repo.AuthorizeVisualSend(ctx, lease); err != nil {
			t.Fatal("restored authority not recognized", err)
		}
	}
	stale := lease
	stale.Epoch++
	if repo.AuthorizeVisualSend(ctx, stale) == nil {
		t.Fatal("stale execution epoch authorized")
	}
}
