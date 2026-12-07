package main

// Request/response plumbing: JSON bodies, multipart uploads, cookies,
// sessions, CSRF check and role guards. Each piece mirrors the Express
// middleware it replaces (express.json, multer, cookie-parser, verifyCsrf,
// requireAuth, requireRole).

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

const (
	sessionMaxAge    = 7 * 24 * time.Hour
	jsonLimitDefault = 1 << 20 // express.json({ limit: '1mb' })
	jsonLimitWorker  = 5 << 20 // register-worker accepts '5mb'
	maxUploadBytes   = 10 << 20
	maxFieldBytes    = 1 << 20 // multer's default fieldSize
)

var (
	bdPhoneRe       = regexp.MustCompile(`^01\d{9}$`)
	safeFilenameRe  = regexp.MustCompile(`^[a-zA-Z0-9._-]+$`)
	allowedImageExt = regexp.MustCompile(`(?i)\.(jpe?g|png|webp|gif|bmp|avif|jfif|heic|heif)$`)
	paymentNumberRe = regexp.MustCompile(`^[\d+\-\s]{7,20}$`)
)

// ---------------- responses ----------------

type apiError struct {
	Error string `json:"error"`
	Field string `json:"field,omitempty"`
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		http.Error(w, `{"error":"Internal server error."}`, http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(bytes.TrimRight(buf.Bytes(), "\n"))
}

func writeErr(w http.ResponseWriter, status int, msg string, field ...string) {
	e := apiError{Error: msg}
	if len(field) > 0 {
		e.Field = field[0]
	}
	writeJSON(w, status, e)
}

func writeSaveFailed(w http.ResponseWriter) {
	writeErr(w, http.StatusInternalServerError, "Could not save changes. Please try again.")
}

// ---------------- request bodies ----------------

// Body is a decoded request body (JSON object or multipart text fields).
type Body map[string]any

func (b Body) has(k string) bool { _, ok := b[k]; return ok }
func (b Body) get(k string) any  { return b[k] }

// str mirrors String(req.body?.k ?? ”).
func (b Body) str(k string) string { return strField(b[k]) }

// trimmed mirrors String(req.body?.k ?? ”).trim().
func (b Body) trimmed(k string) string { return jsTrim(b.str(k)) }

func mediaType(r *http.Request) string {
	mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil {
		return ""
	}
	return strings.ToLower(mt)
}

func isJSONRequest(r *http.Request) bool      { return mediaType(r) == "application/json" }
func isMultipartRequest(r *http.Request) bool { return mediaType(r) == "multipart/form-data" }

// readJSONBody behaves like express.json(): non-JSON requests get an empty
// body; oversized or malformed JSON is rejected. It returns false after
// writing an error response.
func readJSONBody(w http.ResponseWriter, r *http.Request, limit int64) (Body, bool) {
	if !isJSONRequest(r) {
		return Body{}, true
	}
	data, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
	if err != nil {
		writeErr(w, http.StatusBadRequest, "Could not read request body.")
		return nil, false
	}
	if int64(len(data)) > limit {
		writeErr(w, http.StatusRequestEntityTooLarge, "Uploaded photo is too large. Please pick a smaller JPG or PNG image.")
		return nil, false
	}
	trimmed := bytes.TrimSpace(data)
	if len(trimmed) == 0 {
		return Body{}, true
	}
	if trimmed[0] != '{' && trimmed[0] != '[' {
		writeErr(w, http.StatusBadRequest, "Invalid JSON request body.")
		return nil, false
	}
	var v any
	if err := json.Unmarshal(trimmed, &v); err != nil {
		writeErr(w, http.StatusBadRequest, "Invalid JSON request body.")
		return nil, false
	}
	if m, ok := v.(map[string]any); ok {
		return Body(m), true
	}
	return Body{}, true // a JSON array has no named fields
}

// ---------------- multipart uploads (multer equivalent) ----------------

type uploadField struct {
	Dir    string
	Prefix string
}

type savedFile struct {
	Filename string
	Path     string
}

type uploadError struct {
	Code    string // "LIMIT_FILE_SIZE", "LIMIT_UNEXPECTED_FILE", ... or ""
	Message string
}

var uploadExtByMime = map[string]string{
	"image/jpeg": ".jpg",
	"image/jpg":  ".jpg",
	"image/png":  ".png",
	"image/webp": ".webp",
	"image/gif":  ".gif",
	"image/avif": ".avif",
	"image/bmp":  ".bmp",
}

func removeSaved(files map[string]savedFile) {
	for _, f := range files {
		_ = os.Remove(f.Path)
	}
}

// parseMultipart reads a multipart/form-data request, saving at most one
// image per allowed file field. Text fields become Body entries (repeated
// names become arrays, like multer). On error every saved file is removed.
func parseMultipart(r *http.Request, fields map[string]uploadField) (Body, map[string]savedFile, *uploadError) {
	body := Body{}
	files := map[string]savedFile{}
	mr, err := r.MultipartReader()
	if err != nil {
		return nil, nil, &uploadError{Message: "Multipart: Boundary not found"}
	}
	fail := func(e *uploadError) (Body, map[string]savedFile, *uploadError) {
		removeSaved(files)
		return nil, nil, e
	}
	for {
		part, err := mr.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			return fail(&uploadError{Message: "Unexpected end of form"})
		}
		name := part.FormName()
		_, params, _ := mime.ParseMediaType(part.Header.Get("Content-Disposition"))
		originalName, isFile := params["filename"]
		if name == "" {
			part.Close()
			continue
		}

		if !isFile {
			data, err := io.ReadAll(io.LimitReader(part, maxFieldBytes+1))
			part.Close()
			if err != nil {
				return fail(&uploadError{Message: "Unexpected end of form"})
			}
			if len(data) > maxFieldBytes {
				return fail(&uploadError{Code: "LIMIT_FIELD_VALUE", Message: "Field value too long"})
			}
			value := string(data)
			switch existing := body[name].(type) {
			case nil:
				body[name] = value
			case []any:
				body[name] = append(existing, value)
			default:
				body[name] = []any{existing, value}
			}
			continue
		}

		spec, allowed := fields[name]
		if _, dup := files[name]; !allowed || dup {
			part.Close()
			return fail(&uploadError{Code: "LIMIT_UNEXPECTED_FILE", Message: "Unexpected field"})
		}
		mimeType := strings.ToLower(part.Header.Get("Content-Type"))
		isImageMime := strings.HasPrefix(mimeType, "image/") && mimeType != "image/svg+xml"
		isImageExt := allowedImageExt.MatchString(originalName)
		if !isImageMime && !(isImageExt && (mimeType == "" || mimeType == "application/octet-stream")) {
			part.Close()
			return fail(&uploadError{Message: "Only raster image files (JPG, PNG, WEBP) are allowed."})
		}

		origExt := strings.ToLower(filepath.Ext(originalName))
		safeOrigExt := ""
		switch origExt {
		case ".jpg", ".png", ".webp", ".gif", ".avif", ".bmp":
			safeOrigExt = origExt
		case ".jpeg":
			safeOrigExt = ".jpg"
		}
		ext := uploadExtByMime[mimeType]
		if ext == "" {
			ext = safeOrigExt
		}
		if ext == "" {
			ext = ".jpg"
		}
		filename := spec.Prefix + "_" + randomHex(8) + ext
		if err := os.MkdirAll(spec.Dir, 0o755); err != nil {
			part.Close()
			return fail(&uploadError{Message: "Could not store uploaded photo."})
		}
		fullPath := filepath.Join(spec.Dir, filename)
		out, err := os.Create(fullPath)
		if err != nil {
			part.Close()
			return fail(&uploadError{Message: "Could not store uploaded photo."})
		}
		n, copyErr := io.Copy(out, io.LimitReader(part, maxUploadBytes+1))
		out.Close()
		part.Close()
		if n > maxUploadBytes {
			_ = os.Remove(fullPath)
			return fail(&uploadError{Code: "LIMIT_FILE_SIZE", Message: "File too large"})
		}
		if copyErr != nil {
			_ = os.Remove(fullPath)
			return fail(&uploadError{Message: "Unexpected end of form"})
		}
		files[name] = savedFile{Filename: filename, Path: fullPath}
	}
	return body, files, nil
}

// ---------------- cookies ----------------

func setSessionCookie(w http.ResponseWriter, token string) {
	w.Header().Add("Set-Cookie", fmt.Sprintf(
		"sh_session=%s; Path=/; Max-Age=%d; HttpOnly; Secure; SameSite=None; Partitioned",
		encodeURIComponent(token), int(sessionMaxAge.Seconds())))
}

func clearSessionCookie(w http.ResponseWriter) {
	w.Header().Add("Set-Cookie", "sh_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned")
}

func setLangCookie(w http.ResponseWriter, lang string) {
	w.Header().Add("Set-Cookie", "sh_lang="+lang+"; Path=/; Max-Age=31536000; Secure; SameSite=None; Partitioned")
}

// readCookie parses cookies leniently, like the cookie-parser package (first
// occurrence wins, values are URI-decoded).
func readCookie(r *http.Request, name string) (string, bool) {
	for _, header := range r.Header.Values("Cookie") {
		for _, pair := range strings.Split(header, ";") {
			k, v, ok := strings.Cut(pair, "=")
			if !ok || strings.TrimSpace(k) != name {
				continue
			}
			v = strings.TrimSpace(v)
			if len(v) >= 2 && v[0] == '"' && v[len(v)-1] == '"' {
				v = v[1 : len(v)-1]
			}
			if dec, err := url.PathUnescape(v); err == nil {
				v = dec
			}
			return v, true
		}
	}
	return "", false
}

func readLangCookie(r *http.Request) string {
	if v, _ := readCookie(r, "sh_lang"); v == "bn" {
		return "bn"
	}
	return "en"
}

// ---------------- sessions & guards ----------------

func extractSessionToken(r *http.Request) string {
	if auth := r.Header.Get("Authorization"); strings.HasPrefix(auth, "Bearer ") {
		if bearer := jsTrim(auth[7:]); bearer != "" {
			return bearer
		}
	}
	v, _ := readCookie(r, "sh_session")
	return v
}

// authUser returns a copy of the signed-in, unblocked user.
func (a *App) authUser(r *http.Request) (UserRecord, bool) {
	token := extractSessionToken(r)
	if token == "" {
		return UserRecord{}, false
	}
	var user UserRecord
	found := false
	a.store.Read(func(db *DB) {
		for _, s := range db.Sessions {
			if s.Token != token {
				continue
			}
			if exp, err := time.Parse(time.RFC3339Nano, s.ExpiresAt); err == nil && exp.Before(time.Now()) {
				return
			}
			if u := db.findUser(s.UserID); u != nil && !u.Blocked {
				user, found = u.clone(), true
			}
			return
		}
	})
	return user, found
}

type authedHandler func(w http.ResponseWriter, r *http.Request, user UserRecord)

func (a *App) requireAuth(h authedHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user, ok := a.authUser(r)
		if !ok {
			writeErr(w, http.StatusUnauthorized, "Please sign in to continue.")
			return
		}
		h(w, r, user)
	}
}

func (a *App) requireRole(role string, h authedHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user, ok := a.authUser(r)
		if !ok {
			writeErr(w, http.StatusUnauthorized, "Please sign in to continue.")
			return
		}
		if user.Role != role {
			writeErr(w, http.StatusForbidden, "Access denied for your account role.")
			return
		}
		h(w, r, user)
	}
}

// csrfOK mirrors verifyCsrf: state-changing /api requests must carry the
// X-Requested-With: ServiceHub header or a same-origin Origin header.
func csrfOK(r *http.Request) bool {
	switch r.Method {
	case http.MethodGet, http.MethodHead, http.MethodOptions:
		return true
	}
	if r.Header.Get("X-Requested-With") == "ServiceHub" {
		return true
	}
	origin := r.Header.Get("Origin")
	host := r.Header.Get("X-Forwarded-Host")
	if host == "" {
		host = r.Host
	}
	if origin == "" || host == "" {
		return false
	}
	u, err := url.Parse(origin)
	if err != nil || u.Host == "" {
		return false
	}
	originHost := strings.ToLower(u.Host)
	if (u.Scheme == "http" && strings.HasSuffix(originHost, ":80")) ||
		(u.Scheme == "https" && strings.HasSuffix(originHost, ":443")) {
		originHost = originHost[:strings.LastIndexByte(originHost, ':')]
	}
	return originHost == host
}

// ---------------- files ----------------

func sendSafeFile(w http.ResponseWriter, r *http.Request, baseDir, filename string) {
	if !safeFilenameRe.MatchString(filename) || strings.Contains(filename, "..") {
		writeErr(w, http.StatusBadRequest, "Invalid filename.")
		return
	}
	base, err := filepath.Abs(baseDir)
	if err != nil {
		writeErr(w, http.StatusForbidden, "Forbidden path.")
		return
	}
	full := filepath.Join(base, filename)
	if !strings.HasPrefix(full, base+string(filepath.Separator)) {
		writeErr(w, http.StatusForbidden, "Forbidden path.")
		return
	}
	f, err := os.Open(full)
	if err != nil {
		writeErr(w, http.StatusNotFound, "File not found.")
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || info.IsDir() {
		writeErr(w, http.StatusNotFound, "File not found.")
		return
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "public, max-age=0")
	http.ServeContent(w, r, filename, info.ModTime(), f)
}
