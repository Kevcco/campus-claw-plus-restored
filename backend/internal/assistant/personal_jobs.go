package assistant

import (
	"context"
	"database/sql"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

// BindPersonalJob is called inside the existing job-creation transaction.
// A zero version deliberately freezes platform use for that job.
func BindPersonalJob(ctx context.Context, tx *sql.Tx, kind, job, owner string, purposes []string) error {
	for _, purpose := range purposes {
		var version int
		var m PersonalModel
		m.Purpose = purpose
		e := tx.QueryRowContext(ctx, `SELECT version,endpoint,model,dimensions FROM personal_model_configs WHERE user_id=? AND purpose=? AND enabled FOR SHARE`, owner, purpose).Scan(&version, &m.Endpoint, &m.Model, &m.Dimensions)
		if e != nil && e != sql.ErrNoRows {
			return e
		}
		if version > 0 && purpose == "embedding" && !CompatiblePersonalEmbedding(m) {
			return identity.ErrConflict
		}
		if _, e = tx.ExecContext(ctx, `INSERT INTO personal_model_job_bindings(job_kind,job_id,user_id,purpose,config_version) VALUES(?,?,?,?,?)`, kind, job, owner, purpose, version); e != nil {
			return e
		}
	}
	return nil
}
func LoadPersonalJob(ctx context.Context, tx *sql.Tx, kind, job, owner string, purposes []string) (map[string]int, error) {
	result := map[string]int{}
	for _, purpose := range purposes {
		var boundOwner string
		var version int
		e := tx.QueryRowContext(ctx, `SELECT user_id,config_version FROM personal_model_job_bindings WHERE job_kind=? AND job_id=? AND purpose=?`, kind, job, purpose).Scan(&boundOwner, &version)
		if e == sql.ErrNoRows {
			result[purpose] = 0
			continue
		} // Pre-installation jobs retain platform routing.
		if e != nil {
			return nil, e
		}
		if owner != boundOwner {
			return nil, identity.ErrConflict
		}
		result[purpose] = version
	}
	return result, nil
}
