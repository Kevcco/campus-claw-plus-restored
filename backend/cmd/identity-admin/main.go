// identity-admin is an offline stdin-only entry point. No credential arguments.
package main

import (
	"context"
	"fmt"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/migrations"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"os"
	"strconv"
)

func main() { os.Exit(run()) }
func run() int {
	if len(os.Args) < 2 || len(os.Args) > 3 {
		fmt.Fprintln(os.Stderr, "usage: identity-admin migrate|check|initialize|assistant-install|assignment-grading-install|grade-review-install|repair VERSION")
		return 2
	}
	action := os.Args[1]
	if action != "migrate" && action != "check" && action != "initialize" && action != "repair" && action != "assistant-install" && action != "assignment-grading-install" && action != "grade-review-install" && action != "visual-grading-install" && action != "assignment-transcriptions-install" && action != "session-policies-install" {
		return 2
	}
	version := migrations.Target
	if action == "repair" {
		if len(os.Args) != 3 {
			return 2
		}
		n, e := strconv.Atoi(os.Args[2])
		if e != nil || n < 1 || n > migrations.Target {
			return 2
		}
		version = n
	} else if len(os.Args) != 2 {
		return 2
	}
	db, e := mysqlstore.OpenEnvironment(os.LookupEnv, true)
	if e != nil {
		fmt.Fprintln(os.Stderr, "offline configuration invalid")
		return 2
	}
	defer db.Close()
	ctx := context.Background()
	var database string
	if db.QueryRowContext(ctx, "SELECT DATABASE()").Scan(&database) != nil {
		fmt.Fprintln(os.Stderr, "database unavailable")
		return 1
	}
	executor := migrations.Executor{DB: db, Database: database}
	switch action {
	case "session-policies-install":
		e = executor.Check(ctx, migrations.Target)
		if e == nil {
			e = (&mysqlstore.Store{DB: db}).InstallSessionPolicies(ctx)
		}
	case "assignment-transcriptions-install":
		e = executor.Check(ctx, migrations.Target)
		if e == nil {
			e = (&mysqlstore.Store{DB: db}).InstallAssignmentTranscriptions(ctx)
		}
	case "visual-grading-install":
		e = executor.Check(ctx, migrations.Target)
		if e == nil {
			e = (&mysqlstore.Store{DB: db}).InstallVisualGrading(ctx)
		}
	case "migrate":
		e = executor.Up(ctx, migrations.Target)
	case "check":
		e = executor.Check(ctx, migrations.Target)
	case "repair":
		e = executor.Repair(ctx, version)
	case "assistant-install":
		e = executor.Check(ctx, migrations.Target)
		if e == nil {
			e = (assistant.Store{DB: db}).Install(ctx)
			if e == nil {
				e = (&mysqlstore.Store{DB: db}).InstallAssignmentFiles(ctx)
			}
		}
	case "assignment-grading-install":
		e = executor.Check(ctx, migrations.Target)
		if e == nil {
			e = (&mysqlstore.Store{DB: db}).InstallAssignmentGrading(ctx)
		}
	case "grade-review-install":
		e = executor.Check(ctx, migrations.Target)
		store := &mysqlstore.Store{DB: db}
		if e == nil {
			e = store.CheckAssignmentGrading(ctx)
		}
		if e == nil {
			e = store.InstallGradeReview(ctx)
		}
	case "initialize":
		e = executor.Check(ctx, migrations.Target)
		if e == nil {
			seed, parseErr := mysqlstore.ReadSeed(os.Stdin)
			e = parseErr
			if e == nil {
				e = (&mysqlstore.Store{DB: db}).Initialize(ctx, seed, nil)
			}
		}
	}
	if e != nil {
		fmt.Fprintln(os.Stderr, "identity administration failed; inspect migration state before retrying")
		return 1
	}
	fmt.Println("identity administration completed")
	return 0
}
