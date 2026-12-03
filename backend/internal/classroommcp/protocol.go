// Package classroommcp implements the project's bounded classroom tool contract.
package classroommcp

import (
	"bytes"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"math/big"
	"mime"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
)

const (
	ProtocolVersion = "2025-11-25"
	Endpoint        = "http://mcp:8090/mcp"
	ArithmeticTool  = "check_arithmetic_step"
	maxText         = 8000
)

type request struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type protocolError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type response struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *protocolError  `json:"error,omitempty"`
}

type Content struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

type ToolResult struct {
	Content []Content `json:"content"`
	IsError bool      `json:"isError"`
}

type ToolDescriptor struct {
	Name        string          `json:"name"`
	Description string          `json:"description"`
	InputSchema json.RawMessage `json:"inputSchema"`
}

var arithmeticSchema = json.RawMessage(`{"type":"object","properties":{"question":{"type":"string","minLength":1,"maxLength":8000}},"required":["question"],"additionalProperties":false}`)

var arithmeticPattern = regexp.MustCompile(`^([+-]?[0-9]{1,9})[ \t]*([-+*/×÷−])[ \t]*([+-]?[0-9]{1,9})[ \t]*=[ \t]*([+-]?[0-9]{1,9})(?:[ \t]*/[ \t]*([1-9][0-9]{0,8}))?$`)
var rpcNumber = regexp.MustCompile(`^-?(0|[1-9][0-9]{0,18})$`)

func ValidToken(token string) bool {
	raw, err := hex.DecodeString(token)
	return err == nil && len(raw) == 32 && token == strings.ToLower(token)
}

func validText(text string) bool {
	return utf8.ValidString(text) && strings.TrimSpace(text) != "" && utf8.RuneCountInString(text) <= maxText
}

func descriptor() ToolDescriptor {
	return ToolDescriptor{Name: ArithmeticTool, Description: "核对一步加减乘除等式是否成立。", InputSchema: arithmeticSchema}
}

func NewServer(token string) (http.Handler, error) {
	if !ValidToken(token) {
		return nil, errors.New("MCP authentication configuration invalid")
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.URL.Path == "/health" && r.Method == http.MethodGet && r.URL.RawQuery == "" {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"status":"ok"}`))
			return
		}
		if r.URL.Path != "/mcp" || r.URL.RawQuery != "" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		if origins := r.Header.Values("Origin"); len(origins) > 1 || len(origins) == 1 && origins[0] != "http://mcp:8090" {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		auth := r.Header.Values("Authorization")
		if len(auth) != 1 || subtle.ConstantTimeCompare([]byte(auth[0]), []byte("Bearer "+token)) != 1 {
			w.Header().Set("WWW-Authenticate", "Bearer")
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if r.Method != http.MethodPost {
			w.Header().Set("Allow", "POST")
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		if versions := r.Header.Values("MCP-Protocol-Version"); len(versions) > 1 ||
			len(versions) == 1 && versions[0] != ProtocolVersion && versions[0] != "2025-03-26" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if err != nil || media != "application/json" || len(r.Header.Values("Content-Type")) != 1 {
			w.WriteHeader(http.StatusUnsupportedMediaType)
			return
		}
		raw, err := strictjson.Read(r.Body)
		if errors.Is(err, strictjson.ErrTooLarge) {
			w.WriteHeader(http.StatusRequestEntityTooLarge)
			return
		}
		if err != nil || !json.Valid(raw) {
			send(w, nil, nil, &protocolError{-32700, "Parse error"})
			return
		}
		var msg request
		if strictjson.Decode(raw, &msg) != nil || msg.JSONRPC != "2.0" || msg.Method == "" {
			send(w, nil, nil, &protocolError{-32600, "Invalid Request"})
			return
		}
		if len(msg.ID) == 0 && msg.Method == "notifications/initialized" && emptyParams(msg.Params) {
			w.WriteHeader(http.StatusAccepted)
			return
		}
		if !validID(msg.ID) {
			send(w, nil, nil, &protocolError{-32600, "Invalid Request"})
			return
		}
		out, fault := handle(msg)
		send(w, msg.ID, out, fault)
	}), nil
}

func validID(raw json.RawMessage) bool {
	if len(raw) == 0 {
		return false
	}
	if rpcNumber.Match(raw) {
		return true
	}
	var id string
	return raw[0] == '"' && json.Unmarshal(raw, &id) == nil && id != "" && len(id) <= 128
}

func emptyParams(raw json.RawMessage) bool {
	var obj struct{}
	return len(raw) == 0 || strictjson.Decode(raw, &obj) == nil
}

func handle(msg request) (any, *protocolError) {
	invalid := &protocolError{-32602, "Invalid params"}
	switch msg.Method {
	case "initialize":
		var p struct {
			Protocol     string          `json:"protocolVersion"`
			Capabilities json.RawMessage `json:"capabilities"`
			Info         json.RawMessage `json:"clientInfo"`
		}
		var info struct{ Name, Version string }
		if strictjson.Decode(msg.Params, &p) != nil || p.Protocol == "" ||
			!bytes.HasPrefix(bytes.TrimSpace(p.Capabilities), []byte("{")) ||
			json.Unmarshal(p.Info, &info) != nil || info.Name == "" || info.Version == "" {
			return nil, invalid
		}
		version := ProtocolVersion
		if p.Protocol == "2025-03-26" {
			version = p.Protocol
		}
		return map[string]any{"protocolVersion": version,
			"capabilities": map[string]any{"tools": map[string]bool{"listChanged": false}},
			"serverInfo":   map[string]string{"name": "campus-classroom-tools", "version": "1.0.0"}}, nil
	case "ping":
		if !emptyParams(msg.Params) {
			return nil, invalid
		}
		return struct{}{}, nil
	case "tools/list":
		if !emptyParams(msg.Params) {
			return nil, invalid
		}
		return map[string]any{"tools": []ToolDescriptor{descriptor()}}, nil
	case "tools/call":
		var p struct {
			Name      string `json:"name"`
			Arguments struct {
				Question string `json:"question"`
			} `json:"arguments"`
		}
		if strictjson.Decode(msg.Params, &p) != nil || p.Name != ArithmeticTool || !validText(p.Arguments.Question) {
			return nil, invalid
		}
		return checkArithmetic(p.Arguments.Question), nil
	default:
		return nil, &protocolError{-32601, "Method not found"}
	}
}

func send(w http.ResponseWriter, id json.RawMessage, result any, fault *protocolError) {
	w.Header().Set("Content-Type", "application/json")
	reply := response{JSONRPC: "2.0", ID: id, Error: fault}
	if fault == nil {
		reply.Result, _ = json.Marshal(result)
	}
	_ = json.NewEncoder(w).Encode(reply)
}

func checkArithmetic(text string) ToolResult {
	m := arithmeticPattern.FindStringSubmatch(strings.TrimSpace(text))
	reply := func(text string, failed bool) ToolResult {
		return ToolResult{Content: []Content{{Type: "text", Text: text}}, IsError: failed}
	}
	if len(m) == 0 {
		return reply("请填写一步整数算式，例如 2 + 3 = 5。", true)
	}
	numerator, _ := strconv.ParseInt(m[1], 10, 64)
	term, _ := strconv.ParseInt(m[3], 10, 64)
	right, _ := strconv.ParseInt(m[4], 10, 64)
	left := new(big.Rat).SetInt64(numerator)
	operand := new(big.Rat).SetInt64(term)
	denominator := int64(1)
	if m[5] != "" {
		denominator, _ = strconv.ParseInt(m[5], 10, 64)
	}
	want := new(big.Rat).SetFrac64(right, denominator)
	switch m[2] {
	case "+":
		left.Add(left, operand)
	case "-", "−":
		left.Sub(left, operand)
	case "*", "×":
		left.Mul(left, operand)
	case "/", "÷":
		if operand.Sign() == 0 {
			return reply("除数不能为零。", true)
		}
		left.Quo(left, operand)
	}
	if left.Cmp(want) == 0 {
		return reply("这一步成立。", false)
	}
	return reply("这一步两边不相等，请检查运算或符号。", false)
}
