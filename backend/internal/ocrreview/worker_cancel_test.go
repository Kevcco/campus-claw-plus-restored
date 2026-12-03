package ocrreview

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestRootCancellationWaitsForRecognitionCleanup(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	entered, release, finished := make(chan struct{}), make(chan struct{}), make(chan struct{})
	done := make(chan error, 1)
	go func() {
		done <- (&Store{}).executeOCR(ctx, Work{}, func(callCtx context.Context, _ []byte) ([]byte, string) {
			close(entered)
			<-callCtx.Done()
			<-release
			close(finished)
			return nil, "worker_interrupted"
		}, time.Hour)
	}()
	<-entered
	cancel()
	select {
	case <-done:
		close(release)
		t.Fatal("worker returned before the active recognizer cleaned up")
	case <-time.After(50 * time.Millisecond):
	}
	close(release)
	select {
	case e := <-done:
		if !errors.Is(e, context.Canceled) {
			t.Fatal("wrong cancellation outcome", e)
		}
		select {
		case <-finished:
		default:
			t.Fatal("recognizer cleanup still live")
		}
	case <-time.After(time.Second):
		t.Fatal("worker did not stop after recognition cleanup")
	}
}
