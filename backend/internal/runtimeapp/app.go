// Package runtimeapp assembles the default identity/TXT/task HTTP application
// with six authorized document operations and an independent private worker.
// It never performs DDL; parsing stays outside public HTTP/SQL transactions.
package runtimeapp

import (
	"context"
	"encoding/base64"
	"encoding/hex"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/assignmentgrading"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assignments"
	"github.com/zwh9616/campus-claw-plus/backend/internal/assistant"
	"github.com/zwh9616/campus-claw-plus/backend/internal/classroommcp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/config"
	"github.com/zwh9616/campus-claw-plus/backend/internal/documentparser"
	"github.com/zwh9616/campus-claw-plus/backend/internal/documentqueue"
	"github.com/zwh9616/campus-claw-plus/backend/internal/documents"
	"github.com/zwh9616/campus-claw-plus/backend/internal/externalmcp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/httpserver"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identityapp"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
	"github.com/zwh9616/campus-claw-plus/backend/internal/ocrreview"
	"github.com/zwh9616/campus-claw-plus/backend/internal/privateocr"
	"github.com/zwh9616/campus-claw-plus/backend/internal/publicaudit"
	"github.com/zwh9616/campus-claw-plus/backend/internal/semantic"
	"github.com/zwh9616/campus-claw-plus/backend/internal/semanticclient"
	"github.com/zwh9616/campus-claw-plus/backend/internal/teachingskills"
)

func New(ctx context.Context, lookup func(string) (string, bool), logger *slog.Logger) (http.Handler, func() error, error) {
	return assemble(ctx, lookup, logger, true, true)
}

// NewPublicAudit activates the separately provisioned local audit extension.
func NewPublicAudit(ctx context.Context, lookup func(string) (string, bool), logger *slog.Logger) (http.Handler, func() error, error) {
	return assembleAudit(ctx, lookup, logger, true, true, true)
}

func NewAssistant(ctx context.Context, lookup func(string) (string, bool), logger *slog.Logger) (http.Handler, func() error, error) {
	return assembleFeatures(ctx, lookup, logger, true, true, false, true, false, false, nil)
}

func NewAssignmentGrading(ctx context.Context, lookup func(string) (string, bool), logger *slog.Logger) (http.Handler, func() error, error) {
	return assembleFeatures(ctx, lookup, logger, true, true, false, true, true, false, nil)
}

func NewGradeReview(ctx context.Context, lookup func(string) (string, bool), logger *slog.Logger) (http.Handler, func() error, error) {
	return assembleFeatures(ctx, lookup, logger, true, true, false, true, true, true, nil)
}

func NewClassroomTools(ctx context.Context, lookup func(string) (string, bool), logger *slog.Logger) (http.Handler, func() error, error) {
	return assembleClassroom(ctx, lookup, logger, false)
}

func NewAuditedClassroom(ctx context.Context, lookup func(string) (string, bool), logger *slog.Logger) (http.Handler, func() error, error) {
	return assembleClassroom(ctx, lookup, logger, true)
}

func assembleClassroom(ctx context.Context, lookup func(string) (string, bool), logger *slog.Logger, auditEnabled bool) (http.Handler, func() error, error) {
	token, _ := lookup("MCP_TOKEN")
	ip, _ := lookup("MCP_SERVICE_IP")
	classID, _ := lookup("MCP_ENABLED_CLASS_ID")
	client, err := classroommcp.NewClient(token, ip)
	if err != nil || !materials.ValidID(classID) {
		return nil, nil, classroommcp.ErrUnavailable
	}
	return assembleFeatures(ctx, lookup, logger, true, true, auditEnabled, true, true, true, &classroomTools{
		client: client, classID: classID, network: classroommcp.NewClassroomNetwork(ip),
	})
}

type classroomTools struct {
	network *classroommcp.ClassroomNetwork
	client  *classroommcp.Client
	classID string
}

// NewOCR assembles the exact Target8 B candidate without performing DDL or
// changing the default CLI. Atomic default activation is verified separately.
func NewOCR(ctx context.Context, lookup func(string) (string, bool), logger *slog.Logger) (http.Handler, func() error, error) {
	return assemble(ctx, lookup, logger, true, false)
}

// NewSemantic requires exact schema9 and the two backend gateway keys, like
// the default constructor. Neither constructor upgrades a database.
func NewSemantic(ctx context.Context, lookup func(string) (string, bool), logger *slog.Logger) (http.Handler, func() error, error) {
	return assemble(ctx, lookup, logger, true, true)
}

func assemble(ctx context.Context, lookup func(string) (string, bool), logger *slog.Logger, withOCR, withSemantic bool) (http.Handler, func() error, error) {
	return assembleAudit(ctx, lookup, logger, withOCR, withSemantic, false)
}

func assembleAudit(ctx context.Context, lookup func(string) (string, bool), logger *slog.Logger, withOCR, withSemantic, auditEnabled bool) (http.Handler, func() error, error) {
	return assembleFeatures(ctx, lookup, logger, withOCR, withSemantic, auditEnabled, false, false, false, nil)
}

func assembleFeatures(ctx context.Context, lookup func(string) (string, bool), logger *slog.Logger, withOCR, withSemantic, auditEnabled, assistantEnabled, gradingEnabled, reviewEnabled bool, tools *classroomTools) (http.Handler, func() error, error) {
	cfg, e := config.ReadDocumentParser(lookup)
	if e != nil {
		return nil, nil, e
	}
	var ocr *privateocr.Client
	var ocrToken string
	if withOCR {
		ocrCfg, err := config.ReadOCR(lookup)
		if err != nil {
			return nil, nil, err
		}
		if ocrCfg.Token == cfg.Token {
			return nil, nil, privateocr.ErrConfig
		}
		ocr, e = privateocr.New(ocrCfg.URL, ocrCfg.Token)
		if e != nil {
			return nil, nil, e
		}
		ocrToken = ocrCfg.Token
	}
	var semanticCfg config.Semantic
	if withSemantic {
		semanticCfg, e = config.ReadSemantic(lookup)
		if e == nil {
			parserKey, _ := base64.RawURLEncoding.Strict().DecodeString(cfg.Token)
			ocrKey, _ := base64.RawURLEncoding.Strict().DecodeString(ocrToken)
			if semanticCfg.Token == hex.EncodeToString(parserKey) || semanticCfg.Token == hex.EncodeToString(ocrKey) {
				e = semanticclient.ErrConfig
			}
		}
		if e != nil {
			if ocr != nil {
				ocr.Close()
			}
			return nil, nil, e
		}
	}
	client, e := documentparser.New(cfg.URL, cfg.Token)
	if e != nil {
		if ocr != nil {
			ocr.Close()
		}
		return nil, nil, e
	}
	var model *semanticclient.Client
	if withSemantic {
		model, e = semanticclient.New(semanticCfg.URL, semanticCfg.Token)
		if e != nil {
			client.Close()
			if ocr != nil {
				ocr.Close()
			}
			return nil, nil, e
		}
	}
	limiter := materials.NewLimiter(nil)
	identityAssembly := identityapp.Assemble
	if withOCR {
		identityAssembly = identityapp.AssembleOCR
	}
	if withSemantic {
		identityAssembly = identityapp.AssembleSemantic
	}
	handler, repo, auth, e := identityAssembly(ctx, lookup, logger, limiter)
	if e != nil {
		client.Close()
		if ocr != nil {
			ocr.Close()
		}
		if model != nil {
			model.Close()
		}
		return nil, nil, e
	}
	gateway := assistant.NewGateway(semanticCfg)
	var embeddingModel semantic.Embeddings = model
	personalStore := assistant.Store{DB: repo.DB}
	if assistantEnabled {
		gateway.Personal = &personalStore
		repo.PersonalModels = true
		embeddingModel = assistant.PersonalEmbeddings{Gateway: gateway, Platform: model}
		if path, _ := lookup("MCP_CREDENTIAL_KEY_FILE"); path != "" {
			vault, err := externalmcp.LoadVault(path)
			if err != nil {
				client.Close()
				ocr.Close()
				model.Close()
				repo.DB.Close()
				return nil, nil, err
			}
			gateway.Vault = vault
		}
	}
	origin, _ := lookup("AUTH_TRUSTED_ORIGIN")
	handler = httpserver.DocumentsHandler(logger, auth, &documents.Service{Repo: repo, Healthy: client.Healthy, ImageOriginals: withOCR}, origin, limiter, handler)
	if withOCR {
		handler = httpserver.OCRHandler(logger, auth, &ocrreview.Store{DB: repo.DB, SemanticIndex: withSemantic}, origin, limiter, handler)
	}
	if withSemantic {
		handler = httpserver.SemanticHandler(logger, auth, &semantic.SearchService{Repo: repo, Model: embeddingModel}, repo, origin, limiter, handler)
	}
	if assistantEnabled {
		store := assistant.Store{DB: repo.DB}
		checkCtx, stop := context.WithTimeout(ctx, 3*time.Second)
		err := store.Check(checkCtx)
		if err == nil {
			err = repo.CheckAssignmentFiles(checkCtx)
		}
		if err == nil && gradingEnabled {
			err = repo.CheckAssignmentGrading(checkCtx)
		}
		if err == nil && reviewEnabled {
			err = repo.CheckGradeReview(checkCtx)
		}
		visual, _ := lookup("VISUAL_GRADING_ENABLED")
		if err == nil && visual == "true" && gradingEnabled {
			err = repo.CheckAssignmentTranscriptions(checkCtx)
		}
		stop()
		if err != nil {
			client.Close()
			ocr.Close()
			model.Close()
			repo.DB.Close()
			return nil, nil, err
		}
		workspace := &httpserver.Workspace{Store: store, Parse: client.Parse, Models: gateway, SubjectCatalog: repo}
		if path, _ := lookup("MCP_CREDENTIAL_KEY_FILE"); path != "" {
			workspace.Vault, err = externalmcp.LoadVault(path)
			if err != nil {
				client.Close()
				ocr.Close()
				model.Close()
				repo.DB.Close()
				return nil, nil, err
			}
		}
		if ocr != nil {
			workspace.Recognize = ocr.Recognize
			workspace.RecognizeLine = ocr.RecognizeAssignmentLine
			visual, _ := lookup("VISUAL_GRADING_ENABLED")
			if visual == "true" && gradingEnabled {
				workspace.VisualRender = ocr.VisualPages
				repo.AssignmentTranscriptionsEnabled = true
				workspace.Transcriber = gateway
			}
		}
		repo.AssignmentFilesEnabled = true
		handler = httpserver.AssignmentFilesHandler(logger, auth, repo, workspace, origin, handler)
		handler = httpserver.AssignmentTranscriptionsHandler(logger, auth, repo, workspace, origin, handler)
		if tools != nil {
			workspace.Network = tools.network
			workspace.Reviews = reviewEnabled
			workspace.Planner = gateway
			workspace.Tool = tools.client
			workspace.ToolClass = tools.classID
		}
		handler = httpserver.AssistantHandler(logger, auth, store, repo, gateway, origin, handler, workspace)
		if reviewEnabled {
			handler = httpserver.LearningSkillsHandler(logger, auth, store, repo,
				teachingskills.Service{Generator: gateway, Sources: repo}, origin, handler)
		}
		if tools != nil {
			handler = httpserver.ClassroomToolsHandler(logger, auth, store, tools.client, origin, tools.classID, handler)
		}
	}
	var audit *publicaudit.Store
	if auditEnabled {
		audit = &publicaudit.Store{DB: repo.DB, Log: logger}
		checkCtx, stop := context.WithTimeout(ctx, 3*time.Second)
		err := audit.Check(checkCtx)
		stop()
		if err != nil {
			client.Close()
			ocr.Close()
			model.Close()
			repo.DB.Close()
			return nil, nil, err
		}
	}
	workerCtx, cancel := context.WithCancel(ctx)
	gradingDone := make(chan struct{})
	if gradingEnabled {
		repo.AssignmentGrading = true
		visual, _ := lookup("VISUAL_GRADING_ENABLED")
		if visual == "true" {
			if err := repo.CheckVisualGrading(ctx); err != nil {
				cancel()
				client.Close()
				ocr.Close()
				model.Close()
				repo.DB.Close()
				return nil, nil, err
			}
			repo.VisualGradingEnabled = true
			auto, _ := lookup("VISUAL_GRADING_AUTO_APPROVED")
			repo.VisualAutoApproved = auto == "true"
			repo.VisualAutoGuard = func(c context.Context) bool {
				binding, e := assistant.NewGateway(semanticCfg).GenerationBinding(c)
				return e == nil && assignmentgrading.AutoApproved(binding)
			}
		}
		repo.AssignmentReceipt = repo.WriteGradeReceipt
		handler = httpserver.AssignmentGradingHandler(logger, auth, repo, origin, handler)
		handler = httpserver.VisualGradingHandler(logger, auth, repo, origin, handler)
		worker := assignments.NewWorker(repo, assignmentgrading.Executor{
			Store: repo, Grader: teachingskills.Service{Generator: gateway},
			Visual: teachingskills.Service{Generator: gateway}, Render: ocr.VisualPages,
		})
		go func() {
			defer close(gradingDone)
			supervise(workerCtx, logger, "assignment_worker", worker.Run)
		}()
	} else {
		close(gradingDone)
	}
	if reviewEnabled {
		handler = httpserver.GradeReviewHandler(logger, auth, repo, origin, handler)
		handler = httpserver.ClassroomJourneysHandler(logger, auth, assistant.Store{DB: repo.DB}, handler)
	}
	auditDone := make(chan struct{})
	if audit != nil {
		handler = audit.Wrap(httpserver.PublicAuditList(logger, auth, repo.DB, handler), reviewEnabled)
		go func() { defer close(auditDone); audit.Run(workerCtx) }()
	} else {
		close(auditDone)
	}
	done := make(chan struct{})
	ocrDone := make(chan struct{})
	semanticDone := make(chan struct{})
	if withSemantic {
		go func() {
			defer close(semanticDone)
			(&semantic.Builder{Repo: repo, Model: embeddingModel}).Run(workerCtx)
		}()
	} else {
		close(semanticDone)
	}
	if withOCR {
		go func() {
			defer close(ocrDone)
			supervise(workerCtx, logger, "ocr_worker", func(ctx context.Context) error {
				return (&ocrreview.Store{DB: repo.DB, SemanticIndex: withSemantic}).RunOCR(ctx, ocr.Recognize)
			})
		}()
	} else {
		close(ocrDone)
	}
	queue := &documentqueue.Store{DB: repo.DB, SemanticIndex: withSemantic}
	parse := func(ctx context.Context, format string, data []byte) documentqueue.Result {
		r := client.Parse(ctx, format, data)
		locations := make([]documentqueue.Location, len(r.Locations))
		for i, p := range r.Locations {
			locations[i] = documentqueue.Location{Kind: p.Kind, Unit: p.Unit, Start: p.Start, End: p.End}
		}
		return documentqueue.Result{Status: r.Status, Body: r.Body, Failure: r.FailureReason, Pages: r.SourcePages, Locations: locations}
	}
	// No parser health RPC on startup or on old reads. Database failures are
	// supervised independently; they do not silently disable the worker forever
	// or stop identity/TXT HTTP. Every restart retains durable lease authority.
	go func() {
		defer close(done)
		for {
			if workerCtx.Err() != nil {
				return
			}
			err := queue.Run(workerCtx, parse)
			if workerCtx.Err() != nil {
				return
			}
			if err != nil {
				logger.Warn("document worker interrupted; retrying", "module", "document_worker", "request_id", nil)
			}
			timer := time.NewTimer(time.Second)
			select {
			case <-workerCtx.Done():
				timer.Stop()
				return
			case <-timer.C:
			}
		}
	}()
	var once sync.Once
	var closeError error
	closeApp := func() error {
		once.Do(func() {
			cancel()
			client.Close()
			if ocr != nil {
				ocr.Close()
			}
			if model != nil {
				model.Close()
			}
			<-done
			<-ocrDone
			<-semanticDone
			<-auditDone
			<-gradingDone
			closeError = repo.DB.Close()
		})
		return closeError
	}
	return handler, closeApp, nil
}

// supervise keeps an independent durable worker alive across database outages;
// neither an RPC health dependency nor failure details enter public health/logs.
func supervise(ctx context.Context, logger *slog.Logger, module string, run func(context.Context) error) {
	for ctx.Err() == nil {
		if run(ctx) != nil && ctx.Err() == nil {
			logger.Warn("worker interrupted; retrying", "module", module, "request_id", nil)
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
