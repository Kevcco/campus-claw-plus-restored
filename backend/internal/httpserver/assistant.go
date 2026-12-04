package httpserver

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/classscope"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

type assistantHTTP struct {
	store     assistant.Repository
	search    assistant.Searcher
	model     assistant.Generator
	origin    string
	auth      materialAuthenticator
	slots     chan struct{}
	active    sync.Map
	workspace *Workspace
}

type messageInput struct {
	ID       string                   `json:"client_message_id"`
	Content  string                   `json:"content"`
	Personal bool                     `json:"personal,omitempty"`
	Context  *classscope.Selection    `json:"context,omitempty"`
	Sources  []classscope.Reference   `json:"sources,omitempty"`
	Mistake  *assistant.MistakeSource `json:"mistake_source,omitempty"`
}

type assistantRoute struct {
	action, method, conversation, turn string
}

func conversationRoute(path string) assistantRoute {
	const base = "/api/v1/conversations"
	if path == base {
		return assistantRoute{action: "create", method: http.MethodPost}
	}
	if !strings.HasPrefix(path, base+"/") {
		return assistantRoute{}
	}
	parts := strings.Split(strings.TrimPrefix(path, base+"/"), "/")
	switch {
	case len(parts) == 2 && parts[1] == "messages":
		return assistantRoute{"message", http.MethodPost, parts[0], ""}
	case len(parts) == 3 && parts[1] == "turns":
		return assistantRoute{"get", http.MethodGet, parts[0], parts[2]}
	case len(parts) == 4 && parts[1] == "turns" && parts[3] == "cancel":
		return assistantRoute{"cancel", http.MethodPost, parts[0], parts[2]}
	default:
		return assistantRoute{}
	}
}

func AssistantHandler(logger *slog.Logger, auth materialAuthenticator, store assistant.Repository, search assistant.Searcher, model assistant.Generator, origin string, fallback http.Handler, workspace ...*Workspace) http.Handler {
	h := &assistantHTTP{store: store, search: search, model: model, origin: origin, auth: auth, slots: make(chan struct{}, 4)}
	if len(workspace) > 0 {
		h.workspace = workspace[0]
	}
	personal := Observe(logger, http.HandlerFunc(h.workspaceAPI))
	observed := Observe(logger, http.HandlerFunc(h.serve))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if h.workspace != nil && strings.HasPrefix(r.URL.Path, "/api/v1/learning-workspace/") {
			personal.ServeHTTP(w, r)
			return
		}
		if conversationRoute(r.URL.Path).action == "" {
			fallback.ServeHTTP(w, r)
			return
		}
		observed.ServeHTTP(w, r)
	})
}

func (h *assistantHTTP) serve(w http.ResponseWriter, r *http.Request) {
	route := conversationRoute(r.URL.Path)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	if r.Method != route.method {
		w.Header().Set("Allow", route.method)
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	bounded, done := businessRequest(w, r)
	defer done()
	ctx := bounded.Context()
	token := ""
	if headers := r.Header.Values("Authorization"); len(headers) == 1 && strings.HasPrefix(headers[0], "Bearer ") {
		token = strings.TrimPrefix(headers[0], "Bearer ")
	}
	p, err := h.auth.Me(ctx, token)
	if err == nil {
		err = materials.Readable(p)
	}
	if err != nil {
		writeIdentityError(w, err)
		return
	}
	if r.Method == http.MethodPost {
		origins := r.Header.Values("Origin")
		if len(origins) > 1 || len(origins) == 1 && origins[0] != h.origin {
			writeIdentityError(w, identity.ErrForbidden)
			return
		}
	}
	if r.URL.RawQuery != "" || route.action != "create" && !materials.ValidID(route.conversation) ||
		(route.action == "get" || route.action == "cancel") && !materials.ValidID(route.turn) {
		writeIdentityError(w, identity.ErrInvalid)
		return
	}
	if route.action != "message" && (r.ContentLength != 0 || len(r.TransferEncoding) > 0) {
		writeIdentityError(w, identity.ErrInvalid)
		return
	}
	switch route.action {
	case "create":
		id, err := h.store.Create(ctx, p)
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		w.WriteHeader(201)
		_ = json.NewEncoder(w).Encode(map[string]string{"conversation_id": id})
	case "get":
		turn, err := h.store.Get(ctx, p, route.conversation, route.turn)
		if err != nil {
			writeIdentityError(w, err)
			return
		}
		_ = json.NewEncoder(w).Encode(turn)
	case "cancel":
		h.cancel(w, ctx, p, route)
	case "message":
		h.start(w, r, ctx, p, route.conversation)
	}
}

func (h *assistantHTTP) cancel(w http.ResponseWriter, ctx context.Context, p identity.Principal, route assistantRoute) {
	first, err := h.store.Cancel(ctx, p, route.conversation, route.turn)
	if errors.Is(err, assistant.ErrTurnTerminal) {
		writeIdentityCode(w, 409, "TURN_TERMINAL", "当前轮次已结束")
		return
	}
	if err != nil {
		writeIdentityError(w, err)
		return
	}
	status := "cancelled"
	if first {
		if stop, ok := h.active.Load(route.turn); ok {
			stop.(context.CancelFunc)()
		}
		w.WriteHeader(202)
		status = "cancel_requested"
	}
	_ = json.NewEncoder(w).Encode(map[string]string{"turn_id": route.turn, "status": status})
}

func readAssistantMessage(r *http.Request) (messageInput, error) {
	var input messageInput
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" || len(r.Header.Values("Content-Type")) != 1 {
		return input, identity.ErrInvalid
	}
	raw, err := strictjson.Read(r.Body)
	if err != nil {
		return input, err
	}
	if strictjson.Decode(raw, &input) != nil {
		return input, identity.ErrInvalid
	}
	text := input.Content
	if m := input.Mistake; m != nil && (!input.Personal || !materials.ValidID(m.SubmissionID) || !materials.ValidID(m.CriterionID) || m.Publication < 2) {
		return input, identity.ErrInvalid
	}
	if input.Personal {
		text = strings.NewReplacer("\n", " ", "\t", " ").Replace(text)
	}
	if !materials.ValidKey(input.ID) || !materials.Text(text, 1, 2000) || strings.TrimSpace(text) == "" {
		return input, identity.ErrInvalid
	}
	if input.Context != nil || input.Sources != nil && !input.Personal || !assistant.ValidSourceReferences(input.Sources) {
		return input, identity.ErrInvalid
	}
	return input, nil
}

func (h *assistantHTTP) start(w http.ResponseWriter, r *http.Request, start context.Context, p identity.Principal, id string) {
	input, err := readAssistantMessage(r)
	if err != nil {
		writeIdentityError(w, err)
		return
	}
	if input.Personal && h.workspace == nil {
		writeIdentityError(w, identity.ErrUnavailable)
		return
	}
	checkMistake := func(ctx context.Context) error {
		if input.Mistake == nil {
			return nil
		}
		m := input.Mistake
		db := mysqlstore.Store{DB: h.workspace.Store.DB}
		return db.CheckMistakeHelp(ctx, p, m.SubmissionID, m.Publication, m.CriterionID)
	}
	if err = checkMistake(start); err != nil {
		writeIdentityError(w, err)
		return
	}
	var selected []assistant.EvidenceSource
	if len(input.Sources) > 0 {
		selected, err = h.workspace.Store.SelectedSources(start, p, id, input.Content, input.Sources, h.workspace.Recognize != nil)
		if err != nil {
			writeIdentityError(w, err)
			return
		}
	}
	capacity := false
	select {
	case h.slots <- struct{}{}:
		capacity = true
		defer func() { <-h.slots }()
	default:
	}
	var turn assistant.Turn
	var fresh bool
	if input.Mistake != nil {
		turn, fresh, err = h.workspace.Store.BeginWithMistake(start, p, id, input.ID, input.Content, capacity, input.Mistake, input.Sources...)
	} else {
		turn, fresh, err = h.store.Begin(start, p, id, input.ID, input.Content, capacity, input.Sources...)
	}
	if errors.Is(err, assistant.ErrCapacity) {
		writeIdentityCode(w, 429, "RATE_LIMITED", "生成服务繁忙")
		return
	}
	if errors.Is(err, assistant.ErrMessageConflict) {
		writeIdentityCode(w, 409, "IDEMPOTENCY_CONFLICT", "消息编号已用于其他内容")
		return
	}
	if err != nil {
		writeIdentityError(w, err)
		return
	}
	if !fresh {
		w.WriteHeader(409)
		details := map[string]string{"turn_id": turn.ID, "turn_url": "/api/v1/conversations/" + id + "/turns/" + turn.ID}
		_ = json.NewEncoder(w).Encode(map[string]any{"error": map[string]any{
			"code": "TURN_EXISTS", "message": "该消息已有轮次", "fields": []any{}, "details": details}, "request_id": w.Header().Get("X-Request-ID")})
		return
	}
	streamCtx, stop := context.WithDeadline(r.Context(), turn.Deadline)
	defer stop()
	h.active.Store(turn.ID, stop)
	defer h.active.Delete(turn.ID)
	searchText := input.Content
	if input.Personal {
		searchText = strings.Join(strings.Fields(searchText), " ")
	}
	citations := []materials.Citation{}
	var quotes []string
	if len(selected) == 0 {
		citations, quotes, err = h.sources(start, p, searchText)
	}
	if err != nil {
		h.end(r.Context(), turn.ID, "GENERATION_FAILED")
		writeIdentityError(w, err)
		return
	}
	current, err := h.store.Get(start, p, id, turn.ID)
	if err != nil || current.Status != "generating" || streamCtx.Err() != nil {
		h.end(r.Context(), turn.ID, "STREAM_INTERRUPTED")
		if err == nil {
			err = identity.ErrConflict
		}
		writeIdentityError(w, err)
		return
	}
	if input.Personal && h.workspace.Planner != nil {
		prepared := &personalStream{open: func(c context.Context) (assistant.Stream, error) {
			if err := checkMistake(c); err != nil {
				return nil, err
			}
			sources, e := h.workspace.context(c, p, id, turn, input.Content, citations, selected)
			if e != nil {
				return nil, e
			}
			pages, e := h.workspace.visualPages(c, p, id)
			if e != nil {
				return nil, e
			}
			if e = checkMistake(c); e != nil {
				return nil, e
			}
			if e = h.workspace.Store.StartStep(c, p, turn, assistant.AgentStep{Number: 19, Kind: "model", Name: "生成回答"}); e != nil {
				return nil, e
			}
			started := time.Now()
			answer, e := h.model.Open(identity.WithModelPrincipal(c, p), assistant.Input{Attempt: turn.Attempt, Purpose: "personal-tutor", Question: input.Content, Sources: sources, Pages: pages})
			if e != nil {
				h.workspace.finishStep(turn, 19, "failed", "本次回答未能开始，未自动重发", time.Since(started))
				return nil, e
			}
			return &agentAnswer{Stream: answer, workspace: *h.workspace, turn: turn, start: started}, nil
		}}
		defer prepared.Close()
		h.stream(w, r, streamCtx, stop, p, turn, citations, prepared)
		return
	}
	purpose := "materials_question"
	if input.Personal {
		purpose = "personal-tutor"
		quotes, err = h.workspace.context(streamCtx, p, id, turn, input.Content, citations, selected)
		if err != nil {
			h.end(r.Context(), turn.ID, "GENERATION_FAILED")
			writeIdentityError(w, err)
			return
		}
	}
	var stream assistant.Stream
	if len(quotes) > 0 {
		var pages []assistant.VisionPage
		if input.Personal {
			pages, err = h.workspace.visualPages(streamCtx, p, id)
		}
		if err == nil {
			err = checkMistake(streamCtx)
		}
		if err == nil {
			stream, err = h.model.Open(identity.WithModelPrincipal(streamCtx, p), assistant.Input{Attempt: turn.Attempt, Purpose: purpose, Question: input.Content, Sources: quotes, Pages: pages})
		}
		if err != nil {
			h.end(r.Context(), turn.ID, streamFailure(streamCtx, err))
			switch {
			case errors.Is(err, assistant.ErrPersonalModel):
				writeIdentityError(w, err)
			case errors.Is(err, assistant.ErrCapacity), errors.Is(err, assistant.ErrBudget):
				writeIdentityCode(w, 429, "RATE_LIMITED", "生成容量或可用额度不足")
			case errors.Is(err, context.DeadlineExceeded):
				writeIdentityError(w, identity.ErrTimeout)
			default:
				writeIdentityError(w, identity.ErrUnavailable)
			}
			return
		}
		defer stream.Close()
	}
	h.stream(w, r, streamCtx, stop, p, turn, citations, stream)
}

func (h *assistantHTTP) sources(ctx context.Context, p identity.Principal, question string) ([]materials.Citation, []string, error) {
	if scope := classscope.From(ctx); scope != nil {
		s := &mysqlstore.Store{DB: h.workspace.Store.DB}
		found, e := s.SearchMaterials(ctx, p, strings.TrimSpace(question), 5)
		if e != nil {
			return nil, nil, e
		}
		scope.Documents, e = s.ScopedDocuments(ctx, p, strings.TrimSpace(question))
		if e != nil {
			return nil, nil, e
		}
		quotes := []string{}
		for _, c := range found.Items {
			quotes = append(quotes, c.Quote)
		}
		return found.Items, quotes, nil
	}
	found, err := h.search.SearchMaterials(ctx, p, strings.TrimSpace(question), 10)
	citations := []materials.Citation{}
	quotes := []string{}
	remaining := assistant.ContextLimit
	for _, item := range found.Items {
		count := utf8.RuneCountInString(item.Quote)
		if count == 0 || count > remaining {
			continue
		}
		citations = append(citations, item)
		quotes = append(quotes, item.Quote)
		remaining -= count
	}
	return citations, quotes, err
}

func (h *assistantHTTP) end(parent context.Context, id, code string) (assistant.Turn, error) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(parent), 2*time.Second)
	defer cancel()
	return h.store.End(ctx, id, code)
}

func streamFailure(ctx context.Context, err error) string {
	switch {
	case errors.Is(err, assistant.ErrPersonalModel):
		return "PERSONAL_MODEL_FAILED"
	case errors.Is(ctx.Err(), context.DeadlineExceeded), errors.Is(err, context.DeadlineExceeded):
		return "UPSTREAM_TIMEOUT"
	case ctx.Err() != nil, errors.Is(err, io.EOF), errors.Is(err, assistant.ErrInterrupted):
		return "STREAM_INTERRUPTED"
	default:
		return "GENERATION_FAILED"
	}
}

func sendAssistantFrame(w http.ResponseWriter, kind string, value any) error {
	control := http.NewResponseController(w)
	_ = control.SetWriteDeadline(time.Now().Add(5 * time.Second))
	if kind == "" {
		if _, err := io.WriteString(w, ": heartbeat\n\n"); err != nil {
			return err
		}
	} else {
		raw, err := json.Marshal(value)
		if err != nil {
			return err
		}
		if _, err = fmt.Fprintf(w, "event: %s\ndata: %s\n\n", kind, raw); err != nil {
			return err
		}
	}
	err := control.Flush()
	if errors.Is(err, http.ErrNotSupported) {
		return nil
	}
	return err
}

func (h *assistantHTTP) stream(w http.ResponseWriter, r *http.Request, ctx context.Context, stop context.CancelFunc, p identity.Principal, turn assistant.Turn, citations []materials.Citation, stream assistant.Stream) {
	started := time.Now()
	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("X-Accel-Buffering", "no")
	meta := map[string]any{"turn_id": turn.ID, "conversation_id": turn.ConversationID, "request_id": w.Header().Get("X-Request-ID"), "assistant_version": 1, "citations": citations, "skill": nil}
	if sendAssistantFrame(w, "meta", meta) != nil {
		stop()
		h.end(r.Context(), turn.ID, "STREAM_INTERRUPTED")
		return
	}
	usage, code := h.consume(w, ctx, p, turn, stream)
	stop()
	final, err := h.end(r.Context(), turn.ID, code)
	if err != nil || r.Context().Err() != nil {
		return
	}
	if final.Status == "completed" {
		var unavailable any
		if usage == nil {
			unavailable = "provider_unavailable"
		}
		_ = sendAssistantFrame(w, "done", map[string]any{"turn_id": final.ID, "status": final.Status, "usage": usage,
			"usage_unavailable_reason": unavailable, "duration_ms": time.Since(started).Milliseconds()})
	} else if final.Error != nil {
		_ = sendAssistantFrame(w, "error", struct {
			TurnID string `json:"turn_id"`
			*assistant.Failure
		}{final.ID, final.Error})
	}
}

func (h *assistantHTTP) consume(w http.ResponseWriter, ctx context.Context, p identity.Principal, turn assistant.Turn, stream assistant.Stream) (*assistant.Usage, string) {
	sendToken := func(seq int, value string) string {
		ok, err := h.store.Append(ctx, p, turn, seq, value)
		if err != nil || !ok {
			if ctx.Err() != nil {
				return streamFailure(ctx, ctx.Err())
			}
			return "GENERATION_FAILED"
		}
		if sendAssistantFrame(w, "token", map[string]any{"turn_id": turn.ID, "seq": seq, "text": value}) != nil {
			return "STREAM_INTERRUPTED"
		}
		return ""
	}
	if stream == nil {
		return nil, sendToken(1, assistant.NoSources)
	}
	type result struct {
		event assistant.Event
		err   error
	}
	events := make(chan result)
	go func() {
		defer close(events)
		for {
			event, err := stream.Next(ctx)
			select {
			case events <- result{event, err}:
			case <-ctx.Done():
				return
			}
			if err != nil || event.Kind == "done" {
				return
			}
		}
	}()
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	seq, characters := 0, 0
	for {
		select {
		case <-ctx.Done():
			return nil, streamFailure(ctx, ctx.Err())
		case <-ticker.C:
			status, err := h.store.Get(ctx, p, turn.ConversationID, turn.ID)
			if err != nil || status.Status != "generating" || sendAssistantFrame(w, "", nil) != nil {
				return nil, "STREAM_INTERRUPTED"
			}
		case item, ok := <-events:
			if !ok || item.err != nil {
				return nil, streamFailure(ctx, item.err)
			}
			switch item.event.Kind {
			case "done":
				if h.store.Owns(ctx, p, turn.ConversationID) != nil {
					return nil, "STREAM_INTERRUPTED"
				}
				return item.event.Usage, ""
			case "token":
				value := item.event.Text
				characters += utf8.RuneCountInString(value)
				if value == "" || !utf8.ValidString(value) || characters > assistant.OutputLimit {
					return nil, "GENERATION_FAILED"
				}
				seq++
				if code := sendToken(seq, value); code != "" {
					return nil, code
				}
			default:
				return nil, "GENERATION_FAILED"
			}
		}
	}
}
