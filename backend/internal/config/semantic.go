package config

import (
	"encoding/hex"
	"errors"
)

type Semantic struct{ URL, Token string }

// Only the two backend consumers; model/provider/ledger secrets stay outside.
func ReadSemantic(lookup func(string) (string, bool)) (Semantic, error) {
	url, _ := lookup("MODEL_GATEWAY_URL")
	token, _ := lookup("MODEL_GATEWAY_TOKEN")
	raw, err := hex.DecodeString(token)
	if url != "http://model-gateway:8093" || err != nil || len(raw) != 32 || hex.EncodeToString(raw) != token {
		return Semantic{}, errors.New("private semantic configuration invalid")
	}
	return Semantic{URL: url, Token: token}, nil
}
