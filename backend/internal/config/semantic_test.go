package config

import (
	"strings"
	"testing"
)

func TestSemanticConsumersAreFixedAndBackendOnly(t *testing.T) {
	for _, values := range []map[string]string{{}, {"MODEL_GATEWAY_URL": "http://model-gateway:8093"}, {"MODEL_GATEWAY_URL": "http://model-gateway:8093/", "MODEL_GATEWAY_TOKEN": strings.Repeat("a", 64)}, {"MODEL_GATEWAY_URL": "http://model-gateway:8093", "MODEL_GATEWAY_TOKEN": strings.Repeat("A", 64)}, {"MODEL_GATEWAY_URL": "http://model-gateway:8093", "MODEL_GATEWAY_TOKEN": strings.Repeat("a", 63)}} {
		_, err := ReadSemantic(func(key string) (string, bool) {
			if key != "MODEL_GATEWAY_URL" && key != "MODEL_GATEWAY_TOKEN" {
				t.Fatal("read another consumer")
			}
			v, ok := values[key]
			return v, ok
		})
		if err == nil {
			t.Fatal("invalid private configuration")
		}
	}
	values := map[string]string{"MODEL_GATEWAY_URL": "http://model-gateway:8093", "MODEL_GATEWAY_TOKEN": strings.Repeat("a", 64)}
	if cfg, err := ReadSemantic(func(key string) (string, bool) { v, ok := values[key]; return v, ok }); err != nil || cfg.Token != values["MODEL_GATEWAY_TOKEN"] {
		t.Fatal("valid backend configuration", err)
	}
}
