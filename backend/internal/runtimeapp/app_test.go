package runtimeapp

import (
	"context"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"io"
	"log/slog"
	"strings"
	"testing"
	"time"
)

func TestInvalidParserConfigurationFailsBeforeDatabase(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	for _, values := range []map[string]string{{}, {"DOCUMENT_PARSER_URL": "http://document-parser:8091"}, {"DOCUMENT_PARSER_TOKEN": "bad"}} {
		h, close, e := New(context.Background(), func(k string) (string, bool) {
			if k != "DOCUMENT_PARSER_URL" && k != "DOCUMENT_PARSER_TOKEN" {
				t.Fatal("opened identity/database before parser config validation")
			}
			v, ok := values[k]
			return v, ok
		}, logger)
		if e == nil || h != nil || close != nil {
			t.Fatal("invalid runtime configuration accepted")
		}
	}
}

func TestOCRConfigurationAndIndependentTokenCheckedBeforeDatabase(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	parserToken := base64.RawURLEncoding.EncodeToString(make([]byte, 32))
	for _, extra := range []map[string]string{
		{},
		{"DOCUMENT_OCR_URL": "http://document-ocr:8092", "DOCUMENT_OCR_TOKEN": "invalid"},
		{"DOCUMENT_OCR_URL": "http://document-ocr:8092", "DOCUMENT_OCR_TOKEN": parserToken},
	} {
		values := map[string]string{"DOCUMENT_PARSER_URL": "http://document-parser:8091", "DOCUMENT_PARSER_TOKEN": parserToken}
		for key, value := range extra {
			values[key] = value
		}
		h, close, err := NewOCR(context.Background(), func(key string) (string, bool) {
			if key != "DOCUMENT_PARSER_URL" && key != "DOCUMENT_PARSER_TOKEN" && key != "DOCUMENT_OCR_URL" && key != "DOCUMENT_OCR_TOKEN" {
				t.Fatal("read database/identity before validating OCR configuration")
			}
			value, ok := values[key]
			return value, ok
		}, logger)
		if err == nil || h != nil || close != nil {
			t.Fatal("invalid B configuration accepted")
		}
	}
}

func TestSemanticConfigurationAndIndependentKeyMaterialPrecedeDatabase(t *testing.T) {
	parserKey := make([]byte, 32)
	ocrKey := make([]byte, 32)
	for i := range ocrKey {
		ocrKey[i] = 1
	}
	for _, model := range []map[string]string{{}, {"MODEL_GATEWAY_URL": "http://model-gateway:8093", "MODEL_GATEWAY_TOKEN": "bad"}, {"MODEL_GATEWAY_URL": "http://model-gateway:8093", "MODEL_GATEWAY_TOKEN": hex.EncodeToString(parserKey)}, {"MODEL_GATEWAY_URL": "http://model-gateway:8093", "MODEL_GATEWAY_TOKEN": hex.EncodeToString(ocrKey)}} {
		values := map[string]string{"DOCUMENT_PARSER_URL": "http://document-parser:8091", "DOCUMENT_PARSER_TOKEN": base64.RawURLEncoding.EncodeToString(parserKey), "DOCUMENT_OCR_URL": "http://document-ocr:8092", "DOCUMENT_OCR_TOKEN": base64.RawURLEncoding.EncodeToString(ocrKey)}
		for k, v := range model {
			values[k] = v
		}
		h, close, err := NewSemantic(context.Background(), func(key string) (string, bool) {
			if !strings.HasPrefix(key, "DOCUMENT_") && key != "MODEL_GATEWAY_URL" && key != "MODEL_GATEWAY_TOKEN" {
				t.Fatal("read identity/database before semantic config")
			}
			v, ok := values[key]
			return v, ok
		}, slog.New(slog.NewJSONHandler(io.Discard, nil)))
		if err == nil || h != nil || close != nil {
			t.Fatal("invalid prepared9 configuration accepted")
		}
	}
}

func TestWorkerSupervisionRecoversFailureAndStopsOnRootCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	calls, done := make(chan int, 3), make(chan struct{})
	go func() {
		defer close(done)
		n := 0
		supervise(ctx, logger, "ocr_worker", func(callCtx context.Context) error {
			n++
			calls <- n
			if n == 1 {
				return errors.New("synthetic database outage")
			}
			<-callCtx.Done()
			return callCtx.Err()
		})
	}()
	for want := 1; want <= 2; want++ {
		select {
		case got := <-calls:
			if got != want {
				t.Fatal("unexpected restart order")
			}
		case <-time.After(4 * time.Second):
			t.Fatal("worker did not recover from interruption")
		}
	}
	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("worker supervision did not stop")
	}
	select {
	case <-calls:
		t.Fatal("worker restarted after cancellation")
	default:
	}
}
