//go:build semanticmigration

package semanticmigration

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"regexp"
	"strings"
	"testing"

	_ "github.com/go-sql-driver/mysql"
	"github.com/zwh9616/campus-claw-plus/backend/internal/migrations"
)

func connection(t *testing.T, suffix string) (*sql.DB, migrations.Executor) {
	t.Helper()
	name := "semantic_migration_" + suffix
	if !regexp.MustCompile(`^semantic_migration_[a-z0-9_]+$`).MatchString(name) {
		t.Fatal("owned database name")
	}
	pwd := os.Getenv("MYSQL_PWD")
	if pwd == "" {
		t.Fatal("explicit owned MySQL credential required")
	}
	root, err := sql.Open("mysql", "root:"+pwd+"@tcp(127.0.0.1:3306)/?parseTime=true&charset=utf8mb4&timeout=2s&readTimeout=5s&writeTimeout=5s")
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	exec(t, root, "CREATE DATABASE `"+name+"` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin")
	db, err := sql.Open("mysql", "root:"+pwd+"@tcp(127.0.0.1:3306)/"+name+"?parseTime=true&charset=utf8mb4&timeout=2s&readTimeout=5s&writeTimeout=5s")
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(5)
	t.Cleanup(func() { exec(t, db, "DROP DATABASE `"+name+"`"); db.Close() })
	return db, migrations.Executor{DB: db, Database: name}
}
func exec(t *testing.T, db *sql.DB, q string, args ...any) {
	t.Helper()
	if _, err := db.Exec(q, args...); err != nil {
		t.Fatal("owned fixture SQL", err)
	}
}
func seed(t *testing.T, db *sql.DB) {
	t.Helper()
	exec(t, db, "INSERT INTO users(id,username,password_hash,role) VALUES(1,'semantic_migration_teacher','unusable','teacher')")
	exec(t, db, "INSERT INTO classes(id,stable_key,name) VALUES(1,'semantic_migration_class','课程班')")
	exec(t, db, "INSERT INTO documents(id,class_id,created_by,title,format,version,status,original_bytes,original_digest,size_bytes,body,page_count,attempts,created_at,updated_at) VALUES(1,1,1,'原资料','docx',1,'ready',_binary'original',UNHEX(SHA2('original',256)),8,'课😀文',NULL,1,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))")
	exec(t, db, "INSERT INTO document_locations VALUES(1,1,1,1,'docx_paragraph',0,3)")
	exec(t, db, "INSERT INTO document_chunks(id,document_id,class_id,document_version,unit,ordinal,char_start,char_end,quote) VALUES(1,1,1,1,1,1,0,3,'课😀文')")
}
func oldData(t *testing.T, db *sql.DB) {
	t.Helper()
	var body, raw, quote string
	if db.QueryRow("SELECT body,original_bytes FROM documents WHERE id=1").Scan(&body, &raw) != nil || body != "课😀文" || raw != "original" {
		t.Fatal("legacy bytes/body changed")
	}
	if db.QueryRow("SELECT quote FROM document_chunks WHERE id=1").Scan(&quote) != nil || quote != body {
		t.Fatal("persistent legacy citation changed")
	}
}
func dirty9(t *testing.T, db *sql.DB) {
	t.Helper()
	var version int
	var dirty bool
	if db.QueryRow("SELECT version,dirty FROM schema_migrations").Scan(&version, &dirty) != nil || version != 9 || !dirty {
		t.Fatal("dirty9 must remain on refusal/interruption")
	}
}
func tableCount(t *testing.T, db *sql.DB) int {
	t.Helper()
	var n int
	if db.QueryRow("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND LEFT(TABLE_NAME,9)='semantic_'").Scan(&n) != nil {
		t.Fatal("count tables")
	}
	return n
}

func TestSemanticMigration9FreshAndUpgrade(t *testing.T) {
	for _, from := range []int{0, 8} {
		t.Run(fmt.Sprintf("from%d", from), func(t *testing.T) {
			db, e := connection(t, fmt.Sprintf("from%d", from))
			ctx := context.Background()
			if from == 8 {
				if err := e.Up(ctx, 8); err != nil {
					t.Fatal(err)
				}
				seed(t, db)
			}
			if err := e.Up(ctx, 9); err != nil {
				t.Fatal("up9", err)
			}
			if e.Check(ctx, 9) != nil || e.Up(ctx, 9) != nil || e.Check(ctx, 8) == nil || migrations.Target != 9 || tableCount(t, db) != 10 {
				t.Fatal("exact prepared9/default8 boundary")
			}
			var count int
			if db.QueryRow("SELECT COUNT(*) FROM identity_migration_checksums").Scan(&count) != nil || count != 9 {
				t.Fatal("nine immutable history entries")
			}
			if from == 8 {
				oldData(t, db)
			}
		})
	}
}

func TestSemanticMigration9EveryDDLInterruptionAndStrictRepair(t *testing.T) {
	for stop := 0; stop <= 11; stop++ {
		t.Run(fmt.Sprintf("after%d", stop), func(t *testing.T) {
			db, e := connection(t, fmt.Sprintf("step%d", stop))
			ctx := context.Background()
			if e.Up(ctx, 8) != nil {
				t.Fatal("up8")
			}
			seed(t, db)
			if stop == 0 {
				exec(t, db, "UPDATE schema_migrations SET version=9,dirty=1")
			} else {
				e.AfterDDL = func(v, s int) error {
					if v == 9 && s == stop {
						return errors.New("controlled interruption")
					}
					return nil
				}
				if e.Up(ctx, 9) == nil {
					t.Fatal("interrupted migration accepted")
				}
				e.AfterDDL = nil
			}
			dirty9(t, db)
			if e.Check(ctx, 8) == nil || e.Check(ctx, 9) == nil || e.Up(ctx, 9) == nil {
				t.Fatal("ordinary start/migrate accepted dirty9")
			}
			n := tableCount(t, db)
			want := stop - 1
			if want < 0 {
				want = 0
			}
			if n != want {
				t.Fatal("not the actual interrupted prefix", n, want)
			}
			exec(t, db, "ALTER TABLE documents MODIFY title VARCHAR(201) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL")
			if e.Repair(ctx, 9) == nil || tableCount(t, db) != n {
				t.Fatal("base drift repaired or DDL occurred before rejection")
			}
			dirty9(t, db)
			exec(t, db, "ALTER TABLE documents MODIFY title VARCHAR(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL")
			if stop == 1 {
				exec(t, db, "ALTER TABLE document_chunks DROP INDEX uq_semantic_parsed_source, ADD UNIQUE KEY uq_semantic_parsed_source(id,class_id,document_id,document_version)")
				if e.Repair(ctx, 9) == nil || tableCount(t, db) != 0 {
					t.Fatal("changed composite source-key order accepted")
				}
				dirty9(t, db)
				exec(t, db, "ALTER TABLE document_chunks DROP INDEX uq_semantic_parsed_source, ADD UNIQUE KEY uq_semantic_parsed_source(id,document_id,class_id,document_version)")
			}
			if err := e.Repair(ctx, 9); err != nil {
				t.Fatal("explicit exact-prefix repair", err)
			}
			if e.Check(ctx, 9) != nil || e.Repair(ctx, 9) != nil || e.Check(ctx, 8) == nil {
				t.Fatal("repaired exact9")
			}
			oldData(t, db)
		})
	}
}

func TestSemanticMigration9RefusesNonPrefixDriftAndHistory(t *testing.T) {
	db, e := connection(t, "nonprefix")
	ctx := context.Background()
	if e.Up(ctx, 8) != nil {
		t.Fatal("up8")
	}
	seed(t, db)
	e.AfterDDL = func(v, s int) error {
		if v == 9 && s == 2 {
			return errors.New("stop2")
		}
		return nil
	}
	if e.Up(ctx, 9) == nil {
		t.Fatal("interruption")
	}
	e.AfterDDL = nil
	raw, err := os.ReadFile("/fixtures/000009_semantic_index.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	statements := strings.Split(string(raw), ";")
	if len(statements) != 12 {
		t.Fatal("eleven exact frozen DDL")
	}
	exec(t, db, statements[10])
	if e.Repair(ctx, 9) == nil || tableCount(t, db) != 2 {
		t.Fatal("hole in frozen prefix accepted")
	}
	dirty9(t, db)
	exec(t, db, "DROP TABLE semantic_query_quota")
	exec(t, db, "CREATE TABLE semantic_unknown(id INT PRIMARY KEY) ENGINE=InnoDB")
	if e.Repair(ctx, 9) == nil || tableCount(t, db) != 2 {
		t.Fatal("unregistered semantic object accepted")
	}
	dirty9(t, db)
	exec(t, db, "DROP TABLE semantic_unknown")
	exec(t, db, "ALTER TABLE semantic_profiles ALTER CHECK ck_semantic_profile NOT ENFORCED")
	if e.Repair(ctx, 9) == nil || tableCount(t, db) != 1 {
		t.Fatal("unenforced CHECK accepted")
	}
	dirty9(t, db)
	exec(t, db, "ALTER TABLE semantic_profiles ALTER CHECK ck_semantic_profile ENFORCED")
	var old string
	if db.QueryRow("SELECT up_sha256 FROM identity_migration_checksums WHERE version=8").Scan(&old) != nil {
		t.Fatal("old checksum")
	}
	exec(t, db, "UPDATE identity_migration_checksums SET up_sha256=REPEAT('0',64) WHERE version=8")
	if e.Repair(ctx, 9) == nil || tableCount(t, db) != 1 {
		t.Fatal("old checksum drift accepted")
	}
	dirty9(t, db)
	exec(t, db, "UPDATE identity_migration_checksums SET up_sha256=? WHERE version=8", old)
	e.AfterDDL = func(v, s int) error {
		if v == 9 && s == 5 {
			return errors.New("repair interrupted")
		}
		return nil
	}
	if e.Repair(ctx, 9) == nil || tableCount(t, db) != 4 {
		t.Fatal("repair hook not the true global DDL ordinal")
	}
	dirty9(t, db)
	e.AfterDDL = nil
	if err := e.Repair(ctx, 9); err != nil {
		t.Fatal(err)
	}
	oldData(t, db)
	exec(t, db, "UPDATE schema_migrations SET dirty=1")
	exec(t, db, "ALTER TABLE semantic_vector_artifacts ALTER CHECK ck_semantic_vector_size NOT ENFORCED")
	if e.Repair(ctx, 9) == nil {
		t.Fatal("full9 vector check drift accepted")
	}
	dirty9(t, db)
	exec(t, db, "ALTER TABLE semantic_vector_artifacts ALTER CHECK ck_semantic_vector_size ENFORCED")
	if e.Repair(ctx, 9) != nil {
		t.Fatal("restored exact constraint")
	}
	// Even an exact recorded9 checksum cannot justify recreating a missing
	// object: that is post-migration drift, not an interrupted DDL prefix.
	exec(t, db, "DROP TABLE semantic_query_quota")
	exec(t, db, "UPDATE schema_migrations SET dirty=1")
	if e.Repair(ctx, 9) == nil || tableCount(t, db) != 9 {
		t.Fatal("recorded complete9 metadata authorized partial drift repair")
	}
	dirty9(t, db)
	exec(t, db, statements[10])
	if e.Repair(ctx, 9) != nil {
		t.Fatal("operator-restored exact9 refused")
	}
}

func TestSemanticMigration9MetadataWindowAndEmptyReverse(t *testing.T) {
	db, e := connection(t, "empty")
	ctx := context.Background()
	if e.Up(ctx, 8) != nil {
		t.Fatal("up8")
	}
	seed(t, db)
	if e.Up(ctx, 9) != nil {
		t.Fatal("up9")
	}
	exec(t, db, "DELETE FROM identity_migration_checksums WHERE version=9")
	if e.Check(ctx, 9) == nil || e.Up(ctx, 9) == nil {
		t.Fatal("clean metadata without checksum accepted")
	}
	if e.Repair(ctx, 9) != nil || e.Check(ctx, 9) != nil {
		t.Fatal("explicit repair of metadata window")
	}
	exec(t, db, "INSERT INTO semantic_profiles VALUES(UNHEX(REPEAT('a',64)),JSON_OBJECT('fixture',true),4096)")
	if e.DownEmptySemanticForTest(ctx, e.Database) == nil || e.Check(ctx, 9) != nil {
		t.Fatal("nonempty semantic reverse accepted")
	}
	exec(t, db, "DELETE FROM semantic_profiles")
	if e.DownEmptySemanticForTest(ctx, "wrong") == nil {
		t.Fatal("missing explicit database confirmation")
	}
	if e.DownEmptySemanticForTest(ctx, e.Database) != nil || e.Structure(ctx, 8) != nil {
		t.Fatal("empty test reverse")
	}
	dirty9(t, db)
	if e.Check(ctx, 8) == nil || e.Check(ctx, 9) == nil || e.Up(ctx, 9) == nil {
		t.Fatal("test down pretended clean operational rollback")
	}
	oldData(t, db)
}
