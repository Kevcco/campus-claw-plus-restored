package httpserver

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"strings"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
)

func (ws Workspace) modelsAPI(ctx context.Context, r *http.Request, p identity.Principal, parts []string) (any, error) {
	if ws.Models == nil || ws.Vault == nil {
		return nil, identity.ErrUnavailable
	}
	ctx = identity.WithModelPrincipal(ctx, p)
	compatible := func(m assistant.PersonalModel) assistant.PersonalModel {
		m.Compatible = m.Purpose != "embedding" || assistant.CompatiblePersonalEmbedding(m)
		return m
	}
	if len(parts) == 1 {
		if r.Method == "GET" {
			rows, e := ws.Store.PersonalModels(ctx, p)
			for i := range rows {
				rows[i] = compatible(rows[i])
			}
			return rows, e
		}
		if r.Method == "PUT" {
			var in assistant.PersonalModelSave
			if e := workspaceBody(r, &in); e != nil {
				return nil, e
			}
			out, e := ws.Store.SavePersonalModel(ctx, p, in, ws.Vault)
			return compatible(out), e
		}
	}
	if len(parts) != 3 || r.Method != "POST" || !assistant.ModelPurpose(parts[1]) {
		return nil, identity.ErrNotFound
	}
	var in struct {
		Version   *int   `json:"version"`
		RequestID string `json:"request_id,omitempty"`
	}
	if e := workspaceBody(r, &in); e != nil || in.Version == nil {
		return nil, identity.ErrInvalid
	}
	rows, e := ws.Store.PersonalModels(ctx, p)
	if e != nil {
		return nil, e
	}
	var old assistant.PersonalModel
	for _, m := range rows {
		if m.Purpose == parts[1] {
			old = m
		}
	}
	if old.Version != *in.Version || !old.HasKey {
		return nil, identity.ErrConflict
	}
	state := old.TestState
	enabled := false
	remove := false
	dimensions := old.Dimensions
	switch parts[2] {
	case "test":
		if len(in.RequestID) != 32 {
			return nil, identity.ErrInvalid
		}
		testCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
		defer cancel()
		data := any(assistant.Input{Attempt: in.RequestID, Purpose: "materials_question", Question: "只回复 OK", Sources: []string{"连接能力测试"}})
		if old.Purpose == "embedding" {
			data = map[string]any{"purpose": "test", "inputs": []string{"连接能力测试"}}
		}
		if old.Purpose == "vision" {
			picture := image.NewRGBA(image.Rect(0, 0, 32, 32))
			for y := 0; y < 32; y++ {
				for x := 0; x < 32; x++ {
					picture.Set(x, y, color.RGBA{B: 255, A: 255})
				}
			}
			var b bytes.Buffer
			if e := png.Encode(&b, picture); e != nil {
				return nil, identity.ErrUnavailable
			}
			sum := sha256.Sum256(b.Bytes())
			data = assistant.Input{Attempt: in.RequestID, Purpose: "vision-probe", Question: "Identify the dominant color of the image. Reply with one English color word only.", Sources: []string{}, Pages: []assistant.VisionPage{{FileID: in.RequestID, Page: 1, SHA256: hex.EncodeToString(sum[:]), PNG: base64.StdEncoding.EncodeToString(b.Bytes())}}}
		}
		reply, callErr := ws.Models.PersonalCall(testCtx, old, p.UserID, in.RequestID, "connection-test", data, true)
		if callErr != nil {
			return nil, callErr
		}
		state = reply.State
		switch state {
		case "ready", "auth_failed", "unsupported", "unavailable", "unknown":
		default:
			state = "unknown"
		}
		if state == "ready" {
			if old.Purpose == "chat" && strings.TrimSpace(reply.Text) != "OK" {
				state = "unsupported"
			}
			if old.Purpose == "vision" && strings.Trim(strings.ToLower(strings.TrimSpace(reply.Text)), ".\"'") != "blue" {
				state = "unsupported"
			}
			if old.Purpose == "embedding" {
				if len(reply.Vectors) != 1 {
					state = "unsupported"
				} else {
					dimensions = len(reply.Vectors[0])
				}
			}
		}
	case "enable":
		if state != "ready" || !compatible(old).Compatible {
			return nil, identity.ErrConflict
		}
		enabled = true
	case "disable":
	case "delete":
		remove = true
	default:
		return nil, identity.ErrNotFound
	}
	out, e := ws.Store.ChangePersonalModel(ctx, p, old, ws.Vault, state, enabled, remove, dimensions)
	return compatible(out), e
}
