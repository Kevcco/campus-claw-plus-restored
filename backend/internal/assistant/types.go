package assistant

import (
	"context"
	"errors"
	"time"

	"github.com/zwh9616/campus-claw-plus/backend/internal/classscope"
	"github.com/zwh9616/campus-claw-plus/backend/internal/identity"
	"github.com/zwh9616/campus-claw-plus/backend/internal/materials"
)

const (
	GenerationLimit = 60 * time.Second
	OutputLimit     = 100000
	ContextLimit    = 12000
	NoSources       = "当前班级资料中没有找到可引用的依据。"
)

var (
	ErrMessageConflict = errors.New("message key conflict")
	ErrTurnTerminal    = errors.New("turn already terminal")
	ErrCapacity        = errors.New("generation capacity exhausted")
	ErrBudget          = errors.New("generation budget unavailable")
	ErrInterrupted     = errors.New("generation stream interrupted")
)

type Failure struct {
	Code      string `json:"code"`
	Message   string `json:"message"`
	Retryable bool   `json:"retryable"`
}

func FailureFor(code string) *Failure {
	switch code {
 case "PERSONAL_MODEL_FAILED":return &Failure{code,identity.ErrPersonalModel.Error(),false}
	case "CANCELLED":
		return &Failure{code, "已取消", false}
	case "STREAM_INTERRUPTED":
		return &Failure{code, "生成连接已中断", true}
	case "UPSTREAM_TIMEOUT":
		return &Failure{code, "生成超时", true}
	default:
		return &Failure{"GENERATION_FAILED", "生成失败", true}
	}
}

type Turn struct {
	ID             string    `json:"turn_id"`
	ConversationID string    `json:"conversation_id"`
	Status         string    `json:"status"`
	Text           string    `json:"text"`
	LastSeq        int       `json:"last_seq"`
	Version        int       `json:"version"`
	Error          *Failure  `json:"error"`
	UpdatedAt      string    `json:"updated_at"`
	Attempt        string    `json:"-"`
	Deadline       time.Time `json:"-"`
}

type Usage struct {
	Input  int `json:"input_tokens"`
	Output int `json:"output_tokens"`
}

type Input struct {
	Attempt  string       `json:"attempt_id"`
	Purpose  string       `json:"purpose"`
	Question string       `json:"question"`
	Sources  []string     `json:"sources"`
	Pages    []VisionPage `json:"pages,omitempty"`
}

// Only authorized server-loaded derivatives reach the private model gateway.
type VisionPage struct {
	FileID   string        `json:"file_id"`
	Page     int           `json:"page"`
	SHA256   string        `json:"sha256"`
	PNG      string        `json:"png_base64"`
	Geometry *PageGeometry `json:"-"`
}

// Geometry stays on the application side; provider input contains only pixels.
type PageGeometry struct {
	TextOnly       bool    `json:"text_only"`
	OriginalWidth  float64 `json:"original_width"`
	OriginalHeight float64 `json:"original_height"`
	Width          int     `json:"width"`
	Height         int     `json:"height"`
}

type Event struct {
	Kind  string
	Text  string
	Usage *Usage
}

type Stream interface {
	Next(context.Context) (Event, error)
	Close() error
}

type Generator interface {
	Open(context.Context, Input) (Stream, error)
}

type Searcher interface {
	SearchMaterials(context.Context, identity.Principal, string, int) (materials.SearchResult, error)
}

type Repository interface {
	Create(context.Context, identity.Principal) (string, error)
	Owns(context.Context, identity.Principal, string) error
	Begin(context.Context, identity.Principal, string, string, string, bool, ...classscope.Reference) (Turn, bool, error)
	Get(context.Context, identity.Principal, string, string) (Turn, error)
	Append(context.Context, identity.Principal, Turn, int, string) (bool, error)
	End(context.Context, string, string) (Turn, error)
	Cancel(context.Context, identity.Principal, string, string) (bool, error)
}
