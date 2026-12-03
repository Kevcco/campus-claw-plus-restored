package semantic

import (
	"context"
	"math/big"
	"regexp"
	"strconv"
	"strings"
)

// The embedding profile stays immutable. RetrievalPolicyID is independently
// bound into the complete source manifest, so old heads cannot silently acquire
// a new refusal rule. Publishing this policy requires an explicit rebuild job.
const RetrievalPolicyID = "01780bdd6cd1c0d0908ed0bb2a65005ab1516159bcfe37fd06442afc8d65e2ee"

var numberTokens = regexp.MustCompile(`[a-z]+|(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:e[+-]?[0-9]+)?(?:/[0-9]+)?|%|-`)
var cardinalNumbers = map[string]int64{"zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16, "seventeen": 17, "eighteen": 18, "nineteen": 19, "twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "sixty": 60, "seventy": 70, "eighty": 80, "ninety": 90}
var fractionWords = map[string]int64{"half": 2, "halves": 2, "third": 3, "thirds": 3, "fourth": 4, "fourths": 4, "fifth": 5, "fifths": 5, "sixth": 6, "sixths": 6, "tenth": 10, "tenths": 10}

func asciiIdentifier(b byte) bool { return b >= 'a' && b <= 'z' || b >= '0' && b <= '9' || b == '_' }

// exactNumber never rounds decimal constraints through float64. Very large
// exponents are retained as literal constraints instead of allocating enormous
// powers. No numeric constraint is inferred by doing arithmetic on evidence.
func exactNumber(s string) *big.Rat {
	if at := strings.IndexByte(s, 'e'); at >= 0 {
		exponent, err := strconv.Atoi(s[at+1:])
		if err != nil || exponent < -1000 || exponent > 1000 {
			return nil
		}
		base, ok := new(big.Rat).SetString(s[:at])
		if !ok {
			return nil
		}
		power := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(max(exponent, -exponent))), nil)
		if exponent >= 0 {
			return base.Mul(base, new(big.Rat).SetInt(power))
		}
		return base.Quo(base, new(big.Rat).SetInt(power))
	}
	n, ok := new(big.Rat).SetString(s)
	if !ok {
		return nil
	}
	return n
}

func explicitNumbers(text string) map[string]bool {
	text = strings.ToLower(text)
	positions := numberTokens.FindAllStringIndex(text, -1)
	out := map[string]bool{}
	for i := 0; i < len(positions); i++ {
		pos := positions[i]
		word := text[pos[0]:pos[1]]
		if pos[0] > 0 && asciiIdentifier(text[pos[0]-1]) || pos[1] < len(text) && asciiIdentifier(text[pos[1]]) {
			continue
		}
		var value *big.Rat
		if word == "half" || word == "halves" {
			value = big.NewRat(1, 2)
		} else if integer, ok := cardinalNumbers[word]; ok {
			value = new(big.Rat).SetInt64(integer)
			next := i + 1
			if next < len(positions) && text[positions[next][0]:positions[next][1]] == "-" {
				next++
			}
			if next < len(positions) {
				suffix := text[positions[next][0]:positions[next][1]]
				separator := text[pos[1]:positions[next][0]]
				adjacent := strings.Trim(separator, " \t\r\n-") == ""
				if denominator, ok := fractionWords[suffix]; ok && adjacent {
					value.Quo(value, new(big.Rat).SetInt64(denominator))
					i = next
				} else if unit, ok := cardinalNumbers[suffix]; ok && integer >= 20 && integer%10 == 0 && unit > 0 && unit < 10 && adjacent {
					value.SetInt64(integer + unit)
					i = next
				}
			}
		} else if word != "-" && word != "%" && (word[0] >= '0' && word[0] <= '9' || word[0] == '.') {
			value = exactNumber(word)
			// A preceding minus is a sign only at a value boundary, not in n-1 or a date.
			if value != nil && pos[0] > 0 && text[pos[0]-1] == '-' && (pos[0] == 1 || !asciiIdentifier(text[pos[0]-2]) && text[pos[0]-2] != '.') {
				value.Neg(value)
			}
			if value == nil {
				out["literal:"+word] = true
				continue
			}
		} else {
			continue
		}
		next := i + 1
		if next < len(positions) {
			suffix := text[positions[next][0]:positions[next][1]]
			if (suffix == "percent" || suffix == "%") && strings.TrimSpace(text[positions[i][1]:positions[next][0]]) == "" {
				value.Quo(value, big.NewRat(100, 1))
				i = next
			}
		}
		out[value.RatString()] = true
	}
	return out
}

func supportedNumbers(query map[string]bool, candidates []Candidate, evidence []int) bool {
	found := map[string]bool{}
	for _, index := range evidence {
		for value := range explicitNumbers(candidates[index].Quote) {
			found[value] = true
		}
	}
	for value := range query {
		if !found[value] {
			return false
		}
	}
	return true
}

// rankWithPolicy composes the new refusal rule with the unchanged calibrated
// rank kernel. Its top-ten evidence is independent of the caller's topK. Literal
// hybrid matches retain their existing semantics. Every vector is validated by
// the base kernel before a refusal can become an empty successful result.
func rankWithPolicy(ctx context.Context, query string, mode Mode, topK int, candidates []Candidate, queryVector Vector, observation *RankObservation) ([]int, error) {
	numbers := explicitNumbers(query)
	if len(numbers) == 0 {
		return rank(ctx, query, mode, topK, candidates, queryVector, observation)
	}
	var probe RankObservation
	evidence, err := rank(ctx, query, VectorMode, 10, candidates, queryVector, &probe)
	if err != nil {
		return nil, err
	}
	if len(evidence) == 0 || supportedNumbers(numbers, candidates, evidence) {
		return rank(ctx, query, mode, topK, candidates, queryVector, observation)
	}
	// Validate the caller's requested mode and bounds even on the refusal path.
	if _, err = rank(ctx, query, mode, topK, candidates, queryVector, nil); err != nil {
		return nil, err
	}
	selected := []int{}
	if mode == HybridMode {
		for i, c := range candidates {
			if strings.Contains(c.Quote, query) {
				selected = append(selected, i)
				if len(selected) == topK {
					break
				}
			}
		}
	}
	if observation != nil {
		probe.Decision = "unsupported_numbers"
		probe.SelectedCount = len(selected)
		*observation = probe
	}
	return selected, nil
}
