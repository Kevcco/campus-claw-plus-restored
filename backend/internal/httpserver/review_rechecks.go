package httpserver

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

func (h *assistantHTTP) rechecksAPI(ctx context.Context, r *http.Request, p identity.Principal, parts []string, before string) (any, error) {
	if p.Role != "student" {
		return nil, identity.ErrForbidden
	}
	s := &mysqlstore.Store{DB: h.workspace.Store.DB}
	var v mysqlstore.Recheck
	var sources []string
	var started bool
	var e error
	phase, purpose, attempt := "generating", "review-recheck-question", ""
	if len(parts) == 5 && parts[1] == "from" && materials.ValidID(parts[2]) && materials.ValidID(parts[4]) {
		var publication uint64
		publication, e = strconv.ParseUint(parts[3], 10, 53)
		if e != nil || publication < 2 || strconv.FormatUint(publication, 10) != parts[3] {
			return nil, identity.ErrInvalid
		}
		if r.Method == "GET" {
			return s.Rechecks(ctx, p, parts[2], publication, parts[4], before)
		}
		if r.Method != "POST" || r.URL.RawQuery != "" {
			return nil, identity.ErrNotFound
		}
		var in struct {
			Request string `json:"request_id"`
		}
		if e = workspaceBody(r, &in); e != nil {
			return nil, e
		}
		v, sources, started, e = s.BeginRecheck(ctx, p, parts[2], publication, parts[4], in.Request)
		attempt = v.GenerationAttempt
	} else if len(parts) == 2 && materials.ValidID(parts[1]) && r.Method == "GET" && r.URL.RawQuery == "" {
		return s.Recheck(ctx, p, parts[1])
	} else if len(parts) == 3 && materials.ValidID(parts[1]) && parts[2] == "submit" && r.Method == "POST" && r.URL.RawQuery == "" {
		var in mysqlstore.RecheckSubmit
		if e = workspaceBody(r, &in); e != nil {
			return nil, e
		}
		v, started, e = s.BeginRecheckAnswer(ctx, p, parts[1], in)
		phase, purpose, attempt = "assessing", "review-recheck-assess", v.AssessmentAttempt
		raw, _ := json.Marshal(map[string]string{"question": v.Question, "reference": v.HiddenReference, "rule": v.HiddenRule, "answer": v.Answer})
		sources = []string{string(raw)}
	} else {
		return nil, identity.ErrNotFound
	}
	if e != nil || !started {
		return v, e
	}
	state := "unknown"
	defer func() {
		if state != "ready" {
			cleanup, stop := context.WithTimeout(context.Background(), 4*time.Second)
			defer stop()
			_ = s.FailRecheck(cleanup, v.ID, attempt, phase, state)
		}
	}()
	if h.model == nil {
		return nil, identity.ErrUnavailable
	}
	call, stop := context.WithTimeout(identity.WithModelPrincipal(ctx, p), 40*time.Second)
	defer stop()
	stream, e := h.model.Open(call, assistant.Input{Attempt: attempt, Purpose: purpose, Question: "根据服务端提供的数据完成本次复测步骤。", Sources: sources})
	if e != nil {
		return nil, e
	}
	defer stream.Close()
	var text strings.Builder
	for {
		event, e := stream.Next(call)
		if e != nil {
			return nil, e
		}
		if event.Kind == "token" {
			if text.Len()+len(event.Text) > 64000 {
				return nil, identity.ErrUnavailable
			}
			text.WriteString(event.Text)
			continue
		}
		if event.Kind != "done" {
			return nil, identity.ErrUnavailable
		}
		state = "failed"
		var out mysqlstore.Recheck
		if phase == "generating" {
			var q mysqlstore.RecheckQuestion
			if strictjson.Decode([]byte(text.String()), &q) != nil || !q.Valid() {
				return nil, identity.ErrUnavailable
			}
			out, e = s.FinishRecheckQuestion(ctx, p, v, q)
		} else {
			var assessment mysqlstore.RecheckAssessment
			if strictjson.Decode([]byte(text.String()), &assessment) != nil || !assessment.Valid(v.Answer) {
				return nil, identity.ErrUnavailable
			}
			out, e = s.FinishRecheckAssessment(ctx, p, v, assessment)
		}
		if e == nil {
			state = "ready"
		}
		return out, e
	}
}
