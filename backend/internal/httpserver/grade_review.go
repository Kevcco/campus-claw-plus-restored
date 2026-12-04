package httpserver

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"mime"
	"net/http"
	"strconv"
	"strings"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/gradereview"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

type gradeRepository interface {
	GetSubmissionGrade(context.Context, identity.Principal, string) (gradereview.View, error)
	SaveSubmissionReview(context.Context, identity.Principal, string, gradereview.ReviewInput) (gradereview.Review, error)
	PublishSubmissionGrade(context.Context, identity.Principal, string, uint64) (gradereview.Publication, error)
	GetPublicationCorrection(context.Context, identity.Principal, string, uint64, string) (gradereview.CorrectionView, error)
	SavePublicationCorrection(context.Context, identity.Principal, string, uint64, string, string, gradereview.CorrectionInput) (gradereview.Correction, error)
}

type gradeRoute struct {
	kind, submission, publication, criterion string
}

func routeGrade(path string) gradeRoute {
	suffix, ok := strings.CutPrefix(path, "/api/v1/submissions/")
	if !ok {
		return gradeRoute{}
	}
	parts := strings.Split(suffix, "/")
	switch {
	case len(parts) == 2 && parts[1] == "grade":
		return gradeRoute{kind: "grade", submission: parts[0]}
	case len(parts) == 3 && parts[1] == "grade" && parts[2] == "publish":
		return gradeRoute{kind: "publish", submission: parts[0]}
	case len(parts) == 7 && parts[1] == "grade" && parts[2] == "publications" &&
		parts[4] == "mistakes" && parts[6] == "correction":
		return gradeRoute{kind: "correction", submission: parts[0], publication: parts[3], criterion: parts[5]}
	default:
		return gradeRoute{}
	}
}

func GradeReviewHandler(logger *slog.Logger, auth materialAuthenticator, store gradeRepository, origin string, fallback http.Handler) http.Handler {
	h := Observe(logger, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		route := routeGrade(r.URL.Path)
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		if route.kind == "publish" && r.Method != "POST" {
			w.Header().Set("Allow", "POST")
			w.WriteHeader(405)
			return
		}
		if route.kind != "publish" && r.Method != "GET" && r.Method != "PUT" {
			w.Header().Set("Allow", "GET, PUT")
			w.WriteHeader(405)
			return
		}
		bounded, stop := businessRequest(w, r)
		defer stop()
		ctx := bounded.Context()
		var token string
		if values := r.Header.Values("Authorization"); len(values) == 1 && strings.HasPrefix(values[0], "Bearer ") {
			token = strings.TrimPrefix(values[0], "Bearer ")
		}
		p, err := auth.Me(ctx, token)
		if err == nil {
			err = assignments.Readable(p)
		}
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		if r.Method != "GET" {
			if values := r.Header.Values("Origin"); len(values) > 1 || len(values) == 1 && values[0] != origin {
				writeIdentityError(w, identity.ErrForbidden)
				return
			}
		}
		if route.kind == "correction" && p.Role != "student" ||
			route.kind != "correction" && r.Method != "GET" && p.Role != "teacher" {
			writeIdentityError(w, identity.ErrForbidden)
			return
		}
		if r.URL.RawQuery != "" || !assignments.ValidID(route.submission) {
			writeIdentityError(w, identity.ErrInvalid)
			return
		}
		reply, err := gradeResponse(ctx, store, p, route, bounded)
		if errors.Is(err, assignments.ErrIdempotencyConflict) {
			writeIdentityCode(w, 409, "IDEMPOTENCY_CONFLICT", "该请求编号已用于其他订正文")
		} else if err != nil {
			writeIdentityError(w, err)
		} else {
			_ = json.NewEncoder(w).Encode(reply)
		}
	}))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if routeGrade(r.URL.Path).kind == "" {
			fallback.ServeHTTP(w, r)
			return
		}
		h.ServeHTTP(w, r)
	})
}

func gradeResponse(ctx context.Context, store gradeRepository, p identity.Principal, route gradeRoute, r *http.Request) (any, error) {
	var publication uint64
	if route.kind == "correction" {
		var err error
		publication, err = strconv.ParseUint(route.publication, 10, 64)
		if err != nil || publication < 2 || strconv.FormatUint(publication, 10) != route.publication || !assignments.ValidID(route.criterion) {
			return nil, identity.ErrInvalid
		}
	}
	if r.Method == "GET" {
		if r.ContentLength != 0 || len(r.TransferEncoding) > 0 {
			return nil, identity.ErrInvalid
		}
		if route.kind == "correction" {
			return store.GetPublicationCorrection(ctx, p, route.submission, publication, route.criterion)
		}
		return store.GetSubmissionGrade(ctx, p, route.submission)
	}
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" || len(r.Header.Values("Content-Type")) != 1 {
		return nil, identity.ErrInvalid
	}
	raw, err := strictjson.Read(r.Body)
	if err != nil {
		return nil, err
	}
	switch route.kind {
	case "grade":
		input, err := gradereview.ParseReview(raw)
		if err != nil {
			return nil, err
		}
		return store.SaveSubmissionReview(ctx, p, route.submission, input)
	case "publish":
		var input struct {
			Version uint64 `json:"expected_version"`
		}
		if strictjson.Decode(raw, &input) != nil || input.Version < 2 {
			return nil, identity.ErrInvalid
		}
		return store.PublishSubmissionGrade(ctx, p, route.submission, input.Version)
	default:
		keys := r.Header.Values("Idempotency-Key")
		if len(keys) != 1 || !assignments.ValidKey(keys[0]) {
			return nil, identity.ErrInvalid
		}
		input, err := gradereview.ParseCorrection(raw)
		if err != nil {
			return nil, err
		}
		return store.SavePublicationCorrection(ctx, p, route.submission, publication, route.criterion, keys[0], input)
	}
}
