package semantic

import (
	"context"
 "github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"errors"
	"time"
)

var ErrNoBuild = errors.New("no semantic build available")
var ErrBuildLost = errors.New("semantic build lease lost")
var ErrBuildInterrupted = errors.New("semantic build dispatch unresolved")

type BuildWork struct {
 ModelOwner string
 ModelVersions map[string]int
	JobID, ClassID, Version, Owner string
	Epoch                          uint64
	Snapshot                       Snapshot
}

type SourcePlan struct {
	Source    Source
	AttemptID string
	Reused    bool
}

type BuildRepository interface {
	ClaimSemanticBuild(context.Context) (BuildWork, error)
	HeartbeatSemanticBuild(context.Context, BuildWork) error
	PlanSemanticSource(context.Context, BuildWork, string) (SourcePlan, error)
	DispatchSemanticSource(context.Context, BuildWork, SourcePlan) error
	SaveSemanticSource(context.Context, BuildWork, SourcePlan, EmbeddingBatch) error
	CompleteSemanticBuild(context.Context, BuildWork) error
	FailSemanticBuild(context.Context, BuildWork, string) error
}

type Builder struct {
	Repo  BuildRepository
	Model Embeddings
}

// Run is a single supervised worker: no work or a transient SQL failure waits
// one second. A dispatched failure never creates an automatic paid retry.
func (b *Builder) Run(ctx context.Context) {
	for ctx.Err() == nil {
		work, err := b.Repo.ClaimSemanticBuild(ctx)
		if err == nil {
			b.Execute(ctx, work)
			continue
		}
		timer := time.NewTimer(time.Second)
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
		}
	}
}

func (b *Builder) Execute(ctx context.Context, work BuildWork) {
	if work.ModelVersions!=nil {ctx=identity.WithModelJob(ctx,work.ModelOwner,work.ClassID,work.ModelVersions)}
 active, cancel := context.WithCancel(ctx)
	defer cancel()
	heartbeatDone := make(chan struct{})
	stopHeartbeat := make(chan struct{})
	go func() {
		defer close(heartbeatDone)
		timer := time.NewTicker(20 * time.Second)
		defer timer.Stop()
		for {
			select {
			case <-active.Done():
				return
			case <-stopHeartbeat:
				return
			case <-timer.C:
				if b.Repo.HeartbeatSemanticBuild(active, work) != nil {
					cancel()
					return
				}
			}
		}
	}()
	defer func() { close(stopHeartbeat); <-heartbeatDone }()
	process := func() error {
		if cached, ok := b.Repo.(interface {
			ReuseSemanticBuild(context.Context, BuildWork) (bool, error)
		}); ok {
			reused, err := cached.ReuseSemanticBuild(active, work)
			if err != nil {
				return err
			}
			if reused {
				return b.Repo.CompleteSemanticBuild(active, work)
			}
		}
		for _, source := range work.Snapshot.Sources {
			if err := active.Err(); err != nil {
				return err
			}
			plan, err := b.Repo.PlanSemanticSource(active, work, source.Key)
			if err != nil {
				return err
			}
			if plan.Reused {
				continue
			}
			if b.Model == nil {
				return ErrEmbeddingUnavailable
			}
			if err = b.Repo.DispatchSemanticSource(active, work, plan); err != nil {
				return err
			}
			batch, err := b.Model.Embed(active, EmbeddingRequest{AttemptID: plan.AttemptID, ProfileID: ProfileID, Purpose: "document", Inputs: []string{plan.Source.Input()}})
			if err != nil {
				return err
			}
			if err = b.Repo.SaveSemanticSource(active, work, plan, batch); err != nil {
				return err
			}
		}
		return b.Repo.CompleteSemanticBuild(active, work)
	}
	if err := process(); err != nil {
		reason := "internal_failure"
		switch {
		case errors.Is(err, ErrBuildLost):
			return
		case errors.Is(err, ErrBuildInterrupted):
			reason = "worker_interrupted"
		case errors.Is(err, ErrIndexLag):
			reason = "index_changed"
		case errors.Is(err, ErrInvalidSource) || errors.Is(err, ErrInvalidVector):
			reason = "source_invalid"
		case errors.Is(err, context.Canceled):
			reason = "worker_interrupted"
		case errors.Is(err, context.DeadlineExceeded):
			reason = "model_timeout"
		case errors.Is(err, ErrEmbeddingUnavailable):
			reason = "model_unavailable"
		}
		if classified, ok := err.(interface{ BuildFailureReason() string }); ok && ValidFailure(classified.BuildFailureReason()) {
			reason = classified.BuildFailureReason()
		}
		cleanup, cancelCleanup := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancelCleanup()
		_ = b.Repo.FailSemanticBuild(cleanup, work, reason)
	}
}
