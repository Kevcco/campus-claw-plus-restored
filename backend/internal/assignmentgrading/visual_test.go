package assignmentgrading

import (
	"context"
	"errors"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/teachingskills"
	"testing"
)

type visualStore struct {
	denied bool
	guards int
}

func (s *visualStore) StartGrade(context.Context, assignments.Lease) (Dispatch, error) {
	return Dispatch{}, nil
}
func (s *visualStore) AuthorizeVisualSend(context.Context, assignments.Lease) error {
	s.guards++
	if s.denied {
		return identity.ErrForbidden
	}
	return nil
}

type visualGrader struct {
	sends       int
	visualSends int
}

func (g *visualGrader) GradeTask(context.Context, string, string, teachingskills.GradingSnapshot) (teachingskills.GradeResult, error) {
	g.sends++
	return teachingskills.GradeResult{}, nil
}
func (g *visualGrader) GradeVisualTask(context.Context, string, string, teachingskills.GradingSnapshot, []assistant.VisionPage) (*teachingskills.GradeResult, teachingskills.VisualReport, error) {
	g.sends++
	g.visualSends++
	return nil, teachingskills.VisualReport{Status: "manual_review"}, nil
}

func TestAutoUsesTextOnlyWhenEveryPageIsTextAndComplete(t *testing.T) {
	for _, kind := range []string{"plain-text", "mixed-page", "missing-geometry", "unreadable"} {
		t.Run(kind, func(t *testing.T) {
			store := &visualStore{}
			grader := &visualGrader{}
			ex := Executor{Store: store, Grader: grader, Visual: grader, Render: func(context.Context, string, []byte) ([]assistant.VisionPage, error) {
				pages := []assistant.VisionPage{{Page: 1, Geometry: &assistant.PageGeometry{TextOnly: true}}, {Page: 2, Geometry: &assistant.PageGeometry{TextOnly: true}}}
				if kind == "mixed-page" {
					pages[1].Geometry.TextOnly = false
				}
				if kind == "missing-geometry" {
					pages[1].Geometry = nil
				}
				return pages, nil
			}}
			_, err := ex.visual(context.Background(), assignments.Lease{}, Dispatch{Mode: "auto", ManualReview: kind == "unreadable", Files: []assignments.File{{MediaType: "application/pdf"}}})
			if err != nil || grader.sends != 1 || store.guards != 1 {
				t.Fatal("lost authority or dispatch", err)
			}
			if (grader.visualSends == 0) != (kind == "plain-text") {
				t.Fatal("auto omitted graphical or unreadable page")
			}
		})
	}
}
func TestVisualRevocationAndPageFailureBeforePaidSend(t *testing.T) {
	for _, kind := range []string{"revoked", "render-failed", "too-many-pages", "allowed"} {
		t.Run(kind, func(t *testing.T) {
			store := &visualStore{}
			grader := &visualGrader{}
			ex := Executor{Store: store, Grader: grader, Visual: grader, Render: func(context.Context, string, []byte) ([]assistant.VisionPage, error) {
				if kind == "revoked" {
					store.denied = true
				}
				if kind == "render-failed" {
					return nil, errors.New("corrupt")
				}
				if kind == "too-many-pages" {
					return make([]assistant.VisionPage, 13), nil
				}
				return []assistant.VisionPage{{Page: 1}}, nil
			}}
			_, err := ex.visual(context.Background(), assignments.Lease{}, Dispatch{Files: []assignments.File{{ID: "owned", MediaType: "image/png", Data: []byte("original")}}})
			if kind == "allowed" {
				if err != nil || grader.sends != 1 || store.guards != 1 {
					t.Fatal("authorized send lost")
				}
			} else if grader.sends != 0 {
				t.Fatal("unapproved paid send")
			}
			if kind == "revoked" && !errors.Is(err, identity.ErrForbidden) {
				t.Fatal("revocation ignored")
			}
		})
	}
}
