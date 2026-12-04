// Package assignmentgrading binds the existing assignment worker to the
// teaching skill after the repository authorizes a durable dispatch.
package assignmentgrading

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
	"github.com/zwh9616/campus-claw-plus/backend/internal/teachingskills"
)

var ErrDispatchStarted = errors.New("grading dispatch already recorded")

const ManualReviewReceipt = `{"kind":"attachment_review","version":1}`

type Dispatch struct {
 ModelOwner string
 ModelVersions map[string]int
	ManualReview bool
	AttemptID    string
	ClassID      string
	Snapshot     teachingskills.GradingSnapshot
	Mode         string
	Files        []assignments.File
}

type DispatchStore interface {
	StartGrade(context.Context, assignments.Lease) (Dispatch, error)
}

type Grader interface {
	GradeTask(context.Context, string, string, teachingskills.GradingSnapshot) (teachingskills.GradeResult, error)
}

type Executor struct {
	Store  DispatchStore
	Grader Grader
	Visual interface {
		GradeVisualTask(context.Context, string, string, teachingskills.GradingSnapshot, []assistant.VisionPage) (*teachingskills.GradeResult, teachingskills.VisualReport, error)
	}
	Render func(context.Context, string, []byte) ([]assistant.VisionPage, error)
}

func (e Executor) Execute(ctx context.Context, work assignments.Work) ([]byte, error) {
	if e.Store == nil || e.Grader == nil {
		return nil, identity.ErrUnavailable
	}
	dispatch, err := e.Store.StartGrade(ctx, work.Lease)
	if err != nil {
		if errors.Is(err, identity.ErrUnavailable) || errors.Is(err, identity.ErrTimeout) {
			return nil, fmt.Errorf("%w: grading dispatch unavailable", assignments.ErrRetryable)
		}
		return nil, err
	}
	if dispatch.ModelVersions!=nil {ctx=identity.WithModelJob(ctx,dispatch.ModelOwner,dispatch.ClassID,dispatch.ModelVersions)}
	if dispatch.Mode == "auto" {
		cached := map[string][]assistant.VisionPage{}
		nativeRender := e.Render
		render := func(ctx context.Context, id string, data []byte) ([]assistant.VisionPage, error) {
			if p, ok := cached[id]; ok {
				return p, nil
			}
			if nativeRender == nil {
				return nil, identity.ErrUnavailable
			}
			p, err := nativeRender(ctx, id, data)
			if err == nil {
				cached[id] = p
			}
			return p, err
		}
		route := RecommendRoute(ctx, dispatch.Snapshot.Answer, dispatch.Files, render)
		if store, ok := e.Store.(interface {
			RecordGradingRoute(context.Context, assignments.Lease, RouteRecommendation) error
		}); ok {
			if err := store.RecordGradingRoute(ctx, work.Lease, route); err != nil {
				return nil, err
			}
		}
		guard, ok := e.Store.(interface {
			AuthorizeVisualSend(context.Context, assignments.Lease) error
		})
		if !ok {
			return nil, identity.ErrUnavailable
		}
		if err := guard.AuthorizeVisualSend(ctx, work.Lease); err != nil {
			return nil, err
		}
		if route.Mode == "manual" {
			return teachingskills.EncodeVisualReceipt(nil, teachingskills.VisualReport{Model: "qwen3-vl-plus", Mode: "vision", Status: "manual_review", Reason: route.Reason, Pages: []teachingskills.VisualPageRef{}, Evidence: []teachingskills.VisualEvidence{}})
		}
		dispatch.Mode = route.Mode
		e.Render = render
	}
	if (dispatch.Mode == "vision" || dispatch.Mode == "auto") && len(dispatch.Files) > 0 {
		return e.visual(ctx, work.Lease, dispatch)
	}
	if dispatch.ManualReview {
		return []byte(ManualReviewReceipt), nil
	}
	result, err := e.Grader.GradeTask(ctx, dispatch.ClassID, dispatch.AttemptID, dispatch.Snapshot)
	if err != nil {
		// Once the dispatch is recorded the executor cannot prove that a
		// failed request never reached the provider. Do not request a retry.
		return nil, identity.ErrUnavailable
	}
	return json.Marshal(result)
}

func (e Executor) visual(parent context.Context, lease assignments.Lease, d Dispatch) ([]byte, error) {
	ctx, cancel := context.WithTimeout(parent, 60*time.Second)
	defer cancel()
	report := teachingskills.VisualReport{Model: "qwen3-vl-plus", Mode: "vision", Status: "manual_review", Reason: "附件无法完整生成页图，请教师查看原件。", Pages: []teachingskills.VisualPageRef{}, Evidence: []teachingskills.VisualEvidence{}}
	if e.Visual == nil || e.Render == nil {
		return teachingskills.EncodeVisualReceipt(nil, report)
	}
	pages := []assistant.VisionPage{}
	for _, file := range d.Files {
		if file.MediaType != "application/pdf" && file.MediaType != "image/png" && file.MediaType != "image/jpeg" {
			continue
		}
		rendered, err := e.Render(ctx, file.ID, file.Data)
		if err != nil || len(pages)+len(rendered) > 12 {
			return teachingskills.EncodeVisualReceipt(nil, report)
		}
		pages = append(pages, rendered...)
	}
	if len(pages) == 0 {
		if d.ManualReview {
			return []byte(ManualReviewReceipt), nil
		}
		result, err := e.Grader.GradeTask(ctx, d.ClassID, d.AttemptID, d.Snapshot)
		if err != nil {
			return nil, err
		}
		return json.Marshal(result)
	}
	guard, ok := e.Store.(interface {
		AuthorizeVisualSend(context.Context, assignments.Lease) error
	})
	if !ok {
		return nil, identity.ErrUnavailable
	}
	if err := guard.AuthorizeVisualSend(ctx, lease); err != nil {
		return nil, err
	}
	// Keep the legacy private entry point compatible; Execute resolves all new
	// automatic dispatches with RecommendRoute before reaching this helper.
	textOnly := d.Mode == "auto" && !d.ManualReview
	for _, page := range pages {
		textOnly = textOnly && page.Geometry != nil && page.Geometry.TextOnly
	}
	if textOnly {
		grade, err := e.Grader.GradeTask(ctx, d.ClassID, d.AttemptID, d.Snapshot)
		if err != nil {
			return nil, err
		}
		return json.Marshal(grade)
	}
	grade, report, err := e.Visual.GradeVisualTask(ctx, d.ClassID, d.AttemptID, d.Snapshot, pages)
	if err != nil {
		report.Status = "manual_review"
		report.Reason = "本次视觉批改未得到完整可核验的建议，请教师查看原件。"
		grade = nil
	}
	return teachingskills.EncodeVisualReceipt(grade, report)
}

type RubricInput struct {
	AssignmentVersion uint64                     `json:"assignment_version"`
	Criteria          []teachingskills.Criterion `json:"criteria"`
}

type RubricView struct {
	AssignmentVersion uint64                     `json:"assignment_version"`
	RubricVersion     uint64                     `json:"rubric_version"`
	Criteria          []teachingskills.Criterion `json:"criteria"`
}

func ParseRubric(raw []byte) (RubricInput, error) {
	var wire struct {
		AssignmentVersion uint64 `json:"assignment_version"`
		Criteria          []struct {
			ID          string `json:"criterion_id"`
			MaxScore    *int   `json:"max_score"`
			Description string `json:"description"`
		} `json:"criteria"`
	}
	if err := strictjson.Decode(raw, &wire); err != nil {
		return RubricInput{}, identity.ErrInvalid
	}
	if len(wire.Criteria) < 1 || len(wire.Criteria) > 8 {
		return RubricInput{}, identity.ErrInvalid
	}
	out := RubricInput{AssignmentVersion: wire.AssignmentVersion, Criteria: make([]teachingskills.Criterion, 0, len(wire.Criteria))}
	for _, row := range wire.Criteria {
		if row.MaxScore == nil {
			return RubricInput{}, identity.ErrInvalid
		}
		out.Criteria = append(out.Criteria, teachingskills.Criterion{ID: row.ID, MaxScore: *row.MaxScore, Description: row.Description})
	}
	if !out.Valid() {
		return RubricInput{}, identity.ErrInvalid
	}
	return out, nil
}

func ParseRubricUpdate(raw []byte) (RubricInput, uint64, error) {
	var wire struct {
		AssignmentVersion uint64          `json:"assignment_version"`
		ExpectedVersion   uint64          `json:"expected_rubric_version"`
		Criteria          json.RawMessage `json:"criteria"`
	}
	if strictjson.Decode(raw, &wire) != nil || wire.ExpectedVersion < 1 || wire.ExpectedVersion >= 9007199254740991 {
		return RubricInput{}, 0, identity.ErrInvalid
	}
	body, err := json.Marshal(struct {
		AssignmentVersion uint64          `json:"assignment_version"`
		Criteria          json.RawMessage `json:"criteria"`
	}{wire.AssignmentVersion, wire.Criteria})
	if err != nil {
		return RubricInput{}, 0, identity.ErrInvalid
	}
	input, err := ParseRubric(body)
	return input, wire.ExpectedVersion, err
}

func (r RubricInput) Valid() bool {
	if r.AssignmentVersion < 1 || len(r.Criteria) < 1 || len(r.Criteria) > 8 {
		return false
	}
	seen := make(map[string]bool, len(r.Criteria))
	total := 0
	for _, row := range r.Criteria {
		if !assignments.ValidID(row.ID) || seen[row.ID] || row.MaxScore < 0 || row.MaxScore > 100000 ||
			!assignments.Text(row.Description, 300) {
			return false
		}
		total += row.MaxScore
		seen[row.ID] = true
	}
	return total > 0 && total <= 100000
}
