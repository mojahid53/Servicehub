package main

import (
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
	_ "time/tzdata" // Asia/Dhaka on systems without a zone database (Windows)
)

// ---------------- CUSTOMER PANEL APIs ----------------

func (a *App) handleCustomerRequests(w http.ResponseWriter, r *http.Request, user UserRecord) {
	list := []EnrichedRequest{}
	a.store.Read(func(db *DB) {
		for i := len(db.Requests) - 1; i >= 0; i-- {
			if db.Requests[i].CustomerID == user.ID {
				list = append(list, db.enrichRequest(&db.Requests[i], true))
			}
		}
	})
	writeJSON(w, http.StatusOK, map[string]any{"requests": list})
}

func (a *App) handleCreateRequest(w http.ResponseWriter, r *http.Request, user UserRecord) {
	var body Body
	var photo *savedFile
	if isMultipartRequest(r) {
		b, files, upErr := parseMultipart(r, map[string]uploadField{
			"issuePhoto": {Dir: a.store.Uploads.Issues, Prefix: "issue"},
		})
		if upErr != nil {
			msg := upErr.Message
			if upErr.Code == "LIMIT_FILE_SIZE" {
				msg = "Issue photo must be 10 MB or smaller."
			}
			writeErr(w, http.StatusBadRequest, msg, "issuePhoto")
			return
		}
		body = b
		if f, ok := files["issuePhoto"]; ok {
			photo = &f
		}
	} else {
		b, ok := readJSONBody(w, r, jsonLimitDefault)
		if !ok {
			return
		}
		body = b
	}
	cleanup := func() {
		if photo != nil {
			_ = os.Remove(photo.Path)
		}
	}

	serviceID := body.trimmed("serviceId")
	areaID := body.trimmed("areaId")
	address := body.trimmed("address")
	problem := body.trimmed("problem")
	preferred := body.trimmed("preferredDateTime")
	if serviceID == "" || areaID == "" || jsLen(address) < 4 || jsLen(problem) < 8 || preferred == "" {
		cleanup()
		writeErr(w, http.StatusBadRequest,
			"Please fill service, Sylhet area, full address, preferred date/time, and a clear problem description.")
		return
	}
	if isPastVisitTime(preferred, time.Now()) {
		cleanup()
		writeErr(w, http.StatusBadRequest, "Please choose a visit date and time from now onwards, not in the past.")
		return
	}

	var created EnrichedRequest
	err := a.store.Write(func(db *DB) error {
		if db.findService(serviceID) == nil {
			return codeErr("INVALID_SERVICE")
		}
		if db.findArea(areaID) == nil {
			return codeErr("INVALID_AREA")
		}
		now := isoNow()
		item := RequestRecord{
			ID:                generateID("req"),
			CustomerID:        user.ID,
			ServiceID:         serviceID,
			AreaID:            areaID,
			Address:           address,
			Problem:           problem,
			PreferredDateTime: preferred,
			Status:            "Pending",
			Price:             0,
			CreatedAt:         now,
			UpdatedAt:         now,
		}
		if photo != nil {
			item.IssuePhoto = photo.Filename
		}
		db.Requests = append(db.Requests, item)
		created = db.enrichRequest(&db.Requests[len(db.Requests)-1], true)
		return nil
	})
	if err != nil {
		cleanup()
		writeErr(w, http.StatusBadRequest, "Selected service or area is no longer available.")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"request": created})
}

// bangladeshTime is the zone customers pick visit times in (the date picker
// sends local time without a zone). Embedded tzdata makes this work on
// Windows too.
var bangladeshTime = func() *time.Location {
	if loc, err := time.LoadLocation("Asia/Dhaka"); err == nil {
		return loc
	}
	return time.FixedZone("BST", 6*60*60)
}()

// isPastVisitTime reports whether a preferred visit time such as
// "2026-12-10T10:00" is already over. A few minutes of grace cover the time
// spent filling in the form; values in an unknown format are not rejected.
func isPastVisitTime(value string, now time.Time) bool {
	for _, layout := range []string{"2006-01-02T15:04", "2006-01-02T15:04:05", "2006-01-02 15:04"} {
		if t, err := time.ParseInLocation(layout, value, bangladeshTime); err == nil {
			return t.Before(now.Add(-5 * time.Minute))
		}
	}
	return false
}

// updateOwnRequest runs mutate on the customer's request with the given id.
// mutate returns false when the request is not in a valid state.
func (a *App) updateOwnRequest(w http.ResponseWriter, id, customerID string, mutate func(t *RequestRecord) bool, failMsg string) {
	var result *EnrichedRequest
	if err := a.store.Write(func(db *DB) error {
		t := db.findRequest(func(rq *RequestRecord) bool { return rq.ID == id && rq.CustomerID == customerID })
		if t == nil || !mutate(t) {
			return nil
		}
		e := db.enrichRequest(t, true)
		result = &e
		return nil
	}); err != nil {
		writeSaveFailed(w)
		return
	}
	if result == nil {
		writeErr(w, http.StatusBadRequest, failMsg)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"request": result})
}

func (a *App) handleAcceptRequest(w http.ResponseWriter, r *http.Request, user UserRecord) {
	a.updateOwnRequest(w, r.PathValue("id"), user.ID, func(t *RequestRecord) bool {
		if t.Status != "Priced" {
			return false
		}
		t.Status = "Confirmed"
		t.UpdatedAt = isoNow()
		return true
	}, "Only priced requests can be accepted.")
}

func (a *App) handleCancelRequest(w http.ResponseWriter, r *http.Request, user UserRecord) {
	a.updateOwnRequest(w, r.PathValue("id"), user.ID, func(t *RequestRecord) bool {
		if t.Status != "Pending" && t.Status != "Priced" {
			return false
		}
		t.Status = "Cancelled"
		t.UpdatedAt = isoNow()
		return true
	}, "Cancel is only allowed while Pending or Priced.")
}

// confirmCompletion records one side's "job done" confirmation; the job
// becomes Completed once both the worker and the customer have confirmed.
func confirmCompletion(t *RequestRecord, byWorker bool) (alreadyConfirmed bool) {
	now := isoNow()
	flag, at := &t.CustomerCompleted, &t.CustomerCompletedAt
	if byWorker {
		flag, at = &t.WorkerCompleted, &t.WorkerCompletedAt
	}
	alreadyConfirmed = *flag != nil && **flag
	if !alreadyConfirmed {
		*flag = boolPtr(true)
		*at = now
		t.UpdatedAt = now
	}
	if t.WorkerCompleted != nil && *t.WorkerCompleted && t.CustomerCompleted != nil && *t.CustomerCompleted {
		t.Status = "Completed"
		t.UpdatedAt = now
	}
	return alreadyConfirmed
}

func (a *App) handleCustomerComplete(w http.ResponseWriter, r *http.Request, user UserRecord) {
	id := r.PathValue("id")
	var resp map[string]any
	if err := a.store.Write(func(db *DB) error {
		t := db.findRequest(func(rq *RequestRecord) bool {
			return rq.ID == id && rq.CustomerID == user.ID && rq.Status == "In Progress"
		})
		if t == nil {
			return nil
		}
		already := confirmCompletion(t, false)
		resp = map[string]any{
			"request":          db.enrichRequest(t, true),
			"bothCompleted":    t.Status == "Completed",
			"alreadyConfirmed": already,
		}
		return nil
	}); err != nil {
		writeSaveFailed(w)
		return
	}
	if resp == nil {
		writeErr(w, http.StatusBadRequest, "You can only confirm completion while the job is In Progress.")
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (a *App) handlePayRequest(w http.ResponseWriter, r *http.Request, user UserRecord) {
	body, ok := readJSONBody(w, r, jsonLimitDefault)
	if !ok {
		return
	}
	id := r.PathValue("id")
	method := body.str("method")
	trxID := body.trimmed("trxId")
	sender := normalizePhone(body.str("senderNumber"))

	if method != "Cash" && method != "bKash" && method != "Nagad" {
		writeErr(w, http.StatusBadRequest, "Choose Cash, bKash, or Nagad.", "method")
		return
	}
	if method != "Cash" {
		if !bdPhoneRe.MatchString(sender) {
			writeErr(w, http.StatusBadRequest, "Enter a valid 11-digit sender mobile number (01XXXXXXXXX).", "senderNumber")
			return
		}
		if jsLen(trxID) < 4 {
			writeErr(w, http.StatusBadRequest, "Enter the bKash/Nagad transaction ID.", "trxId")
			return
		}
	}

	var payment PaymentRecord
	err := a.store.Write(func(db *DB) error {
		t := db.findRequest(func(rq *RequestRecord) bool { return rq.ID == id && rq.CustomerID == user.ID })
		if t == nil || t.Status != "Completed" {
			return codeErr("NOT_COMPLETED")
		}
		if db.paymentForRequest(id) != nil {
			return codeErr("ALREADY_SUBMITTED")
		}
		payment = PaymentRecord{
			ID:           generateID("pay"),
			RequestID:    t.ID,
			CustomerID:   user.ID,
			Amount:       t.Price,
			Method:       method,
			TrxID:        trxID,
			SenderNumber: sender,
			Status:       "Awaiting confirmation",
			CreatedAt:    isoNow(),
		}
		if method == "Cash" {
			payment.TrxID = "CASH-HANDOVER"
			payment.SenderNumber = user.Phone
		}
		db.Payments = append(db.Payments, payment)
		return nil
	})
	if err != nil {
		msg := "Payment unlocks after both Technician and Customer mark the job Completed."
		if errors.Is(err, codeErr("ALREADY_SUBMITTED")) {
			msg = "Payment has already been submitted for this job."
		}
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"payment": payment})
}

func (a *App) handleReviewRequest(w http.ResponseWriter, r *http.Request, user UserRecord) {
	body, ok := readJSONBody(w, r, jsonLimitDefault)
	if !ok {
		return
	}
	id := r.PathValue("id")
	rating := math.NaN()
	if body.has("rating") {
		rating = jsNumber(body.get("rating"))
	}
	comment := body.trimmed("comment")
	if !isFinite(rating) || rating != math.Trunc(rating) || rating < 1 || rating > 5 {
		writeErr(w, http.StatusBadRequest, "Select a rating between 1 and 5 stars.")
		return
	}
	if jsLen(comment) < 3 {
		writeErr(w, http.StatusBadRequest, "Please write a short review comment.")
		return
	}

	var review ReviewRecord
	err := a.store.Write(func(db *DB) error {
		t := db.findRequest(func(rq *RequestRecord) bool { return rq.ID == id && rq.CustomerID == user.ID })
		if t == nil || t.Status != "Paid" {
			return codeErr("NOT_PAID")
		}
		if db.reviewForRequest(id) != nil {
			return codeErr("ALREADY_REVIEWED")
		}
		review = ReviewRecord{
			ID:         generateID("rev"),
			RequestID:  t.ID,
			CustomerID: user.ID,
			WorkerID:   t.WorkerID,
			Rating:     rating,
			Comment:    comment,
			CreatedAt:  isoNow(),
		}
		db.Reviews = append(db.Reviews, review)
		return nil
	})
	if err != nil {
		msg := "Ratings are available once the request is marked Paid."
		if errors.Is(err, codeErr("ALREADY_REVIEWED")) {
			msg = "You have already rated this service request."
		}
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"review": review})
}

// ---------------- WORKER PANEL APIs ----------------

func (a *App) handleWorkerDashboard(w http.ResponseWriter, r *http.Request, user UserRecord) {
	if user.ApprovalStatus != "approved" {
		status := user.ApprovalStatus
		if status == "" {
			status = "pending"
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"approved":       false,
			"approvalStatus": status,
			"available":      user.isAvailable(),
			"activeJobs":     []EnrichedRequest{},
			"history":        []EnrichedRequest{},
			"totalEarnings":  0,
		})
		return
	}

	active, history := []EnrichedRequest{}, []EnrichedRequest{}
	total := 0.0
	a.store.Read(func(db *DB) {
		for i := len(db.Requests) - 1; i >= 0; i-- {
			rq := &db.Requests[i]
			if rq.WorkerID != user.ID {
				continue
			}
			switch rq.Status {
			case "Assigned", "In Progress":
				active = append(active, db.enrichRequest(rq, true))
			case "Completed", "Paid":
				history = append(history, db.enrichRequest(rq, true))
				total += rq.Price
			}
		}
	})
	// Intentionally omits any "my rating" section per specification
	writeJSON(w, http.StatusOK, map[string]any{
		"approved":       true,
		"approvalStatus": "approved",
		"available":      user.isAvailable(),
		"activeJobs":     active,
		"history":        history,
		"totalEarnings":  total,
	})
}

func (a *App) handleWorkerAvailability(w http.ResponseWriter, r *http.Request, user UserRecord) {
	body, ok := readJSONBody(w, r, jsonLimitDefault)
	if !ok {
		return
	}
	if user.ApprovalStatus != "approved" {
		writeErr(w, http.StatusForbidden, "Account must be approved by Admin first.")
		return
	}
	available := false
	if err := a.store.Write(func(db *DB) error {
		t := db.findUser(user.ID)
		if t == nil {
			return nil
		}
		if v, isBool := body.get("available").(bool); isBool {
			t.Available = boolPtr(v)
		} else {
			t.Available = boolPtr(!t.isAvailable())
		}
		available = *t.Available
		return nil
	}); err != nil {
		writeSaveFailed(w)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"available": available})
}

// parseProfileSkills mirrors the skills parsing of PUT /api/worker/profile.
func parseProfileSkills(raw any) []string {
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
				return parseProfileSkills(arr)
			}
			return []string{} // JSON.parse(...).map would throw: treated as no skills
		}
	}
	if jsTruthy(raw) {
		return []string{jsString(raw)}
	}
	return []string{}
}

func (a *App) handleWorkerProfile(w http.ResponseWriter, r *http.Request, user UserRecord) {
	var body Body
	var newPhoto *savedFile
	if isMultipartRequest(r) {
		b, files, upErr := parseMultipart(r, map[string]uploadField{
			"profilePhoto": {Dir: a.store.Uploads.Profiles, Prefix: "profile"},
		})
		if upErr != nil {
			writeErr(w, http.StatusBadRequest, upErr.Message, "profilePhoto")
			return
		}
		body = b
		if f, ok := files["profilePhoto"]; ok {
			newPhoto = &f
		}
	} else {
		b, ok := readJSONBody(w, r, jsonLimitDefault)
		if !ok {
			return
		}
		body = b
	}
	cleanup := func() {
		if newPhoto != nil {
			_ = os.Remove(newPhoto.Path)
		}
	}

	name := body.trimmed("name")
	address := body.trimmed("address")
	areaID := body.trimmed("areaId")
	workHistory := body.trimmed("workHistory")
	var skills []string
	if body.has("skills") {
		skills = parseProfileSkills(body.get("skills"))
	}

	switch {
	case jsLen(name) < 2:
		cleanup()
		writeErr(w, http.StatusBadRequest, "Full name must be at least 2 characters.", "name")
		return
	case jsLen(address) < 4:
		cleanup()
		writeErr(w, http.StatusBadRequest, "Full Sylhet address is required.", "address")
		return
	case jsLen(workHistory) < 5:
		cleanup()
		writeErr(w, http.StatusBadRequest, "Please provide a brief work history (min 5 chars).", "workHistory")
		return
	}

	oldPhoto := ""
	var public *PublicUser
	err := a.store.Write(func(db *DB) error {
		var t *UserRecord
		for i := range db.Users {
			if db.Users[i].ID == user.ID && db.Users[i].Role == "worker" {
				t = &db.Users[i]
				break
			}
		}
		if t == nil {
			return nil
		}
		if skills != nil {
			valid := []string{}
			for _, sid := range skills {
				if db.findService(sid) != nil {
					valid = append(valid, sid)
				}
			}
			if len(valid) == 0 {
				return codeErr("INVALID_SKILLS")
			}
			t.Skills = valid
		}
		if areaID != "" && db.findArea(areaID) != nil {
			t.AreaID = areaID
		}
		if raw, present := body["experienceYears"]; present && raw != "" {
			if exp := jsNumber(raw); isFinite(exp) {
				t.ExperienceYears = floatPtr(clampExperience(exp))
			}
		}
		t.Name = name
		t.Address = address
		t.WorkHistory = workHistory
		if newPhoto != nil {
			if t.ProfilePhoto != "" && safeFilenameRe.MatchString(t.ProfilePhoto) {
				oldPhoto = t.ProfilePhoto
			}
			t.ProfilePhoto = newPhoto.Filename
		}
		p := db.toPublicUser(t)
		public = &p
		return nil
	})
	if errors.Is(err, codeErr("INVALID_SKILLS")) {
		cleanup()
		writeErr(w, http.StatusBadRequest, "Select at least one valid technician trade skill.", "skills")
		return
	}
	if err != nil {
		cleanup()
		writeErr(w, http.StatusInternalServerError, "Could not update technician profile.")
		return
	}
	if public == nil {
		cleanup()
		writeErr(w, http.StatusNotFound, "Worker profile not found.")
		return
	}
	// Remove the superseded photo if it was an upload (not a seeded stock photo)
	if strings.HasPrefix(oldPhoto, "profile_") {
		_ = os.Remove(filepath.Join(a.store.Uploads.Profiles, oldPhoto))
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": public})
}

func (a *App) workerJobAction(w http.ResponseWriter, r *http.Request, user UserRecord, complete bool) {
	if user.ApprovalStatus != "approved" {
		writeErr(w, http.StatusForbidden, "Account pending approval.")
		return
	}
	id := r.PathValue("id")
	wantStatus := "Assigned"
	if complete {
		wantStatus = "In Progress"
	}
	var resp map[string]any
	if err := a.store.Write(func(db *DB) error {
		t := db.findRequest(func(rq *RequestRecord) bool {
			return rq.ID == id && rq.WorkerID == user.ID && rq.Status == wantStatus
		})
		if t == nil {
			return nil
		}
		if !complete {
			t.Status = "In Progress"
			t.UpdatedAt = isoNow()
			resp = map[string]any{"request": db.enrichRequest(t, true)}
			return nil
		}
		already := confirmCompletion(t, true)
		resp = map[string]any{
			"request":          db.enrichRequest(t, true),
			"bothCompleted":    t.Status == "Completed",
			"alreadyConfirmed": already,
		}
		return nil
	}); err != nil {
		writeSaveFailed(w)
		return
	}
	if resp == nil {
		msg := "Job cannot be started."
		if complete {
			msg = "Only In Progress jobs can be marked Completed."
		}
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (a *App) handleWorkerStart(w http.ResponseWriter, r *http.Request, user UserRecord) {
	a.workerJobAction(w, r, user, false)
}

func (a *App) handleWorkerComplete(w http.ResponseWriter, r *http.Request, user UserRecord) {
	a.workerJobAction(w, r, user, true)
}
