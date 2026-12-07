package main

// Helpers that reproduce the JavaScript semantics the original Express server
// relied on (String(), Number(), truthiness, .trim(), .length, Math.round,
// encodeURIComponent). Request bodies are decoded into map[string]any, so the
// values seen here are nil, bool, float64, string, []any or map[string]any.

import (
	"errors"
	"math"
	"strconv"
	"strings"
	"time"
	"unicode"
)

// jsTrim mirrors String.prototype.trim.
func jsTrim(s string) string {
	return strings.TrimFunc(s, func(r rune) bool {
		return unicode.IsSpace(r) || r == 0xFEFF
	})
}

// jsLen mirrors String.prototype.length (UTF-16 code units), so Bengali names
// pass the same "at least N characters" checks as before.
func jsLen(s string) int {
	n := 0
	for _, r := range s {
		if r >= 0x10000 {
			n += 2
		} else {
			n++
		}
	}
	return n
}

// jsString mirrors String(v).
func jsString(v any) string {
	switch x := v.(type) {
	case nil:
		return "null"
	case string:
		return x
	case bool:
		if x {
			return "true"
		}
		return "false"
	case float64:
		return jsNumberString(x)
	case []any:
		parts := make([]string, len(x))
		for i, e := range x {
			if e != nil {
				parts[i] = jsString(e)
			}
		}
		return strings.Join(parts, ",")
	default:
		return "[object Object]"
	}
}

// strField mirrors String(v ?? ”).
func strField(v any) string {
	if v == nil {
		return ""
	}
	return jsString(v)
}

func jsNumberString(f float64) string {
	switch {
	case math.IsNaN(f):
		return "NaN"
	case math.IsInf(f, 1):
		return "Infinity"
	case math.IsInf(f, -1):
		return "-Infinity"
	case f == 0:
		return "0"
	}
	a := math.Abs(f)
	if a >= 1e-6 && a < 1e21 {
		return strconv.FormatFloat(f, 'f', -1, 64)
	}
	s := strconv.FormatFloat(f, 'e', -1, 64)
	mant, exp, _ := strings.Cut(s, "e")
	digits := strings.TrimLeft(exp[1:], "0")
	if digits == "" {
		digits = "0"
	}
	return mant + "e" + exp[:1] + digits
}

// jsNumber mirrors Number(v). A missing key and JSON null both arrive as nil,
// which Number() turns into NaN and 0 respectively; every caller treats those
// two outcomes the same way, so nil maps to 0.
func jsNumber(v any) float64 {
	switch x := v.(type) {
	case nil:
		return 0
	case bool:
		if x {
			return 1
		}
		return 0
	case float64:
		return x
	case string:
		return jsStringToNumber(x)
	case []any:
		return jsStringToNumber(jsString(x))
	default:
		return math.NaN()
	}
}

func jsStringToNumber(s string) float64 {
	t := jsTrim(s)
	if t == "" {
		return 0
	}
	switch t {
	case "Infinity", "+Infinity":
		return math.Inf(1)
	case "-Infinity":
		return math.Inf(-1)
	}
	if len(t) > 2 && t[0] == '0' {
		base := 0
		switch t[1] {
		case 'x', 'X':
			base = 16
		case 'o', 'O':
			base = 8
		case 'b', 'B':
			base = 2
		}
		if base != 0 {
			n, err := strconv.ParseUint(t[2:], base, 64)
			if err != nil {
				return math.NaN()
			}
			return float64(n)
		}
	}
	for _, r := range t {
		if !strings.ContainsRune("0123456789+-.eE", r) {
			return math.NaN()
		}
	}
	f, err := strconv.ParseFloat(t, 64)
	if err != nil && !errors.Is(err, strconv.ErrRange) {
		return math.NaN()
	}
	return f
}

func jsTruthy(v any) bool {
	switch x := v.(type) {
	case nil:
		return false
	case bool:
		return x
	case float64:
		return x != 0 && !math.IsNaN(x)
	case string:
		return x != ""
	default:
		return true
	}
}

// jsOr mirrors a || b || c: the first truthy value, else the last one.
func jsOr(vals ...any) any {
	for _, v := range vals {
		if jsTruthy(v) {
			return v
		}
	}
	return vals[len(vals)-1]
}

// strOrNil turns a Go "unset" string into nil so it can take part in jsOr.
func strOrNil(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func jsRound(f float64) float64 {
	if math.IsNaN(f) || math.IsInf(f, 0) {
		return f
	}
	return math.Floor(f + 0.5)
}

func isFinite(f float64) bool {
	return !math.IsNaN(f) && !math.IsInf(f, 0)
}

func clampExperience(f float64) float64 {
	r := jsRound(f)
	if math.IsNaN(r) {
		r = 0
	}
	r = math.Max(0, math.Min(60, r))
	if r == 0 {
		r = 0 // normalise -0
	}
	return r
}

// encodeURIComponent mirrors the JavaScript global of the same name.
func encodeURIComponent(s string) string {
	const hexDigits = "0123456789ABCDEF"
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c >= 'A' && c <= 'Z' || c >= 'a' && c <= 'z' || c >= '0' && c <= '9' ||
			strings.IndexByte("-_.!~*'()", c) >= 0 {
			b.WriteByte(c)
			continue
		}
		b.WriteByte('%')
		b.WriteByte(hexDigits[c>>4])
		b.WriteByte(hexDigits[c&15])
	}
	return b.String()
}

// isoNow / isoTime mirror Date.prototype.toISOString.
func isoNow() string { return isoTime(time.Now()) }

func isoTime(t time.Time) string {
	return t.UTC().Format("2006-01-02T15:04:05.000Z")
}

func toAsciiDigits(raw string) string {
	return strings.Map(func(r rune) rune {
		if r >= '০' && r <= '৯' {
			return '0' + (r - '০')
		}
		return r
	}, raw)
}

func normalizePhone(raw string) string {
	trimmed := jsTrim(toAsciiDigits(raw))
	if strings.ToLower(trimmed) == "admin" {
		return "admin"
	}
	digits := strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) || r == 0xFEFF || r == '-' || r == '(' || r == ')' {
			return -1
		}
		return r
	}, trimmed)
	n := jsLen(digits)
	switch {
	case strings.HasPrefix(digits, "+8801") && n == 14:
		return digits[3:]
	case strings.HasPrefix(digits, "8801") && n == 13:
		return digits[2:]
	case n == 10 && strings.HasPrefix(digits, "1"):
		return "0" + digits
	}
	return digits
}
