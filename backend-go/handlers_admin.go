package main

import (
	"errors"
	"net/http"
)

func (a *App) companyPaymentNumber(db *DB) string {
	if stored := jsTrim(db.CompanyPaymentNumber); stored != "" && paymentNumberRe.MatchString(stored) {
		return stored
	}
	return a.defaultPaymentNumber
}

// ---------------- ADMIN PANEL APIs ----------------

func (a *App) handleAdminOverview(w http.ResponseWriter, r *http.Request, _ UserRecord) {
	var resp map[string]any
	a.store.Read(func(db *DB) {
		var s AdminStats
		workers := []PublicUser{}
		users := []PublicUser{}
		for i := range db.Users {
			u := &db.Users[i]
			switch u.Role {
			case "customer":
				s.TotalCustomers++
				if !u.Blocked {
					s.Customers++
				}
			case "worker":
				s.TotalWorkers++
				if u.ApprovalStatus == "approved" && !u.Blocked {
					s.Workers++
					if u.isAvailable() {
						s.AvailableWorkers++
					}
				}
				switch u.ApprovalStatus {
				case "pending":
					s.PendingWorkers++
				case "rejected":
					s.RejectedWorkers++
				}
				workers = append(workers, db.toPublicUser(u))
			}
			if u.Role != "admin" && u.Blocked {
				s.BlockedUsers++
			}
			// Only registered customers and Admin-approved technicians appear in the Users list
			if u.Role != "admin" && !(u.Role == "worker" && u.ApprovalStatus != "approved") {
				users = append(users, db.toPublicUser(u))
			}
		}
		for _, rq := range db.Requests {
			switch rq.Status {
			case "Pending":
				s.PendingRequests++
			case "Priced":
				s.PricedRequests++
			case "Confirmed":
				s.ConfirmedRequests++
			case "Assigned", "In Progress":
				s.ActiveJobs++
			case "Completed":
				s.CompletedJobs++
				s.UnpaidJobs++
			case "Paid":
				s.CompletedJobs++
				s.PaidJobs++
				s.TotalRevenue += rq.Price
			case "Rejected", "Cancelled":
				s.RejectedCancelledRequests++
			}
		}
		for _, p := range db.Payments {
			if p.Status != "Paid" {
				s.AwaitingPayments++
			}
		}
		s.TotalAdminActions = len(db.AdminLogs)

		requests := []EnrichedRequest{}
		for i := len(db.Requests) - 1; i >= 0; i-- {
			requests = append(requests, db.enrichRequest(&db.Requests[i], true))
		}

		payments := []EnrichedPayment{}
		for i := len(db.Payments) - 1; i >= 0; i-- {
			p := db.Payments[i]
			e := EnrichedPayment{
				PaymentRecord: p,
				CustomerName:  "Unknown",
				ServiceNameEn: "Service",
				ServiceNameBn: "সেবা",
				AreaNameEn:    "Sylhet",
				AreaNameBn:    "সিলেট",
				RequestStatus: "Completed",
			}
			if c := db.findUser(p.CustomerID); c != nil {
				e.CustomerName, e.CustomerPhone = c.Name, c.Phone
			}
			if rq := db.findRequest(func(x *RequestRecord) bool { return x.ID == p.RequestID }); rq != nil {
				e.RequestStatus = rq.Status
				if svc := db.findService(rq.ServiceID); svc != nil {
					e.ServiceNameEn, e.ServiceNameBn = svc.NameEn, svc.NameBn
				}
				if area := db.findArea(rq.AreaID); area != nil {
					e.AreaNameEn, e.AreaNameBn = area.NameEn, area.NameBn
				}
			}
			payments = append(payments, e)
		}

		reviews := []EnrichedReview{}
		for i := len(db.Reviews) - 1; i >= 0; i-- {
			reviews = append(reviews, db.enrichReview(db.Reviews[i], "Customer", "Technician", "Service", "সেবা"))
		}

		resp = map[string]any{
			"stats":                s,
			"workers":              workers,
			"users":                users,
			"requests":             requests,
			"payments":             payments,
			"reviews":              reviews,
			"services":             db.Services,
			"areas":                db.Areas,
			"smsLogs":              db.SmsLogs,
			"adminLogs":            db.AdminLogs,
			"companyPaymentNumber": a.companyPaymentNumber(db),
		}
	})
	writeJSON(w, http.StatusOK, resp)
}

// updateWorker applies mutate to the worker with the given id and returns it.
func (a *App) updateWorker(w http.ResponseWriter, id string, mutate func(db *DB, t *UserRecord)) {
	var result *PublicUser
	if err := a.store.Write(func(db *DB) error {
		t := db.findUser(id)
		if t == nil || t.Role != "worker" {
			return nil
		}
		mutate(db, t)
		p := db.toPublicUser(t)
		result = &p
		return nil
	}); err != nil {
		writeSaveFailed(w)
		return
	}
	if result == nil {
		writeErr(w, http.StatusNotFound, "Worker not found.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"worker": result})
}

func (a *App) handleApproveWorker(w http.ResponseWriter, r *http.Request, _ UserRecord) {
	a.updateWorker(w, r.PathValue("id"), func(db *DB, t *UserRecord) {
		t.ApprovalStatus = "approved"
		if t.Available == nil {
			t.Available = boolPtr(true)
		}
		appendAdminLog(db, "worker", "Approved Worker NID", t.Name+" ("+t.Phone+") approved for active dispatch.")
	})
}

func (a *App) handleRejectWorker(w http.ResponseWriter, r *http.Request, _ UserRecord) {
	a.updateWorker(w, r.PathValue("id"), func(db *DB, t *UserRecord) {
		t.ApprovalStatus = "rejected"
		appendAdminLog(db, "worker", "Rejected Worker NID", t.Name+" ("+t.Phone+") marked rejected.")
	})
}

func (a *App) handleToggleWorkerAvailability(w http.ResponseWriter, r *http.Request, _ UserRecord) {
	a.updateWorker(w, r.PathValue("id"), func(db *DB, t *UserRecord) {
		t.Available = boolPtr(!t.isAvailable())
		state := "Busy"
		if *t.Available {
			state = "Available"
		}
		appendAdminLog(db, "worker", "Updated Worker Availability", t.Name+" marked "+state+".")
	})
}

func (a *App) handlePriceRequest(w http.ResponseWriter, r *http.Request, _ UserRecord) {
	body, ok := readJSONBody(w, r, jsonLimitDefault)
	if !ok {
		return
	}
	price := jsRound(jsNumber(body.get("price")))
	if !body.has("price") || !isFinite(price) || price <= 0 {
		writeErr(w, http.StatusBadRequest, "Enter a valid final price greater than 0 BDT.")
		return
	}
	id := r.PathValue("id")
	var result *EnrichedRequest
	if err := a.store.Write(func(db *DB) error {
		t := db.findRequest(func(rq *RequestRecord) bool {
			return rq.ID == id && (rq.Status == "Pending" || rq.Status == "Priced")
		})
		if t == nil {
			return nil
		}
		action := "Set Final Price"
		if t.Status == "Priced" {
			action = "Updated Final Price"
		}
		t.Price = price
		t.Status = "Priced"
		t.UpdatedAt = isoNow()
		appendAdminLog(db, "request", action, "Request #"+t.ID+" priced at BDT "+jsNumberString(price)+".")
		e := db.enrichRequest(t, true)
		result = &e
		return nil
	}); err != nil {
		writeSaveFailed(w)
		return
	}
	if result == nil {
		writeErr(w, http.StatusBadRequest, "Only Pending or Priced requests can be priced.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"request": result})
}

func (a *App) handleRejectRequest(w http.ResponseWriter, r *http.Request, _ UserRecord) {
	body, ok := readJSONBody(w, r, jsonLimitDefault)
	if !ok {
		return
	}
	reason := body.trimmed("reason")
	if jsLen(reason) < 3 {
		writeErr(w, http.StatusBadRequest, "Please provide a rejection reason.")
		return
	}
	id := r.PathValue("id")
	var result *EnrichedRequest
	if err := a.store.Write(func(db *DB) error {
		t := db.findRequest(func(rq *RequestRecord) bool {
			return rq.ID == id && (rq.Status == "Pending" || rq.Status == "Priced")
		})
		if t == nil {
			return nil
		}
		t.Status = "Rejected"
		t.RejectReason = reason
		t.UpdatedAt = isoNow()
		appendAdminLog(db, "request", "Rejected Request", "Request #"+t.ID+" rejected ("+reason+").")
		e := db.enrichRequest(t, true)
		result = &e
		return nil
	}); err != nil {
		writeSaveFailed(w)
		return
	}
	if result == nil {
		writeErr(w, http.StatusBadRequest, "Only Pending or Priced requests can be rejected.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"request": result})
}

func (a *App) handleAssignRequest(w http.ResponseWriter, r *http.Request, _ UserRecord) {
	body, ok := readJSONBody(w, r, jsonLimitDefault)
	if !ok {
		return
	}
	workerID := body.trimmed("workerId")
	if workerID == "" {
		writeErr(w, http.StatusBadRequest, "Please choose an available technician from the list.")
		return
	}
	id := r.PathValue("id")
	var requestID, workerPhone, smsText string
	err := a.store.Write(func(db *DB) error {
		t := db.findRequest(func(rq *RequestRecord) bool {
			return rq.ID == id && (rq.Status == "Confirmed" || rq.Status == "Assigned")
		})
		if t == nil {
			return codeErr("NOT_ASSIGNABLE")
		}
		worker := db.findUser(workerID)
		if worker == nil || worker.Role != "worker" || worker.ApprovalStatus != "approved" ||
			!worker.isAvailable() || worker.Blocked {
			return codeErr("WORKER_UNAVAILABLE")
		}
		if !worker.hasSkill(t.ServiceID) {
			return codeErr("SKILL_MISMATCH")
		}
		wasAssigned := t.Status == "Assigned"
		if wasAssigned && t.WorkerID == worker.ID {
			return codeErr("SAME_WORKER")
		}
		var prevWorker *UserRecord
		if t.WorkerID != "" {
			prevWorker = db.findUser(t.WorkerID)
		}

		t.WorkerID = worker.ID
		t.Status = "Assigned"
		t.UpdatedAt = isoNow()

		svcName, areaName := "Service", "Sylhet"
		if svc := db.findService(t.ServiceID); svc != nil {
			svcName = svc.NameEn
		}
		if area := db.findArea(t.AreaID); area != nil {
			areaName = area.NameEn
		}
		action, kind := "Assigned Technician", "New"
		detail := "Request #" + t.ID + " assigned to " + worker.Name + " (" + worker.Phone + ")."
		if wasAssigned {
			action, kind = "Reassigned Technician", "Reassigned"
			if prevWorker != nil {
				detail = "Request #" + t.ID + " reassigned from " + prevWorker.Name + " to " + worker.Name + " (" + worker.Phone + ")."
			}
		}
		appendAdminLog(db, "request", action, detail)
		requestID, workerPhone = t.ID, worker.Phone
		smsText = "ServiceHub Dispatch: " + kind + " " + svcName + " job (#" + t.ID + ") in " + areaName +
			". Price: BDT " + jsNumberString(t.Price) + ". Preferred: " + t.PreferredDateTime + ". Open ServiceHub to start."
		return nil
	})
	if err != nil {
		var msg string
		switch {
		case errors.Is(err, codeErr("SAME_WORKER")):
			msg = "This technician is already assigned to this request. Please choose a different technician to reassign."
		case errors.Is(err, codeErr("SKILL_MISMATCH")):
			msg = "Selected technician does not have the required service skill."
		case errors.Is(err, codeErr("WORKER_UNAVAILABLE")):
			msg = "Worker must be approved, unblocked, and marked Available."
		default:
			msg = "Only Confirmed or Assigned requests can be assigned/reassigned."
		}
		writeErr(w, http.StatusBadRequest, msg)
		return
	}

	smsLog, err := a.store.SendSMS(workerPhone, smsText)
	if err != nil {
		writeSaveFailed(w)
		return
	}
	var enriched *EnrichedRequest
	a.store.Read(func(db *DB) {
		if t := db.findRequest(func(rq *RequestRecord) bool { return rq.ID == requestID }); t != nil {
			e := db.enrichRequest(t, true)
			enriched = &e
		}
	})
	writeJSON(w, http.StatusOK, map[string]any{"request": enriched, "smsLog": smsLog})
}

func (a *App) handleConfirmPayment(w http.ResponseWriter, r *http.Request, _ UserRecord) {
	id := r.PathValue("id")
	var result *PaymentRecord
	if err := a.store.Write(func(db *DB) error {
		var pay *PaymentRecord
		for i := range db.Payments {
			if db.Payments[i].ID == id {
				pay = &db.Payments[i]
				break
			}
		}
		if pay == nil || pay.Status == "Paid" {
			return nil
		}
		now := isoNow()
		pay.Status = "Paid"
		pay.ConfirmedAt = now
		if rq := db.findRequest(func(x *RequestRecord) bool { return x.ID == pay.RequestID }); rq != nil {
			rq.Status = "Paid"
			rq.UpdatedAt = now
		}
		appendAdminLog(db, "payment", "Confirmed Payment",
			"Payment "+pay.Method+" BDT "+jsNumberString(pay.Amount)+" for #"+pay.RequestID+" marked Paid.")
		cp := *pay
		result = &cp
		return nil
	}); err != nil {
		writeSaveFailed(w)
		return
	}
	if result == nil {
		writeErr(w, http.StatusBadRequest, "Payment not found or already confirmed.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"payment": result})
}

func (a *App) handleMarkPaid(w http.ResponseWriter, r *http.Request, _ UserRecord) {
	id := r.PathValue("id")
	var resp map[string]any
	if err := a.store.Write(func(db *DB) error {
		t := db.findRequest(func(rq *RequestRecord) bool { return rq.ID == id })
		if t == nil || t.Status != "Completed" {
			return nil
		}
		now := isoNow()
		pay := db.paymentForRequest(t.ID)
		if pay != nil {
			pay.Status = "Paid"
			pay.ConfirmedAt = now
		} else {
			sender := "CASH"
			if c := db.findUser(t.CustomerID); c != nil && c.Phone != "" {
				sender = c.Phone
			}
			db.Payments = append(db.Payments, PaymentRecord{
				ID:           generateID("pay"),
				RequestID:    t.ID,
				CustomerID:   t.CustomerID,
				Amount:       t.Price,
				Method:       "Cash",
				TrxID:        "CASH-ADMIN",
				SenderNumber: sender,
				Status:       "Paid",
				CreatedAt:    now,
				ConfirmedAt:  now,
			})
			pay = &db.Payments[len(db.Payments)-1]
		}
		t.Status = "Paid"
		t.UpdatedAt = now
		appendAdminLog(db, "payment", "Marked Request Paid",
			"Request #"+t.ID+" ("+pay.Method+" BDT "+jsNumberString(pay.Amount)+") marked Paid by Admin.")
		resp = map[string]any{"request": db.enrichRequest(t, true), "payment": *pay}
		return nil
	}); err != nil {
		writeSaveFailed(w)
		return
	}
	if resp == nil {
		writeErr(w, http.StatusBadRequest, "Only Completed (unpaid) requests can be marked Paid.")
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (a *App) handleAdminEditUser(w http.ResponseWriter, r *http.Request, _ UserRecord) {
	writeErr(w, http.StatusForbidden, "Admin cannot edit user or customer profiles.")
}

func (a *App) handleToggleBlock(w http.ResponseWriter, r *http.Request, _ UserRecord) {
	id := r.PathValue("id")
	var result *PublicUser
	if err := a.store.Write(func(db *DB) error {
		t := db.findUser(id)
		if t == nil || t.Role == "admin" {
			return nil
		}
		t.Blocked = !t.Blocked
		if t.Blocked {
			db.removeSessions(func(s SessionRecord) bool { return s.UserID != id })
		}
		action, state := "Unblocked User", "reactivated"
		if t.Blocked {
			action, state = "Blocked User", "blocked"
		}
		appendAdminLog(db, "user", action, t.Name+" ("+t.Role+", "+t.Phone+") "+state+".")
		p := db.toPublicUser(t)
		result = &p
		return nil
	}); err != nil {
		writeSaveFailed(w)
		return
	}
	if result == nil {
		writeErr(w, http.StatusNotFound, "User not found.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": result})
}

func (a *App) handleDeleteUser(w http.ResponseWriter, r *http.Request, _ UserRecord) {
	id := r.PathValue("id")
	removed := false
	if err := a.store.Write(func(db *DB) error {
		t := db.findUser(id)
		if t == nil || t.Role == "admin" {
			return nil
		}
		target := *t
		kept := make([]UserRecord, 0, len(db.Users))
		for _, u := range db.Users {
			if u.ID != id {
				kept = append(kept, u)
			}
		}
		db.Users = kept
		db.removeSessions(func(s SessionRecord) bool { return s.UserID != id })
		appendAdminLog(db, "user", "Deleted User", "Removed "+target.Role+" "+target.Name+" ("+target.Phone+").")
		removed = true
		return nil
	}); err != nil {
		writeSaveFailed(w)
		return
	}
	if !removed {
		writeErr(w, http.StatusNotFound, "User not found or cannot delete admin.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// ---------------- catalog (services & areas) ----------------

type catalogKind struct {
	list      func(db *DB) *[]CatalogItem
	idPrefix  string
	jsonKey   string
	required  string
	notFound  string
	addAction string
	editAct   string
	delAction string
}

var (
	serviceCatalog = catalogKind{
		list: func(db *DB) *[]CatalogItem { return &db.Services }, idPrefix: "svc", jsonKey: "service",
		required: "Service English name is required.", notFound: "Service not found.",
		addAction: "Added Service", editAct: "Edited Service", delAction: "Removed Service",
	}
	areaCatalog = catalogKind{
		list: func(db *DB) *[]CatalogItem { return &db.Areas }, idPrefix: "area", jsonKey: "area",
		required: "Area English name is required.", notFound: "Area not found.",
		addAction: "Added Sylhet Area", editAct: "Edited Sylhet Area", delAction: "Removed Sylhet Area",
	}
)

func catalogNames(body Body) (string, string) {
	nameEn := body.trimmed("nameEn")
	nameBn := body.trimmed("nameBn")
	if nameBn == "" {
		nameBn = nameEn
	}
	return nameEn, nameBn
}

func (a *App) catalogAdd(k catalogKind) authedHandler {
	return func(w http.ResponseWriter, r *http.Request, _ UserRecord) {
		body, ok := readJSONBody(w, r, jsonLimitDefault)
		if !ok {
			return
		}
		nameEn, nameBn := catalogNames(body)
		if jsLen(nameEn) < 2 {
			writeErr(w, http.StatusBadRequest, k.required)
			return
		}
		item := CatalogItem{ID: generateID(k.idPrefix), NameEn: nameEn, NameBn: nameBn}
		if err := a.store.Write(func(db *DB) error {
			l := k.list(db)
			*l = append(*l, item)
			appendAdminLog(db, "catalog", k.addAction, item.NameEn+" / "+item.NameBn)
			return nil
		}); err != nil {
			writeSaveFailed(w)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{k.jsonKey: item})
	}
}

func (a *App) catalogEdit(k catalogKind) authedHandler {
	return func(w http.ResponseWriter, r *http.Request, _ UserRecord) {
		body, ok := readJSONBody(w, r, jsonLimitDefault)
		if !ok {
			return
		}
		nameEn, nameBn := catalogNames(body)
		if jsLen(nameEn) < 2 {
			writeErr(w, http.StatusBadRequest, k.required)
			return
		}
		id := r.PathValue("id")
		var result *CatalogItem
		if err := a.store.Write(func(db *DB) error {
			l := *k.list(db)
			for i := range l {
				if l[i].ID == id {
					l[i].NameEn, l[i].NameBn = nameEn, nameBn
					appendAdminLog(db, "catalog", k.editAct, nameEn+" / "+nameBn)
					cp := l[i]
					result = &cp
					return nil
				}
			}
			return nil
		}); err != nil {
			writeSaveFailed(w)
			return
		}
		if result == nil {
			writeErr(w, http.StatusNotFound, k.notFound)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{k.jsonKey: result})
	}
}

func (a *App) catalogDelete(k catalogKind) authedHandler {
	return func(w http.ResponseWriter, r *http.Request, _ UserRecord) {
		id := r.PathValue("id")
		if err := a.store.Write(func(db *DB) error {
			l := k.list(db)
			kept := make([]CatalogItem, 0, len(*l))
			var found *CatalogItem
			for _, it := range *l {
				if it.ID == id {
					if found == nil {
						cp := it
						found = &cp
					}
					continue
				}
				kept = append(kept, it)
			}
			*l = kept
			if found != nil {
				appendAdminLog(db, "catalog", k.delAction, found.NameEn)
			}
			return nil
		}); err != nil {
			writeSaveFailed(w)
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	}
}

func (a *App) handlePaymentNumber(w http.ResponseWriter, r *http.Request, _ UserRecord) {
	body, ok := readJSONBody(w, r, jsonLimitDefault)
	if !ok {
		return
	}
	raw := body.trimmed("companyPaymentNumber")
	if !paymentNumberRe.MatchString(raw) {
		writeErr(w, http.StatusBadRequest, "Enter a valid bKash/Nagad phone number (e.g. 01700-112233).")
		return
	}
	if err := a.store.Write(func(db *DB) error {
		db.CompanyPaymentNumber = raw
		appendAdminLog(db, "settings", "Updated Payment Number", "Company bKash/Nagad number set to "+raw+".")
		return nil
	}); err != nil {
		writeSaveFailed(w)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"companyPaymentNumber": raw})
}

// ---------------- PUBLIC REVIEWS ----------------

func (a *App) handlePublicReviews(w http.ResponseWriter, r *http.Request) {
	reviews := []EnrichedReview{}
	a.store.Read(func(db *DB) {
		for i := len(db.Reviews) - 1; i >= 0; i-- {
			reviews = append(reviews, db.enrichReview(db.Reviews[i], "Sylhet Customer", "Verified Technician", "Home Service", "হোম সার্ভিস"))
		}
	})
	writeJSON(w, http.StatusOK, map[string]any{"reviews": reviews})
}
