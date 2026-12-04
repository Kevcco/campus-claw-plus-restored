package httpserver

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"log/slog"
	"net/http"
	"strings"
	"time"
)

// PublicAuditList is mounted only by the explicit local public-audit assembly.
func PublicAuditList(log *slog.Logger, auth *identity.Service, db *sql.DB, next http.Handler) http.Handler {
	endpoint := Observe(log, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		if r.Method != "GET" {
			w.Header().Set("Allow", "GET")
			w.WriteHeader(405)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
		defer cancel()
		var bearer string
		if h := r.Header.Values("Authorization"); len(h) == 1 && strings.HasPrefix(h[0], "Bearer ") {
			bearer = strings.TrimPrefix(h[0], "Bearer ")
		}
		p, err := auth.Me(ctx, bearer)
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		if p.Role != "teacher" {
			writeIdentityError(w, identity.ErrForbidden)
			return
		}
		if err = emptyMaterialBody(r); err != nil {
			writeIdentityError(w, err)
			return
		}
		q, err := queryValues(r, "page", "page_size")
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		page, err := integerQuery(q, "page", 1, 2147483647)
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		size, err := integerQuery(q, "page_size", 20, 50)
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		out, err := auditPage(ctx, db, p.ClassID, page, size)
		if err != nil {
			writeIdentityError(w, identity.ErrUnavailable)
			return
		}
		json.NewEncoder(w).Encode(out)
	}))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/audits" {
			endpoint.ServeHTTP(w, r)
		} else {
			next.ServeHTTP(w, r)
		}
	})
}
func auditPage(ctx context.Context, db *sql.DB, class string, page, size int) (map[string]any, error) {
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var total int
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM delivery_audit WHERE class_id=?", class).Scan(&total); err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, "SELECT audit_id,request_id,actor_id,action,object_type,object_id,result,duration_ms,created_at FROM delivery_audit WHERE class_id=? ORDER BY audit_id DESC LIMIT ? OFFSET ?", class, size, (int64(page)-1)*int64(size))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var id, rid, action, obj, result string
		var actor, objectID *string
		var duration int64
		var created time.Time
		if err = rows.Scan(&id, &rid, &actor, &action, &obj, &objectID, &result, &duration, &created); err != nil {
			return nil, err
		}
		items = append(items, map[string]any{"audit_id": id, "request_id": rid, "actor_id": actor, "class_id": class, "action": action, "object_type": obj, "object_id": objectID, "result": result, "duration_ms": duration, "created_at": created.UTC().Format("2006-01-02T15:04:05.000Z"), "skill_id": nil, "skill_version": nil, "usage": nil})
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	return map[string]any{"items": items, "page": page, "page_size": size, "total": total}, tx.Commit()
}
