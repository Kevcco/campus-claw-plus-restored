package httpserver

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
	"net/http"
	"strings"
	"time"
)

func (h *assistantHTTP) skillTrial(ctx context.Context, r *http.Request, p identity.Principal) (any, error) {
	var in assistant.SkillTrialInput
	raw, err := strictjson.Read(r.Body)
	if err != nil || strictjson.Decode(raw, &in) != nil || !in.Valid() {
		return nil, identity.ErrInvalid
	}
	item, err := h.workspace.Store.SkillVersion(ctx, p, in.SkillID, in.Version)
	if err != nil {
		return nil, err
	}
	profile, err := h.workspace.Store.Profile(ctx, p)
	if err != nil {
		return nil, err
	}
	if !assistant.SkillToolsReady(item, profile.Tools) {
		return nil, identity.ErrUnavailable
	}
	select {
	case h.slots <- struct{}{}:
		defer func() { <-h.slots }()
	default:
		return nil, assistant.ErrCapacity
	}
	out, fresh, err := h.workspace.Store.BeginSkillTrial(ctx, p, in)
	if err != nil || !fresh {
		return out, err
	}
	// One durable send identity; repeat/read-back never sends again, including unknown outcomes.
	attempt := sha256.Sum256([]byte("skill-trial:" + p.UserID + ":" + p.ClassID + ":" + in.ID))
	source, _ := json.Marshal(map[string]any{"personal_prompt": "这是独立技能试用，只回答当前问题，不建立学习记忆。", "skills": []string{assistant.SkillContext(item, 12000)}})
	stream, err := h.model.Open(identity.WithModelPrincipal(ctx,p), assistant.Input{Attempt: hex.EncodeToString(attempt[:16]), Purpose: "personal-tutor", Question: in.Question, Sources: []string{string(source)}})
	out.State = "failed"
	if err == nil {
		defer stream.Close()
		var body strings.Builder
		for body.Len() < assistant.OutputLimit {
			event, e := stream.Next(ctx)
			if e != nil {
				break
			}
			if event.Kind == "done" {
				if strings.TrimSpace(body.String()) != "" {
					out.State = "completed"
					out.Answer = body.String()
				}
				break
			}
			if event.Kind == "error" {
				break
			}
			body.WriteString(event.Text)
		}
	}
	finish, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err = h.workspace.Store.FinishSkillTrial(finish, p, in.ID, out.State, out.Answer); err != nil {
		return nil, err
	}
	return out, nil
}
