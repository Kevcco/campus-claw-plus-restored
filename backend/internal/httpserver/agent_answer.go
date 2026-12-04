package httpserver

import (
	"context"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"sync"
	"time"
)

// The final answer is also an actual model phase; opening it is persisted first.
type agentAnswer struct {
	assistant.Stream
	workspace Workspace
	turn      assistant.Turn
	start     time.Time
	once      sync.Once
}

func (s *agentAnswer) finish(state, summary string) {
	s.once.Do(func() { s.workspace.finishStep(s.turn, 19, state, summary, time.Since(s.start)) })
}
func (s *agentAnswer) Next(ctx context.Context) (assistant.Event, error) {
	event, e := s.Stream.Next(ctx)
	if e != nil {
		s.finish("failed", "回答生成中断，已保留实际执行记录")
	}
	if event.Kind == "done" {
		s.finish("completed", "回答已生成")
	}
	return event, e
}
func (s *agentAnswer) Close() error {
	s.finish("interrupted", "回答未完整结束，未自动重发")
	return s.Stream.Close()
}
