package httpserver

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/documentparser"
)

// VI-01: unreadable graphics must not be graded as a readable page header;
// OCR timing out must leave the original-upload context usable for persistence.
func TestAssignmentPDFOCRBudgetPreservesOriginalWithoutPartialText(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Second)
	defer cancel()
	calls := 0
	ws := Workspace{Parse: func(context.Context, string, []byte) documentparser.Result {
		return documentparser.Result{Status: "needs_ocr", Body: "readable header only"}
	}, Recognize: func(ocr context.Context, _ []byte) ([]byte, string) {
		calls++
		deadline, ok := ocr.Deadline()
		if !ok || time.Until(deadline) > 12*time.Second {
			t.Error("OCR can consume the upload persistence budget")
			return nil, "ocr_timeout"
		}
		<-ocr.Done()
		return nil, "ocr_timeout"
	}}
	text, err := ws.extractAssignmentFile(ctx, "scan.pdf", []byte("%PDF-fixture"))
	if err != nil || text != "" || calls != 1 || ctx.Err() != nil {
		t.Fatalf("original lost or partial text promoted: %q %v", text, err)
	}
}

func TestAssignmentPDFParentCancellationIsNotSuccessfulUpload(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	ws := Workspace{Parse: func(context.Context, string, []byte) documentparser.Result {
		return documentparser.Result{Status: "needs_ocr"}
	}, Recognize: func(ocr context.Context, _ []byte) ([]byte, string) {
		cancel()
		<-ocr.Done()
		return nil, "worker_interrupted"
	}}
	_, err := ws.extractAssignmentFile(ctx, "scan.pdf", []byte("%PDF-fixture"))
	if !errors.Is(err, context.Canceled) {
		t.Fatal("cancelled upload accepted", err)
	}
}
