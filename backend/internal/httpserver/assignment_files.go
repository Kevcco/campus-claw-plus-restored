package httpserver

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image"
	_ "image/jpeg"
	"image/png"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/mysqlstore"
	"github.com/zwh9616/campus-claw-plus/backend/internal/ocrreview"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

func AssignmentFilesHandler(logger *slog.Logger, auth materialAuthenticator, repo *mysqlstore.Store, ws *Workspace, origin string, fallback http.Handler) http.Handler {
	service := &assignments.Service{Repo: repo, Limiter: assignments.NewLimiter(time.Now)}
	route := func(path string) (kind, id string) {
		parts := strings.Split(strings.TrimPrefix(path, "/api/v1/"), "/")
		if len(parts) == 3 && parts[0] == "submissions" && parts[2] == "grading-route" {
			return "grading-route", parts[1]
		}
		if len(parts) == 3 && parts[0] == "submissions" && parts[2] == "grading-route-record" {
			return "grading-route-record", parts[1]
		}
		if len(parts) == 3 && parts[0] == "assignments" && parts[2] == "file-submissions" {
			return "submit", parts[1]
		}
		if len(parts) == 3 && parts[2] == "files" && (parts[0] == "assignments" || parts[0] == "submissions") {
			return parts[0], parts[1]
		}
		if len(parts) == 2 && parts[0] == "assignment-files" {
			return "file", parts[1]
		}
		if len(parts) == 3 && parts[0] == "assignment-files" && parts[2] == "remove" {
			return "remove", parts[1]
		}
		if len(parts) == 3 && parts[0] == "assignment-files" && parts[2] == "preview" {
			return "preview", parts[1]
		}
		return
	}
	business := Observe(logger, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		kind, id := route(r.URL.Path)
		methods := "GET"
		if kind == "assignments" {
			methods = "GET, POST"
		}
		if kind == "remove" || kind == "submit" {
			methods = "POST"
		}
		if !strings.Contains(","+strings.ReplaceAll(methods, " ", "")+",", ","+r.Method+",") {
			w.Header().Set("Allow", methods)
			w.WriteHeader(405)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 50*time.Second)
		defer cancel()
		_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(51 * time.Second))
		fail := func(err error) {
			var rate *assignments.RateError
			if errors.As(err, &rate) {
				w.Header().Set("Retry-After", strconv.Itoa(max(1, rate.Seconds)))
				writeIdentityCode(w, 429, "RATE_LIMITED", "请稍后重试")
				return
			}
			if errors.Is(err, assignments.ErrIdempotencyConflict) {
				writeIdentityCode(w, 409, "IDEMPOTENCY_CONFLICT", "提交内容与已受理记录不一致")
				return
			}
			writeIdentityError(w, err)
		}
		access := ""
		headers := r.Header.Values("Authorization")
		if len(headers) == 1 && strings.HasPrefix(headers[0], "Bearer ") {
			access = strings.TrimPrefix(headers[0], "Bearer ")
		}
		p, err := auth.Me(ctx, access)
		if err != nil {
			fail(err)
			return
		}
		if err = assignments.Readable(p); err != nil {
			fail(err)
			return
		}
		if r.Method == "POST" {
			if err = assignments.Action(p, "student"); err != nil {
				fail(err)
				return
			}
			origins := r.Header.Values("Origin")
			if len(origins) > 1 || (len(origins) == 1 && origins[0] != origin) {
				fail(identity.ErrForbidden)
				return
			}
			media, _, e := mime.ParseMediaType(r.Header.Get("Content-Type"))
			if e != nil || media != "application/json" {
				fail(identity.ErrInvalid)
				return
			}
		}
		var out any
		status := 200
		switch kind {
		case "grading-route-record":
			if r.URL.RawQuery != "" {
				fail(identity.ErrInvalid)
				return
			}
			var record any
			record, err = repo.GradingRouteRecord(ctx, p, id)
			out = map[string]any{"record": record}
		case "grading-route":
			if r.URL.RawQuery != "" {
				fail(identity.ErrInvalid)
				return
			}
			out, err = ws.gradingRoute(ctx, p, repo, id)
		case "preview":
			page, e := strconv.Atoi(r.URL.Query().Get("page"))
			if e != nil || page < 1 || page > 12 || r.URL.RawQuery != "page="+strconv.Itoa(page) {
				fail(identity.ErrInvalid)
				return
			}
			f, e := repo.AssignmentFile(ctx, p, id, false)
			if e != nil {
				fail(e)
				return
			}
			out, err = ws.assignmentPreview(ctx, f, page)
			if err == nil {
				// Rendering can take seconds. Recheck both the session and current
				// membership before returning any authorized derivative.
				p, err = auth.Me(ctx, access)
				if err == nil {
					_, err = repo.AssignmentFile(ctx, p, id, false)
				}
			}
		case "submit":
			raw, e := strictjson.Read(r.Body)
			if e != nil {
				fail(e)
				return
			}
			var input struct {
				Answer  string          `json:"answer"`
				Version json.RawMessage `json:"assignment_version"`
				FileIDs []string        `json:"file_ids"`
			}
			if strictjson.Decode(raw, &input) != nil {
				fail(identity.ErrInvalid)
				return
			}
			v, e := assignments.PositiveVersion(input.Version)
			if e != nil {
				fail(e)
				return
			}
			keys := r.Header.Values("Idempotency-Key")
			if len(keys) != 1 {
				fail(identity.ErrInvalid)
				return
			}
			out, err = service.Submit(ctx, p, id, keys[0], assignments.SubmitInput{Answer: input.Answer, Version: v, FileIDs: input.FileIDs})
			status = 202
		case "file", "remove":
			if !assignments.ValidFileIDs([]string{id}) {
				fail(identity.ErrInvalid)
				return
			}
			if kind == "remove" {
				raw, e := strictjson.Read(r.Body)
				var input struct{}
				if e != nil || strictjson.Decode(raw, &input) != nil {
					fail(identity.ErrInvalid)
					return
				}
			}
			f, e := repo.AssignmentFile(ctx, p, id, kind == "remove")
			err = e
			out = f
			if kind == "remove" {
				out = map[string]bool{"removed": true}
			}
		case "submissions":
			if !assignments.ValidID(id) {
				fail(identity.ErrInvalid)
				return
			}
			out, err = repo.AssignmentFiles(ctx, p, id, true)
		case "assignments":
			if !assignments.ValidID(id) {
				fail(identity.ErrInvalid)
				return
			}
			if r.Method == "GET" {
				out, err = repo.AssignmentFiles(ctx, p, id, false)
				break
			}
			if r.ContentLength > 6<<20 {
				fail(strictjson.ErrTooLarge)
				return
			}
			a, e := repo.GetAssignment(ctx, p, id)
			if e != nil {
				fail(e)
				return
			}
			deadline, _ := time.Parse(assignments.Timestamp, a.Deadline)
			if !time.Now().Before(deadline) {
				fail(identity.ErrConflict)
				return
			}
			raw, e := io.ReadAll(io.LimitReader(r.Body, (6<<20)+1))
			if e != nil || len(raw) > 6<<20 {
				fail(strictjson.ErrTooLarge)
				return
			}
			var in struct {
				Name    string `json:"name"`
				Data    string `json:"data"`
				Version uint64 `json:"assignment_version"`
			}
			if strictjson.Decode(raw, &in) != nil || !assignments.Text(in.Name, 160) || strings.ContainsAny(in.Name, "/\\") || in.Version != a.Version {
				fail(identity.ErrInvalid)
				return
			}
			data, e := base64.StdEncoding.Strict().DecodeString(in.Data)
			if e != nil || len(data) == 0 || len(data) > 4<<20 {
				fail(identity.ErrInvalid)
				return
			}
			text, e := ws.extractAssignmentFile(ctx, in.Name, data)
			if e != nil {
				fail(e)
				return
			}
			ext := strings.ToLower(filepath.Ext(in.Name))
			media := map[string]string{".pdf": "application/pdf", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".txt": "text/plain", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg"}[ext]
			out, err = repo.SaveAssignmentFile(ctx, p, id, in.Version, assignments.File{Name: in.Name, MediaType: media, Text: text, Data: data})
		}
		if err != nil {
			fail(err)
			return
		}
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(out)
	}))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if kind, _ := route(r.URL.Path); kind != "" && strings.HasPrefix(r.URL.Path, "/api/v1/") {
			business.ServeHTTP(w, r)
		} else {
			fallback.ServeHTTP(w, r)
		}
	})
}

func (ws Workspace) extractAssignmentFile(ctx context.Context, name string, data []byte) (string, error) {
	ext := strings.ToLower(filepath.Ext(name))
	if ext == ".docx" {
		parsingCopy, err := assignmentDOCX(data)
		if err != nil {
			return "", err
		}
		return ws.extractFile(ctx, name, parsingCopy)
	}
	if ext == ".pdf" {
		if !bytes.HasPrefix(data, []byte("%PDF-")) || ws.Parse == nil {
			return "", identity.ErrInvalid
		}
		parsed := ws.Parse(ctx, "pdf", data)
		if parsed.Status != "needs_ocr" && parsed.FailureReason != "" {
			// The shared document parser intentionally rejects an empty text body.
			// For an answer attachment, preserve a structurally valid bounded PDF
			// as unreadable only after the isolated renderer verifies every page.
			if parsed.FailureReason == "unsupported_content" && ws.VisualRender != nil {
				pages, err := ws.VisualRender(ctx, "upload-validation", data)
				if err == nil && len(pages) > 0 && len(pages) <= 12 {
					return "", nil
				}
			}
			return "", identity.ErrInvalid
		}
		// Inspect every PDF page, including an image answer behind a readable
		// text header. A valid but unreadable original is still a valid upload.
		if ws.Recognize != nil {
			// Parsing can already consume 35 of the upload's 50 seconds. Give
			// optional OCR its own budget, leaving time to persist the validated
			// original for visual/manual review even if OCR does not complete.
			bounded, cancel := context.WithTimeout(ctx, 12*time.Second)
			text, err := ws.ocr(bounded, data)
			cancel()
			if ctx.Err() != nil {
				return "", ctx.Err()
			}
			if err == nil {
				return text, nil
			}
			// A text header is not evidence that graphical answers were read.
			return "", nil
		}
		return parsed.Body, nil
	}
	if ext != ".png" && ext != ".jpg" && ext != ".jpeg" {
		return ws.extractFile(ctx, name, data)
	}
	cfg, kind, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || (ext == ".png" && kind != "png") || (ext != ".png" && kind != "jpeg") || cfg.Width < 1 || cfg.Height < 1 || cfg.Width > 10000 || cfg.Height > 10000 || int64(cfg.Width)*int64(cfg.Height) > 12000000 {
		return "", identity.ErrInvalid
	}
	raster, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return "", identity.ErrInvalid
	}
	if ws.Transcriber != nil {
		return "", nil
	}
	prepared, line := assignmentRaster(raster)
	var encoded bytes.Buffer
	if err = png.Encode(&encoded, prepared); err != nil || encoded.Len() > 10<<20 {
		return "", nil
	}
	bounded, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	text := ""
	if line && ws.RecognizeLine != nil {
		raw, reason := ws.RecognizeLine(bounded, encoded.Bytes())
		if reason == "" {
			source, _, e := ocrreview.DecodeSource(raw)
			err = e
			text = source.Body
		} else {
			err = identity.ErrUnavailable
		}
	} else {
		text, err = ws.extractFile(bounded, "normalized.png", encoded.Bytes())
	}
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	if err != nil {
		return "", nil
	} // Valid original remains usable for teacher review even when OCR is unavailable.
	return text, nil
}
