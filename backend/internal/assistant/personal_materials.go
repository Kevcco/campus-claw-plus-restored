package assistant

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"strconv"

	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

type PersonalMaterial struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Text string `json:"text,omitempty"`
}

type PersonalMaterialPage struct {
	Items      []PersonalMaterial `json:"items"`
	NextBefore string             `json:"next_before,omitempty"`
}

func (s Store) SavePersonalMaterial(ctx context.Context, p identity.Principal, name, body string) (PersonalMaterial, error) {
	// A retry of the same file by its owner returns the original ID. A revised
	// note gets a new ID, so earlier conversations still refer to the same text.
	digest := sha256.Sum256([]byte(name + "\x00" + body))
	args := append([]any{p.UserID, p.ClassID, name, body, digest[:]}, scope(p)[2:]...)
	result, err := s.DB.ExecContext(ctx, `INSERT INTO assistant_personal_materials(user_id,class_id,name,body,upload_digest)
		SELECT ?,?,?,?,? WHERE `+active+` ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)`, args...)
	if err != nil {
		return PersonalMaterial{}, err
	}
	id, err := result.LastInsertId()
	if err != nil {
		return PersonalMaterial{}, err
	}
	if id == 0 {
		return PersonalMaterial{}, identity.ErrForbidden
	}
	return PersonalMaterial{ID: strconv.FormatInt(id, 10), Name: name}, nil
}

func (s Store) PersonalMaterials(ctx context.Context, p identity.Principal, before string) (PersonalMaterialPage, error) {
	const pageSize = 20
	page := PersonalMaterialPage{Items: []PersonalMaterial{}}
	args := append(scope(p), before, before, pageSize+1)
	rows, err := s.DB.QueryContext(ctx, `SELECT id,name FROM assistant_personal_materials
		WHERE user_id=? AND class_id=? AND `+active+` AND (?='0' OR id<?) ORDER BY id DESC LIMIT ?`, args...)
	if err != nil {
		return page, err
	}
	defer rows.Close()
	for rows.Next() {
		if len(page.Items) == pageSize {
			page.NextBefore = page.Items[pageSize-1].ID
			break
		}
		var item PersonalMaterial
		if err := rows.Scan(&item.ID, &item.Name); err != nil {
			return page, err
		}
		page.Items = append(page.Items, item)
	}
	return page, rows.Err()
}

func (s Store) PersonalMaterial(ctx context.Context, p identity.Principal, id string) (PersonalMaterial, error) {
	return personalMaterial(ctx, s.DB, p, id)
}

type personalMaterialReader interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func personalMaterial(ctx context.Context, q personalMaterialReader, p identity.Principal, id string) (PersonalMaterial, error) {
	var item PersonalMaterial
	err := q.QueryRowContext(ctx, `SELECT id,name,body FROM assistant_personal_materials
		WHERE id=? AND user_id=? AND class_id=? AND `+active, access(p, id)...).Scan(&item.ID, &item.Name, &item.Text)
	return item, readError(err)
}
