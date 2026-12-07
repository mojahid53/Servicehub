package main

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// ---------------- PUBLIC & BOOTSTRAP ----------------

func (a *App) handleBootstrap(w http.ResponseWriter, r *http.Request) {
	user, signedIn := a.authUser(r)
	var resp map[string]any
	a.store.Read(func(db *DB) {
		verifiedWorkers, completedJobs := 0, 0
		for _, u := range db.Users {
			if u.Role == "worker" && u.ApprovalStatus == "approved" && !u.Blocked {
				verifiedWorkers++
			}
		}
		for _, rq := range db.Requests {
			if rq.Status == "Completed" || rq.Status == "Paid" {
				completedJobs++
			}
		}
		var publicUser *PublicUser
		if signedIn {
			p := db.toPublicUser(&user)
			publicUser = &p
		}
		resp = map[string]any{
			"user":                 publicUser,
			"lang":                 readLangCookie(r),
			"services":             db.Services,
			"areas":                db.Areas,
			"companyPaymentNumber": a.companyPaymentNumber(db),
			"adminSetupAvailable":  a.envAdminPass == "" && !db.AdminPinClaimed,
			"publicStats": map[string]int{
				"verifiedWorkers": verifiedWorkers,
				"completedJobs":   completedJobs,
				"areasCovered":    len(db.Areas),
				"servicesOffered": len(db.Services),
			},
		}
	})
	writeJSON(w, http.StatusOK, resp)
}

func (a *App) handleLang(w http.ResponseWriter, r *http.Request) {
	body, ok := readJSONBody(w, r, jsonLimitDefault)
	if !ok {
		return
	}
	lang := "en"
	if body.get("lang") == "bn" {
		lang = "bn"
	}
	setLangCookie(w, lang)
	writeJSON(w, http.StatusOK, map[string]string{"lang": lang})
}

// ---------------- PRIVATE & PROFILE UPLOADS ----------------

func (a *App) handleProfilePhoto(w http.ResponseWriter, r *http.Request) {
	sendSafeFile(w, r, a.store.Uploads.Profiles, r.PathValue("filename"))
}

// NID photos strictly restricted to authenticated Admin
func (a *App) handleNidPhoto(w http.ResponseWriter, r *http.Request, _ UserRecord) {
	sendSafeFile(w, r, a.store.Uploads.Nid, r.PathValue("filename"))
}

// Customer issue photos strictly restricted to Admin, owning Customer, or Assigned Worker
func (a *App) handleIssuePhoto(w http.ResponseWriter, r *http.Request, user UserRecord) {
	filename := r.PathValue("filename")
	if !safeFilenameRe.MatchString(filename) || strings.Contains(filename, "..") {
		writeErr(w, http.StatusBadRequest, "Invalid filename.")
		return
	}
	found, allowed := false, false
	a.store.Read(func(db *DB) {
		req := db.findRequest(func(rq *RequestRecord) bool { return rq.IssuePhoto == filename })
		if req == nil {
			return
		}
		found = true
		allowed = user.Role == "admin" || req.CustomerID == user.ID ||
			(user.Role == "worker" && req.WorkerID == user.ID)
	})
	if !found {
		writeErr(w, http.StatusNotFound, "Issue photo not found.")
		return
	}
	if !allowed {
		writeErr(w, http.StatusForbidden, "Access denied to this issue photo.")
		return
	}
	sendSafeFile(w, r, a.store.Uploads.Issues, filename)
}

// ---------------- AUTHENTICATION ----------------

func (a *App) handleLogin(w http.ResponseWriter, r *http.Request) {
	body, ok := readJSONBody(w, r, jsonLimitDefault)
	if !ok {
		return
	}
	phone := normalizePhone(body.trimmed("phone"))
	password := body.str("password")
	if phone == "" {
		writeErr(w, http.StatusBadRequest, "Please enter your phone number or admin ID.", "phone")
		return
	}
	if password == "" {
		writeErr(w, http.StatusBadRequest, "Please enter your password or secret PIN.", "password")
		return
	}

	var user UserRecord
	found, pinClaimed := false, false
	a.store.Read(func(db *DB) {
		pinClaimed = db.AdminPinClaimed
		lp := strings.ToLower(phone)
		for _, u := range db.Users {
			if strings.ToLower(u.Phone) == lp {
				user, found = u.clone(), true
				return
			}
		}
	})
	if !found {
		writeErr(w, http.StatusUnauthorized,
			"No account found with that phone number. Please check or create an account.", "phone")
		return
	}

	matches := verifyPassword(password, user.PasswordHash)
	if user.Role == "admin" && a.envAdminPass != "" {
		envMatch := safeSecretEqual(password, a.envAdminPass) || safeSecretEqual(jsTrim(password), a.envAdminPass)
		if pinClaimed {
			matches = matches || envMatch
		} else {
			matches = envMatch
		}
	}
	if !matches {
		msg := "Incorrect password. Please try again."
		if user.Role == "admin" {
			msg = "Incorrect Admin password or secret PIN."
		}
		writeErr(w, http.StatusUnauthorized, msg, "password")
		return
	}
	if user.Blocked {
		writeErr(w, http.StatusForbidden, "Your account has been suspended by the administrator.", "form")
		return
	}

	token := generateToken()
	var public PublicUser
	if err := a.store.Write(func(db *DB) error {
		db.addSession(token, &user, sessionMaxAge)
		public = db.toPublicUser(&user)
		return nil
	}); err != nil {
		writeSaveFailed(w)
		return
	}
	setSessionCookie(w, token)
	writeJSON(w, http.StatusOK, map[string]any{"user": public, "token": token})
}

// One-time first-run Admin Secret PIN setup (locked once claimed or when ADMIN_PASSWORD env is set)
func (a *App) handleClaimAdmin(w http.ResponseWriter, r *http.Request) {
	body, ok := readJSONBody(w, r, jsonLimitDefault)
	if !ok {
		return
	}
	if a.envAdminPass != "" {
		writeErr(w, http.StatusForbidden, "Admin password is managed by the ADMIN_PASSWORD environment variable.", "form")
		return
	}
	secretPin := body.trimmed("secretPin")
	if jsLen(secretPin) < 4 {
		writeErr(w, http.StatusBadRequest, "Choose an Admin secret PIN or password with at least 4 characters.", "secretPin")
		return
	}

	token := generateToken()
	newHash := hashPassword(secretPin)
	var public PublicUser
	err := a.store.Write(func(db *DB) error {
		if db.AdminPinClaimed {
			return codeErr("ALREADY_CLAIMED")
		}
		var admin *UserRecord
		for i := range db.Users {
			if db.Users[i].Role == "admin" && db.Users[i].Phone == "admin" {
				admin = &db.Users[i]
				break
			}
		}
		if admin == nil {
			return codeErr("ADMIN_MISSING")
		}
		admin.PasswordHash = newHash
		db.AdminPinClaimed = true
		adminID := admin.ID
		db.removeSessions(func(s SessionRecord) bool { return s.UserID != adminID })
		db.addSession(token, admin, sessionMaxAge)
		public = db.toPublicUser(admin)
		return nil
	})
	if errors.Is(err, codeErr("ALREADY_CLAIMED")) {
		writeErr(w, http.StatusConflict, "Admin secret PIN has already been set. Sign in with your Admin PIN.", "form")
		return
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not configure Admin secret PIN.", "form")
		return
	}
	setSessionCookie(w, token)
	writeJSON(w, http.StatusOK, map[string]any{"user": public, "token": token})
}

func (a *App) handleChangePassword(w http.ResponseWriter, r *http.Request, user UserRecord) {
	body, ok := readJSONBody(w, r, jsonLimitDefault)
	if !ok {
		return
	}
	current := body.str("currentPassword")
	newPassword := body.str("newPassword")
	if current == "" {
		writeErr(w, http.StatusBadRequest, "Enter your current password or PIN.", "currentPassword")
		return
	}
	matches := verifyPassword(current, user.PasswordHash) ||
		(user.Role == "admin" && a.envAdminPass != "" &&
			(safeSecretEqual(current, a.envAdminPass) || safeSecretEqual(jsTrim(current), a.envAdminPass)))
	if !matches {
		writeErr(w, http.StatusUnauthorized, "Current password or PIN is incorrect.", "currentPassword")
		return
	}
	minLen := 6
	if user.Role == "admin" {
		minLen = 4
	}
	if jsLen(newPassword) < minLen {
		writeErr(w, http.StatusBadRequest,
			"New password/PIN must be at least "+jsNumberString(float64(minLen))+" characters.", "newPassword")
		return
	}
	newHash := hashPassword(newPassword)
	if err := a.store.Write(func(db *DB) error {
		if target := db.findUser(user.ID); target != nil {
			target.PasswordHash = newHash
			if target.Role == "admin" {
				db.AdminPinClaimed = true
			}
		}
		return nil
	}); err != nil {
		writeSaveFailed(w)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *App) handleLogout(w http.ResponseWriter, r *http.Request) {
	if token := extractSessionToken(r); token != "" {
		if err := a.store.Write(func(db *DB) error {
			db.removeSessions(func(s SessionRecord) bool { return s.Token != token })
			return nil
		}); err != nil {
			writeSaveFailed(w)
			return
		}
	}
	clearSessionCookie(w)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *App) handleRegisterCustomer(w http.ResponseWriter, r *http.Request) {
	body, ok := readJSONBody(w, r, jsonLimitDefault)
	if !ok {
		return
	}
	name := body.trimmed("name")
	phone := normalizePhone(body.str("phone"))
	address := body.trimmed("address")
	password := body.str("password")

	switch {
	case jsLen(name) < 2:
		writeErr(w, http.StatusBadRequest, "Please enter your full name.", "name")
		return
	case !bdPhoneRe.MatchString(phone):
		writeErr(w, http.StatusBadRequest, "Enter a valid 11-digit Bangladesh mobile number (e.g. 01712345678).", "phone")
		return
	case jsLen(address) < 2:
		writeErr(w, http.StatusBadRequest, "Please enter your Sylhet street address.", "address")
		return
	case jsLen(password) < 6:
		writeErr(w, http.StatusBadRequest, "Password must be at least 6 characters.", "password")
		return
	}

	token := generateToken()
	passwordHash := hashPassword(password)
	var public PublicUser
	err := a.store.Write(func(db *DB) error {
		if db.phoneTaken(phone) {
			return codeErr("DUPLICATE_PHONE")
		}
		db.Users = append(db.Users, UserRecord{
			ID:           generateID("usr"),
			Role:         "customer",
			Name:         name,
			Phone:        phone,
			Address:      address,
			PasswordHash: passwordHash,
			CreatedAt:    isoNow(),
		})
		created := &db.Users[len(db.Users)-1]
		db.addSession(token, created, sessionMaxAge)
		public = db.toPublicUser(created)
		return nil
	})
	if errors.Is(err, codeErr("DUPLICATE_PHONE")) {
		writeErr(w, http.StatusConflict, "This phone number is already registered. Please sign in instead.", "phone")
		return
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not complete registration.", "form")
		return
	}
	setSessionCookie(w, token)
	writeJSON(w, http.StatusCreated, map[string]any{"user": public, "token": token})
}

// parseRegisterSkills mirrors the skills parsing in the register-worker route.
func parseRegisterSkills(raw any) []string {
	switch v := raw.(type) {
	case []any:
		out := make([]string, len(v))
		for i, s := range v {
			out[i] = jsString(s)
		}
		return out
	case string:
		if strings.HasPrefix(v, "[") {
			var parsed any
			if err := json.Unmarshal([]byte(v), &parsed); err != nil {
				return []string{}
			}
			if arr, ok := parsed.([]any); ok {
				return parseRegisterSkills(arr)
			}
			return []string{}
		}
	}
	if jsTruthy(raw) {
		return []string{jsString(raw)}
	}
	return []string{}
}

func (a *App) handleRegisterWorker(w http.ResponseWriter, r *http.Request) {
	var body Body
	files := map[string]savedFile{}
	if isJSONRequest(r) {
		b, ok := readJSONBody(w, r, jsonLimitWorker)
		if !ok {
			return
		}
		body = b
	} else if isMultipartRequest(r) {
		b, f, upErr := parseMultipart(r, map[string]uploadField{
			"nidPhoto":     {Dir: a.store.Uploads.Nid, Prefix: "nid"},
			"profilePhoto": {Dir: a.store.Uploads.Profiles, Prefix: "profile"},
		})
		if upErr != nil {
			msg := upErr.Message
			if upErr.Code == "LIMIT_FILE_SIZE" {
				msg = "Each uploaded photo must be smaller than 10 MB."
			}
			writeErr(w, http.StatusBadRequest, msg, "form")
			return
		}
		body, files = b, f
	} else {
		body = Body{}
	}

	tempFiles := []string{}
	for _, f := range files {
		tempFiles = append(tempFiles, f.Path)
	}
	cleanup := func() {
		for _, p := range tempFiles {
			_ = os.Remove(p)
		}
	}
	fail := func(status int, msg, field string) {
		cleanup()
		writeErr(w, status, msg, field)
	}

	name := body.trimmed("name")
	phone := normalizePhone(body.str("phone"))
	address := body.trimmed("address")
	areaID := body.trimmed("areaId")
	password := body.str("password")
	nidNumber := ""
	if rawNid := body.trimmed("nidNumber"); rawNid != "" {
		nidNumber = nidSeparatorRe.ReplaceAllString(toAsciiDigits(rawNid), "")
		if runes := []rune(nidNumber); len(runes) > 30 {
			nidNumber = string(runes[:30])
		}
	}
	expRaw := "0"
	if v := body.get("experienceYears"); v != nil {
		expRaw = jsString(v)
	}
	experienceYears := jsStringToNumber(toAsciiDigits(expRaw))
	workHistory := body.trimmed("workHistory")
	skills := parseRegisterSkills(body.get("skills"))

	switch {
	case jsLen(name) < 2:
		fail(http.StatusBadRequest, "Full name is required (at least 2 characters).", "name")
		return
	case !bdPhoneRe.MatchString(phone):
		fail(http.StatusBadRequest, "Enter a valid 11-digit Bangladesh mobile number (01XXXXXXXXX).", "phone")
		return
	case jsLen(address) < 2:
		fail(http.StatusBadRequest, "Sylhet address is required.", "address")
		return
	case jsLen(password) < 6:
		fail(http.StatusBadRequest, "Password must be at least 6 characters.", "password")
		return
	case len(skills) == 0:
		fail(http.StatusBadRequest, "Select at least one technician skill.", "skills")
		return
	case jsLen(workHistory) < 2:
		fail(http.StatusBadRequest, "Please write a brief work history.", "workHistory")
		return
	}

	nidFile, hasNid := files["nidPhoto"]
	profileFile, hasProfile := files["profilePhoto"]

	if !hasNid && jsTruthy(body.get("nidPhotoDataUrl")) {
		saved, errMsg := saveRasterDataURL(body.get("nidPhotoDataUrl"), a.store.Uploads.Nid, "nid")
		if errMsg != "" {
			fail(http.StatusBadRequest, errMsg, "nidPhoto")
			return
		}
		nidFile, hasNid = saved, true
		tempFiles = append(tempFiles, saved.Path)
	}
	if !hasNid {
		fail(http.StatusBadRequest, "Please upload a clear photo of your NID card.", "nidPhoto")
		return
	}
	if !hasProfile && jsTruthy(body.get("profilePhotoDataUrl")) {
		saved, errMsg := saveRasterDataURL(body.get("profilePhotoDataUrl"), a.store.Uploads.Profiles, "profile")
		if errMsg != "" {
			fail(http.StatusBadRequest, errMsg, "profilePhoto")
			return
		}
		profileFile, hasProfile = saved, true
		tempFiles = append(tempFiles, saved.Path)
	}

	token := generateToken()
	passwordHash := hashPassword(password)
	var public PublicUser
	err := a.store.Write(func(db *DB) error {
		if db.phoneTaken(phone) {
			return codeErr("DUPLICATE_PHONE")
		}
		valid := []string{}
		for _, sid := range skills {
			if db.findService(sid) != nil {
				valid = append(valid, sid)
			}
		}
		if len(valid) == 0 {
			return codeErr("INVALID_SKILLS")
		}
		area := ""
		if areaID != "" && db.findArea(areaID) != nil {
			area = areaID
		} else if len(db.Areas) > 0 {
			area = db.Areas[0].ID
		}
		worker := UserRecord{
			ID:              generateID("usr"),
			Role:            "worker",
			Name:            name,
			Phone:           phone,
			Address:         address,
			AreaID:          area,
			PasswordHash:    passwordHash,
			CreatedAt:       isoNow(),
			NidNumber:       nidNumber,
			NidPhoto:        nidFile.Filename,
			Skills:          valid,
			ExperienceYears: floatPtr(clampExperience(experienceYears)),
			WorkHistory:     workHistory,
			ApprovalStatus:  "pending",
			Available:       boolPtr(true),
		}
		if hasProfile {
			worker.ProfilePhoto = profileFile.Filename
		}
		db.Users = append(db.Users, worker)
		created := &db.Users[len(db.Users)-1]
		db.addSession(token, created, sessionMaxAge)
		public = db.toPublicUser(created)
		return nil
	})
	switch {
	case errors.Is(err, codeErr("DUPLICATE_PHONE")):
		fail(http.StatusConflict, "This phone number is already registered. Please sign in instead.", "phone")
		return
	case errors.Is(err, codeErr("INVALID_SKILLS")):
		fail(http.StatusBadRequest, "Please select at least one valid technician trade skill.", "skills")
		return
	case err != nil:
		log.Printf("Worker registration error: %v", err)
		fail(http.StatusInternalServerError, "Could not register worker account. Please try again.", "form")
		return
	}
	setSessionCookie(w, token)
	writeJSON(w, http.StatusCreated, map[string]any{"user": public, "token": token})
}

var nidSeparatorRe = regexp.MustCompile(`[\s-]+`)

var rasterDataURLRe = regexp.MustCompile(`(?i)^data:(image/(?:jpeg|jpg|png|webp|gif|bmp|avif));base64,([A-Za-z0-9+/=\s]+)$`)

const maxJSONPhotoBytes = 3 << 20

func hasValidRasterSignature(b []byte) bool {
	if len(b) < 4 {
		return false
	}
	switch {
	case b[0] == 0xff && b[1] == 0xd8 && b[2] == 0xff: // JPEG
		return true
	case b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4e && b[3] == 0x47: // PNG
		return true
	case string(b[:4]) == "GIF8":
		return true
	case b[0] == 0x42 && b[1] == 0x4d: // BMP
		return true
	case len(b) >= 12 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WEBP":
		return true
	case len(b) >= 12 && string(b[4:8]) == "ftyp": // AVIF/HEIF
		return true
	}
	return false
}

// decodeLenientBase64 decodes like Node's Buffer.from(s, 'base64'): padding
// is optional and decoding stops at the first '='.
func decodeLenientBase64(s string) []byte {
	if i := strings.IndexByte(s, '='); i >= 0 {
		s = s[:i]
	}
	if len(s)%4 == 1 {
		s = s[:len(s)-1]
	}
	out, err := base64.RawStdEncoding.DecodeString(s)
	if err != nil {
		return nil
	}
	return out
}

// saveRasterDataURL stores a base64 data-URL photo sent in a JSON body. It
// returns an error message (for the client) when the image is rejected.
func saveRasterDataURL(raw any, baseDir, prefix string) (savedFile, string) {
	s, isString := raw.(string)
	if !isString || jsTrim(s) == "" {
		return savedFile{}, "Please upload a valid JPG, PNG, or WEBP image."
	}
	m := rasterDataURLRe.FindStringSubmatch(jsTrim(s))
	if m == nil {
		return savedFile{}, "Only raster image files (JPG, PNG, WEBP) are allowed."
	}
	mimeType := strings.ToLower(m[1])
	data := decodeLenientBase64(strings.Join(strings.Fields(m[2]), ""))
	if len(data) == 0 {
		return savedFile{}, "Uploaded image appears to be empty. Please choose another photo."
	}
	if len(data) > maxJSONPhotoBytes {
		return savedFile{}, "Each uploaded photo must be smaller than 3 MB."
	}
	if !hasValidRasterSignature(data) {
		return savedFile{}, "The selected file is not a valid raster image (JPG, PNG, or WEBP)."
	}
	ext := uploadExtByMime[mimeType]
	if ext == "" {
		ext = ".jpg"
	}
	filename := prefix + "_" + randomHex(8) + ext
	base, err := filepath.Abs(baseDir)
	if err != nil {
		return savedFile{}, "Invalid upload path."
	}
	_ = os.MkdirAll(base, 0o755)
	full := filepath.Join(base, filename)
	if !strings.HasPrefix(full, base+string(filepath.Separator)) {
		return savedFile{}, "Invalid upload path."
	}
	if err := os.WriteFile(full, data, 0o644); err != nil {
		return savedFile{}, "Could not store uploaded photo."
	}
	return savedFile{Filename: filename, Path: full}, ""
}

func (a *App) handleUpdateProfile(w http.ResponseWriter, r *http.Request, user UserRecord) {
	body, ok := readJSONBody(w, r, jsonLimitDefault)
	if !ok {
		return
	}
	name := body.trimmed("name")
	address := body.trimmed("address")
	areaID := ""
	if jsTruthy(body.get("areaId")) {
		areaID = jsTrim(jsString(body.get("areaId")))
	}
	if jsLen(name) < 2 || jsLen(address) < 4 {
		writeErr(w, http.StatusBadRequest, "Name and address are required.")
		return
	}
	var public *PublicUser
	if err := a.store.Write(func(db *DB) error {
		target := db.findUser(user.ID)
		if target == nil {
			return nil
		}
		target.Name = name
		target.Address = address
		if target.Role == "worker" && areaID != "" && db.findArea(areaID) != nil {
			target.AreaID = areaID
		}
		p := db.toPublicUser(target)
		public = &p
		return nil
	}); err != nil {
		writeSaveFailed(w)
		return
	}
	if public == nil {
		writeErr(w, http.StatusNotFound, "User not found.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": public})
}
