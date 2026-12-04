package assignmentgrading

import (
	"context"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"testing"
)

type routeStore struct {
	visualStore
	dispatch Dispatch
	records  []RouteRecommendation
}

func (s *routeStore) StartGrade(context.Context, assignments.Lease) (Dispatch, error) {
	return s.dispatch, nil
}
func (s *routeStore) RecordGradingRoute(_ context.Context, _ assignments.Lease, r RouteRecommendation) error {
	s.records = append(s.records, r)
	return nil
}
func TestAutomaticDispatchUsesSharedCoverageAndNoDuplicateRendering(t *testing.T) {
	for _, kind := range []string{"text", "image", "missing", "revoked"} {
		t.Run(kind, func(t *testing.T) {
			s := &routeStore{dispatch: Dispatch{Mode: "auto", Files: []assignments.File{{ID: "file", MediaType: "application/pdf", Text: "1+1=2"}}}}
			g := &visualGrader{}
			renders := 0
			ex := Executor{Store: s, Grader: g, Visual: g, Render: func(context.Context, string, []byte) ([]assistant.VisionPage, error) {
				renders++
				if kind == "missing" {
					return nil, nil
				}
				if kind == "revoked" {
					s.denied = true
				}
				return []assistant.VisionPage{{FileID: "file", Page: 1, Geometry: &assistant.PageGeometry{TextOnly: kind == "text"}}}, nil
			}}
			_, err := ex.Execute(context.Background(), assignments.Work{})
			if renders != 1 || len(s.records) != 1 {
				t.Fatal("route not recorded or render repeated", renders, s.records)
			}
			if kind == "revoked" {
				if err == nil || g.sends != 0 {
					t.Fatal("revoked paid send")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if kind == "missing" {
				if g.sends != 0 || s.records[0].Mode != "manual" {
					t.Fatal("missing pages scored")
				}
				return
			}
			if g.sends != 1 || (g.visualSends == 0) != (kind == "text") {
				t.Fatal("route not executed", kind, g)
			}
		})
	}
}
