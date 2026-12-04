package externalmcp

import (
	"bytes"
	"encoding/json"
	"github.com/zwh9616/campus-claw-plus/backend/internal/strictjson"
	"math"
	"unicode/utf8"
)

// Unsupported constraints reject the tool rather than silently broadening it.
type schema struct {
	Type        string                     `json:"type"`
	Description string                     `json:"description,omitempty"`
	Title       string                     `json:"title,omitempty"`
	Properties  map[string]json.RawMessage `json:"properties,omitempty"`
	Required    []string                   `json:"required,omitempty"`
	Additional  *bool                      `json:"additionalProperties,omitempty"`
	Enum        []any                      `json:"enum,omitempty"`
	Minimum     *float64                   `json:"minimum,omitempty"`
	Maximum     *float64                   `json:"maximum,omitempty"`
	MinLength   *int                       `json:"minLength,omitempty"`
	MaxLength   *int                       `json:"maxLength,omitempty"`
	Items       json.RawMessage            `json:"items,omitempty"`
	MinItems    *int                       `json:"minItems,omitempty"`
	MaxItems    *int                       `json:"maxItems,omitempty"`
}

func parseSchema(raw []byte, depth int) (schema, bool) {
	var s schema
	if len(raw) > 8192 || depth > 3 || strictjson.Decode(raw, &s) != nil || len(s.Description) > 1500 || len(s.Title) > 160 || len(s.Enum) > 32 {
		return s, false
	}
	if s.Minimum != nil && s.Maximum != nil && *s.Minimum > *s.Maximum {
		return s, false
	}
	for _, n := range []*int{s.MinLength, s.MaxLength, s.MinItems, s.MaxItems} {
		if n != nil && (*n < 0 || *n > 2048) {
			return s, false
		}
	}
	if s.MinLength != nil && s.MaxLength != nil && *s.MinLength > *s.MaxLength || s.MinItems != nil && s.MaxItems != nil && *s.MinItems > *s.MaxItems {
		return s, false
	}
	switch s.Type {
	case "object":
		if len(s.Properties) > 16 || s.Additional != nil && *s.Additional {
			return s, false
		}
		seen := map[string]bool{}
		for _, k := range s.Required {
			if _, ok := s.Properties[k]; !ok || seen[k] {
				return s, false
			}
			seen[k] = true
		}
		for k, v := range s.Properties {
			if !namePattern.MatchString(k) {
				return s, false
			}
			if _, ok := parseSchema(v, depth+1); !ok {
				return s, false
			}
		}
	case "array":
		if len(s.Items) == 0 {
			return s, false
		}
		if _, ok := parseSchema(s.Items, depth+1); !ok {
			return s, false
		}
	case "string", "integer", "number", "boolean":
	default:
		return s, false
	}
	// Do not accept constraints attached to the wrong type.
	if s.Type != "object" && (s.Properties != nil || s.Required != nil || s.Additional != nil) || s.Type != "array" && (s.Items != nil || s.MinItems != nil || s.MaxItems != nil) || s.Type != "string" && (s.MinLength != nil || s.MaxLength != nil) || s.Type != "number" && s.Type != "integer" && (s.Minimum != nil || s.Maximum != nil) {
		return s, false
	}
	return s, true
}
func validSchema(raw []byte) bool { s, ok := parseSchema(raw, 0); return ok && s.Type == "object" }
func validArguments(raw []byte, args map[string]any) bool {
	b, e := json.Marshal(args)
	if e != nil || len(b) > 8192 || args == nil {
		return false
	}
	return match(raw, args, 0)
}
func match(raw []byte, value any, depth int) bool {
	s, ok := parseSchema(raw, depth)
	if !ok {
		return false
	}
	if len(s.Enum) > 0 {
		found := false
		v, _ := json.Marshal(value)
		for _, x := range s.Enum {
			b, _ := json.Marshal(x)
			if bytes.Equal(b, v) {
				found = true
			}
		}
		if !found {
			return false
		}
	}
	switch s.Type {
	case "object":
		v, ok := value.(map[string]any)
		if !ok {
			return false
		}
		for _, k := range s.Required {
			if _, ok = v[k]; !ok {
				return false
			}
		}
		for k, x := range v {
			r, ok := s.Properties[k]
			if !ok || !match(r, x, depth+1) {
				return false
			}
		}
	case "array":
		v, ok := value.([]any)
		if !ok || len(v) > 32 || s.MinItems != nil && len(v) < *s.MinItems || s.MaxItems != nil && len(v) > *s.MaxItems {
			return false
		}
		for _, x := range v {
			if !match(s.Items, x, depth+1) {
				return false
			}
		}
	case "string":
		v, ok := value.(string)
		n := utf8.RuneCountInString(v)
		if !ok || !utf8.ValidString(v) || n > 2048 || s.MinLength != nil && n < *s.MinLength || s.MaxLength != nil && n > *s.MaxLength {
			return false
		}
	case "boolean":
		if _, ok := value.(bool); !ok {
			return false
		}
	case "number", "integer":
		v, ok := value.(float64)
		if !ok || math.IsNaN(v) || math.IsInf(v, 0) || s.Type == "integer" && math.Trunc(v) != v || s.Minimum != nil && v < *s.Minimum || s.Maximum != nil && v > *s.Maximum {
			return false
		}
	}
	return true
}

// ValidArguments exposes the exact same bounded schema validation used at send time.
func ValidArguments(schema []byte, args map[string]any) bool { return validArguments(schema, args) }
