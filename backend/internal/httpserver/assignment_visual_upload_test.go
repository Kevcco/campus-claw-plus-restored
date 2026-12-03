package httpserver

import (
	"context"
	"errors"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/documentparser"
	"testing"
)

func TestAssignmentEmptyPDFNeedsIndependentBoundedValidation(t *testing.T) {
	for _, kind := range []string{"blank", "broken", "encrypted", "resource_limit", "no-renderer", "renderer-rejects", "no-pages", "too-many-pages"} {
		t.Run(kind, func(t *testing.T) {
			calls := 0
			ws := Workspace{Parse: func(context.Context, string, []byte) documentparser.Result {
				reason := "unsupported_content"
				if kind == "broken" {
					reason = "corrupt"
				}
				if kind == "encrypted" || kind == "resource_limit" {
					reason = kind
				}
				return documentparser.Result{Status: "failed", FailureReason: reason}
			}, VisualRender: func(context.Context, string, []byte) ([]assistant.VisionPage, error) {
				calls++
				if kind == "renderer-rejects" {
					return nil, errors.New("invalid")
				}
				n := 1
				if kind == "no-pages" {
					n = 0
				}
				if kind == "too-many-pages" {
					n = 13
				}
				return make([]assistant.VisionPage, n), nil
			}}
			if kind == "no-renderer" {
				ws.VisualRender = nil
			}
			text, err := ws.extractAssignmentFile(context.Background(), "answer.pdf", []byte("%PDF-test-fixture"))
			if kind == "blank" {
				if err != nil || text != "" || calls != 1 {
					t.Fatal("valid blank PDF not preserved", err)
				}
			} else if err == nil {
				t.Fatal("invalid PDF admitted")
			}
			if (kind == "broken" || kind == "encrypted" || kind == "resource_limit") && calls != 0 {
				t.Fatal("parser rejection bypassed")
			}
		})
	}
}
