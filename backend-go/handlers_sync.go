package main

import (
	"archive/zip"
	"bytes"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

// ---------------- ADMIN CLOUD SYNC BRIDGE ----------------

func (a *App) handleCloudExport(w http.ResponseWriter, r *http.Request, _ UserRecord) {
	var resp map[string]any
	a.store.Read(func(db *DB) {
		users := make([]SafeUser, len(db.Users))
		for i, u := range db.Users {
			users[i] = SafeUser{UserRecord: u.clone()}
		}
		reviews := make([]EnrichedReview, len(db.Reviews))
		for i, rv := range db.Reviews {
			reviews[i] = db.enrichReview(rv, "Sylhet Customer", "Verified Technician", "Home Service", "হোম সার্ভিস")
		}
		resp = map[string]any{
			"companyPaymentNumber": a.companyPaymentNumber(db),
			"services":             db.Services,
			"areas":                db.Areas,
			"users":                users,
			"requests":             db.Requests,
			"payments":             db.Payments,
			"reviews":              reviews,
			"smsLogs":              db.SmsLogs,
			"adminLogs":            db.AdminLogs,
		}
	})
	writeJSON(w, http.StatusOK, resp)
}

// orderedMap keeps JavaScript Map semantics: insertion order is kept and
// re-setting an existing key keeps its original position.
type orderedMap[T any] struct {
	keys []string
	m    map[string]T
}

func newOrderedMap[T any]() *orderedMap[T] { return &orderedMap[T]{m: map[string]T{}} }

func (o *orderedMap[T]) set(k string, v T) {
	if _, ok := o.m[k]; !ok {
		o.keys = append(o.keys, k)
	}
	o.m[k] = v
}

func (o *orderedMap[T]) values() []T {
	out := make([]T, 0, len(o.keys))
	for _, k := range o.keys {
		out = append(out, o.m[k])
	}
	return out
}

var cloudPaymentNumberRe = regexp.MustCompile(`^[\d+\-\s]{7,25}$`)

// objects returns the payload array under key, and whether it is an array.
func payloadArray(body Body, key string) ([]any, bool) {
	arr, ok := body.get(key).([]any)
	return arr, ok
}

func asObject(v any) (map[string]any, bool) {
	m, ok := v.(map[string]any)
	return m, ok
}

func isString(v any) bool { _, ok := v.(string); return ok }

// optStr mirrors `raw ? String(raw) : fallback`.
func optStr(raw any, fallback string) string {
	if jsTruthy(raw) {
		return jsString(raw)
	}
	return fallback
}

func optBool(raw any) *bool {
	if b, ok := raw.(bool); ok {
		return boolPtr(b)
	}
	return nil
}

func cleanCatalog(arr []any) []CatalogItem {
	out := []CatalogItem{}
	for _, raw := range arr {
		m, ok := asObject(raw)
		if !ok {
			continue
		}
		id, idOK := m["id"].(string)
		nameEn, enOK := m["nameEn"].(string)
		if !idOK || id == "" || !enOK || jsLen(jsTrim(nameEn)) < 2 {
			continue
		}
		out = append(out, CatalogItem{
			ID:     jsTrim(id),
			NameEn: jsTrim(nameEn),
			NameBn: jsTrim(jsString(jsOr(m["nameBn"], nameEn))),
		})
	}
	return out
}

func sortByCreatedAsc[T any](items []T, key func(T) string) {
	sort.SliceStable(items, func(i, j int) bool { return key(items[i]) < key(items[j]) })
}

func (a *App) handleCloudHydrate(w http.ResponseWriter, r *http.Request, _ UserRecord) {
	payload, ok := readJSONBody(w, r, jsonLimitDefault)
	if !ok {
		return
	}
	replace := jsTruthy(payload.get("replaceFromCloud"))
	var restored, reviewCount, requestCount int

	err := a.store.Write(func(d *DB) error {
		now := isoNow()

		if s, ok := payload.get("companyPaymentNumber").(string); ok && cloudPaymentNumberRe.MatchString(jsTrim(s)) {
			d.CompanyPaymentNumber = jsTrim(s)
			restored++
		}

		if arr, ok := payloadArray(payload, "services"); ok && len(arr) > 0 {
			if clean := cleanCatalog(arr); len(clean) > 0 {
				d.Services = clean
				restored += len(clean)
			}
		}
		if arr, ok := payloadArray(payload, "areas"); ok && len(arr) > 0 {
			if clean := cleanCatalog(arr); len(clean) > 0 {
				d.Areas = clean
				restored += len(clean)
			}
		}

		if arr, ok := payloadArray(payload, "users"); ok && (replace || len(arr) > 0) {
			prevByID := map[string]*UserRecord{}
			for i := range d.Users {
				prevByID[d.Users[i].ID] = &d.Users[i]
			}
			next := newOrderedMap[UserRecord]()
			for _, u := range d.Users {
				if !replace || u.Role == "admin" { // replace mode always retains local admins
					next.set(u.ID, u.clone())
				}
			}
			for _, item := range arr {
				raw, ok := asObject(item)
				if !ok || !isString(raw["id"]) || !isString(raw["phone"]) || raw["role"] == "admin" {
					continue
				}
				id := raw["id"].(string)
				prev := prevByID[id]
				var p UserRecord
				if prev != nil {
					p = prev.clone()
				}
				role := "customer"
				if raw["role"] == "worker" {
					role = "worker"
				}
				hash := p.PasswordHash
				if hash == "" {
					if role == "worker" {
						hash = hashPassword("worker123")
					} else {
						hash = hashPassword("customer123")
					}
				}
				u := UserRecord{
					ID:              id,
					Role:            role,
					Name:            jsString(jsOr(raw["name"], strOrNil(p.Name), "User")),
					Phone:           raw["phone"].(string),
					Address:         jsString(jsOr(raw["address"], strOrNil(p.Address), "")),
					PasswordHash:    hash,
					Blocked:         jsTruthy(raw["blocked"]),
					CreatedAt:       jsString(jsOr(raw["createdAt"], strOrNil(p.CreatedAt), now)),
					AreaID:          optStr(raw["areaId"], p.AreaID),
					NidNumber:       optStr(raw["nidNumber"], p.NidNumber),
					NidPhoto:        optStr(raw["nidPhoto"], p.NidPhoto),
					ProfilePhoto:    optStr(raw["profilePhoto"], p.ProfilePhoto),
					Skills:          p.Skills,
					ExperienceYears: p.ExperienceYears,
					WorkHistory:     p.WorkHistory,
					ApprovalStatus:  p.ApprovalStatus,
					Available:       p.Available,
				}
				if skills, ok := raw["skills"].([]any); ok {
					u.Skills = make([]string, len(skills))
					for i, s := range skills {
						u.Skills[i] = jsString(s)
					}
				}
				if exp, ok := raw["experienceYears"].(float64); ok {
					u.ExperienceYears = floatPtr(exp)
				}
				if wh, ok := raw["workHistory"].(string); ok {
					u.WorkHistory = wh
				}
				switch raw["approvalStatus"] {
				case "pending", "approved", "rejected":
					u.ApprovalStatus = raw["approvalStatus"].(string)
				}
				if av, ok := raw["available"].(bool); ok {
					u.Available = boolPtr(av)
				}
				next.set(id, u)
				restored++
			}
			d.Users = next.values()
			if replace {
				active := map[string]bool{}
				for _, u := range d.Users {
					active[u.ID] = true
				}
				d.removeSessions(func(s SessionRecord) bool { return active[s.UserID] })
			}
		}

		if arr, ok := payloadArray(payload, "requests"); ok && (replace || len(arr) > 0) {
			prevByID := map[string]RequestRecord{}
			next := newOrderedMap[RequestRecord]()
			for _, rq := range d.Requests {
				prevByID[rq.ID] = rq
				if !replace {
					next.set(rq.ID, rq)
				}
			}
			defaultService, defaultArea := "svc_electrician", "area_kotwali"
			if len(d.Services) > 0 && d.Services[0].ID != "" {
				defaultService = d.Services[0].ID
			}
			if len(d.Areas) > 0 && d.Areas[0].ID != "" {
				defaultArea = d.Areas[0].ID
			}
			for _, item := range arr {
				raw, ok := asObject(item)
				if !ok || !isString(raw["id"]) || !isString(raw["customerId"]) {
					continue
				}
				id := raw["id"].(string)
				cloudUpdatedAt := jsString(jsOr(raw["updatedAt"], raw["createdAt"], ""))
				prev, hasPrev := prevByID[id]
				if !(replace || !hasPrev || cloudUpdatedAt >= prev.UpdatedAt) {
					continue
				}
				price := jsNumber(raw["price"])
				if !jsTruthy(price) {
					price = 0
				}
				updatedAt := cloudUpdatedAt
				if updatedAt == "" {
					updatedAt = now
				}
				next.set(id, RequestRecord{
					ID:                  id,
					CustomerID:          raw["customerId"].(string),
					ServiceID:           jsString(jsOr(raw["serviceId"], defaultService)),
					AreaID:              jsString(jsOr(raw["areaId"], defaultArea)),
					Address:             jsString(jsOr(raw["address"], "")),
					Problem:             jsString(jsOr(raw["problem"], "")),
					IssuePhoto:          optStr(raw["issuePhoto"], prev.IssuePhoto),
					PreferredDateTime:   jsString(jsOr(raw["preferredDateTime"], "")),
					Status:              jsString(jsOr(raw["status"], "Pending")),
					Price:               price,
					RejectReason:        optStr(raw["rejectReason"], ""),
					WorkerID:            optStr(raw["workerId"], ""),
					WorkerCompleted:     optBool(raw["workerCompleted"]),
					WorkerCompletedAt:   optStr(raw["workerCompletedAt"], ""),
					CustomerCompleted:   optBool(raw["customerCompleted"]),
					CustomerCompletedAt: optStr(raw["customerCompletedAt"], ""),
					CreatedAt:           jsString(jsOr(raw["createdAt"], strOrNil(prev.CreatedAt), now)),
					UpdatedAt:           updatedAt,
				})
				restored++
			}
			d.Requests = next.values()
			sortByCreatedAsc(d.Requests, func(x RequestRecord) string { return x.CreatedAt })
		}

		if arr, ok := payloadArray(payload, "payments"); ok && (replace || len(arr) > 0) {
			prevByID := map[string]PaymentRecord{}
			next := newOrderedMap[PaymentRecord]()
			for _, p := range d.Payments {
				prevByID[p.ID] = p
				if !replace {
					next.set(p.ID, p)
				}
			}
			for _, item := range arr {
				raw, ok := asObject(item)
				if !ok || !isString(raw["id"]) || !isString(raw["requestId"]) {
					continue
				}
				id := raw["id"].(string)
				prev, hasPrev := prevByID[id]
				cloudStatus := jsString(jsOr(raw["status"], "Awaiting confirmation"))
				if !(replace || !hasPrev || cloudStatus == "Paid" || prev.Status != "Paid") {
					continue
				}
				status := cloudStatus
				if !replace && hasPrev && prev.Status == "Paid" {
					status = "Paid"
				}
				amount := jsNumber(raw["amount"])
				if !jsTruthy(amount) {
					amount = 0
				}
				next.set(id, PaymentRecord{
					ID:           id,
					RequestID:    raw["requestId"].(string),
					CustomerID:   jsString(jsOr(raw["customerId"], "")),
					Amount:       amount,
					Method:       jsString(jsOr(raw["method"], "Cash")),
					TrxID:        jsString(jsOr(raw["trxId"], "")),
					SenderNumber: jsString(jsOr(raw["senderNumber"], "")),
					Status:       status,
					CreatedAt:    jsString(jsOr(raw["createdAt"], strOrNil(prev.CreatedAt), now)),
					ConfirmedAt:  optStr(raw["confirmedAt"], prev.ConfirmedAt),
				})
				restored++
			}
			d.Payments = next.values()
			sortByCreatedAsc(d.Payments, func(x PaymentRecord) string { return x.CreatedAt })
		}

		if arr, ok := payloadArray(payload, "reviews"); ok && (replace || len(arr) > 0) {
			next := newOrderedMap[ReviewRecord]()
			if !replace {
				for _, rv := range d.Reviews {
					next.set(rv.ID, rv)
				}
			}
			for _, item := range arr {
				raw, ok := asObject(item)
				if !ok || !isString(raw["id"]) || !isString(raw["requestId"]) {
					continue
				}
				n := jsNumber(raw["rating"])
				if !jsTruthy(n) {
					n = 5
				}
				rating := min(5, max(1, jsRound(n)))
				next.set(raw["id"].(string), ReviewRecord{
					ID:         raw["id"].(string),
					RequestID:  raw["requestId"].(string),
					CustomerID: jsString(jsOr(raw["customerId"], "")),
					WorkerID:   jsString(jsOr(raw["workerId"], "")),
					Rating:     rating,
					Comment:    jsString(jsOr(raw["comment"], "")),
					CreatedAt:  jsString(jsOr(raw["createdAt"], now)),
				})
				restored++
			}
			d.Reviews = next.values()
			sortByCreatedAsc(d.Reviews, func(x ReviewRecord) string { return x.CreatedAt })
		}

		if arr, ok := payloadArray(payload, "smsLogs"); ok && (replace || len(arr) > 0) {
			next := newOrderedMap[SmsLogRecord]()
			if !replace {
				for _, s := range d.SmsLogs {
					next.set(s.ID, s)
				}
			}
			for _, item := range arr {
				raw, ok := asObject(item)
				if !ok || !isString(raw["id"]) {
					continue
				}
				next.set(raw["id"].(string), SmsLogRecord{
					ID:      raw["id"].(string),
					Phone:   jsString(jsOr(raw["phone"], "")),
					Message: jsString(jsOr(raw["message"], "")),
					SentAt:  jsString(jsOr(raw["sentAt"], now)),
				})
				restored++
			}
			logs := next.values()
			sort.SliceStable(logs, func(i, j int) bool { return logs[i].SentAt > logs[j].SentAt })
			if len(logs) > 100 {
				logs = logs[:100]
			}
			d.SmsLogs = logs
		}

		if arr, ok := payloadArray(payload, "adminLogs"); ok && (replace || len(arr) > 0) {
			next := newOrderedMap[AdminActionLog]()
			if !replace {
				for _, l := range d.AdminLogs {
					next.set(l.ID, l)
				}
			}
			for _, item := range arr {
				raw, ok := asObject(item)
				if !ok || !isString(raw["id"]) {
					continue
				}
				next.set(raw["id"].(string), AdminActionLog{
					ID:        raw["id"].(string),
					Category:  jsString(jsOr(raw["category"], "settings")),
					Action:    jsString(jsOr(raw["action"], "")),
					Detail:    jsString(jsOr(raw["detail"], "")),
					CreatedAt: jsString(jsOr(raw["createdAt"], now)),
				})
				restored++
			}
			logs := next.values()
			sort.SliceStable(logs, func(i, j int) bool { return logs[i].CreatedAt > logs[j].CreatedAt })
			if len(logs) > 200 {
				logs = logs[:200]
			}
			d.AdminLogs = logs
		}

		reviewCount, requestCount = len(d.Reviews), len(d.Requests)
		return nil
	})
	if err != nil {
		writeSaveFailed(w)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":           true,
		"restored":     restored,
		"reviewCount":  reviewCount,
		"requestCount": requestCount,
	})
}

// ---------------- ADMIN DATA RESET ----------------

func (a *App) handleAdminReset(w http.ResponseWriter, r *http.Request, _ UserRecord) {
	body, ok := readJSONBody(w, r, jsonLimitDefault)
	if !ok {
		return
	}
	if body.trimmed("confirmText") != "RESET" {
		writeErr(w, http.StatusBadRequest, "Please type RESET to confirm clearing data.")
		return
	}
	opt := func(k string) bool { return jsTruthy(body.get(k)) }
	clearRequests, clearPayments, clearReviews := opt("clearRequests"), opt("clearPayments"), opt("clearReviews")
	clearWorkers, clearCustomers, clearLogs := opt("clearWorkers"), opt("clearCustomers"), opt("clearLogs")
	restoreCatalog := opt("restoreDefaultCatalog")
	if !(clearRequests || clearPayments || clearReviews || clearWorkers || clearCustomers || clearLogs || restoreCatalog) {
		writeErr(w, http.StatusBadRequest, "Select at least one data category to reset.")
		return
	}

	type counts struct {
		Requests        int  `json:"requests"`
		Payments        int  `json:"payments"`
		Reviews         int  `json:"reviews"`
		Workers         int  `json:"workers"`
		Customers       int  `json:"customers"`
		AdminLogs       int  `json:"adminLogs"`
		SmsLogs         int  `json:"smsLogs"`
		CatalogRestored bool `json:"catalogRestored"`
	}
	var c counts
	var filesToDelete []string
	deletable := func(name string) bool {
		return name != "" && safeFilenameRe.MatchString(name) && !strings.HasPrefix(name, "sample-")
	}

	err := a.store.Write(func(d *DB) error {
		if clearRequests {
			c.Requests = len(d.Requests)
			for _, rq := range d.Requests {
				if deletable(rq.IssuePhoto) {
					filesToDelete = append(filesToDelete, filepath.Join(a.store.Uploads.Issues, rq.IssuePhoto))
				}
			}
			d.Requests = []RequestRecord{}
		}
		if clearPayments {
			c.Payments = len(d.Payments)
			d.Payments = []PaymentRecord{}
		}
		if clearReviews {
			c.Reviews = len(d.Reviews)
			d.Reviews = []ReviewRecord{}
		}
		if clearWorkers || clearCustomers {
			removed := map[string]bool{}
			kept := []UserRecord{}
			for _, u := range d.Users {
				switch {
				case u.Role == "admin": // admin accounts are strictly protected from deletion
					kept = append(kept, u)
				case u.Role == "worker" && clearWorkers:
					c.Workers++
					removed[u.ID] = true
					if deletable(u.NidPhoto) {
						filesToDelete = append(filesToDelete, filepath.Join(a.store.Uploads.Nid, u.NidPhoto))
					}
					if deletable(u.ProfilePhoto) {
						filesToDelete = append(filesToDelete, filepath.Join(a.store.Uploads.Profiles, u.ProfilePhoto))
					}
				case u.Role == "customer" && clearCustomers:
					c.Customers++
					removed[u.ID] = true
				default:
					kept = append(kept, u)
				}
			}
			d.Users = kept
			if len(removed) > 0 {
				d.removeSessions(func(s SessionRecord) bool { return !removed[s.UserID] })
				if clearWorkers && !clearRequests {
					for i := range d.Requests {
						if d.Requests[i].WorkerID != "" && removed[d.Requests[i].WorkerID] {
							d.Requests[i].WorkerID = ""
						}
					}
				}
			}
		}
		if restoreCatalog {
			d.Services = copyCatalog(DefaultServices)
			d.Areas = copyCatalog(DefaultSylhetAreas)
			c.CatalogRestored = true
		}
		if clearLogs {
			c.AdminLogs, c.SmsLogs = len(d.AdminLogs), len(d.SmsLogs)
			d.AdminLogs = []AdminActionLog{}
			d.SmsLogs = []SmsLogRecord{}
		} else {
			parts := []string{}
			if clearRequests {
				parts = append(parts, "requests ("+strconv.Itoa(c.Requests)+")")
			}
			if clearPayments {
				parts = append(parts, "payments ("+strconv.Itoa(c.Payments)+")")
			}
			if clearReviews {
				parts = append(parts, "reviews ("+strconv.Itoa(c.Reviews)+")")
			}
			if clearWorkers {
				parts = append(parts, "workers ("+strconv.Itoa(c.Workers)+")")
			}
			if clearCustomers {
				parts = append(parts, "customers ("+strconv.Itoa(c.Customers)+")")
			}
			if restoreCatalog {
				parts = append(parts, "default catalog restored")
			}
			appendAdminLog(d, "settings", "Admin Data Reset", "Cleared: "+strings.Join(parts, ", "))
		}
		return nil
	})
	if err != nil {
		writeSaveFailed(w)
		return
	}
	// Clean up removed uploads outside the lock
	for _, p := range filesToDelete {
		_ = os.Remove(p)
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "cleared": c})
}

// ---------------- GO STANDARD-LIBRARY PROJECT BUNDLE & ZIP ----------------

func (a *App) handleGoProjectFiles(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"files": a.goFiles})
}

func (a *App) handleGoProjectDownload(w http.ResponseWriter, r *http.Request) {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	modified := time.Now()
	for _, f := range a.goFiles {
		hdr := &zip.FileHeader{Name: f.Path, Method: zip.Deflate, Modified: modified}
		fw, err := zw.CreateHeader(hdr)
		if err == nil {
			_, err = fw.Write([]byte(f.Content))
		}
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not build servicehub-go.zip.")
			return
		}
	}
	if err := zw.Close(); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not build servicehub-go.zip.")
		return
	}
	h := w.Header()
	h.Set("Content-Type", "application/zip")
	h.Set("Content-Disposition", `attachment; filename="servicehub-go.zip"`)
	h.Set("Content-Length", strconv.Itoa(buf.Len()))
	h.Set("Cache-Control", "no-store, no-transform")
	h.Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(buf.Bytes())
}
