package main

import (
	"net/http"
	"strconv"
	"strings"
	"time"
)

type CustomerRequestView struct {
	Req         ServiceRequest
	Service     ServiceItem
	Area        AreaItem
	WorkerName  string
	WorkerPhone string
	Payment     *Payment
	Review      *Review
}

func (a *App) handleCustomerDashboard(w http.ResponseWriter, r *http.Request) {
	u := a.currentUser(r)
	var services []ServiceItem
	var areas []AreaItem
	var items []CustomerRequestView

	a.store.Read(func(d *Data) {
		services = append(services, d.Services...)
		areas = append(areas, d.Areas...)
		svcMap := map[string]ServiceItem{}
		for _, s := range d.Services {
			svcMap[s.ID] = s
		}
		areaMap := map[string]AreaItem{}
		for _, ar := range d.Areas {
			areaMap[ar.ID] = ar
		}
		userMap := map[string]User{}
		for _, us := range d.Users {
			userMap[us.ID] = us
		}

		for i := len(d.Requests) - 1; i >= 0; i-- {
			req := d.Requests[i]
			if req.CustomerID != u.ID {
				continue
			}
			view := CustomerRequestView{
				Req:     req,
				Service: svcMap[req.ServiceID],
				Area:    areaMap[req.AreaID],
			}
			if req.WorkerID != "" && (req.Status == "Assigned" || req.Status == "In Progress" || req.Status == "Completed" || req.Status == "Paid") {
				if wk, ok := userMap[req.WorkerID]; ok {
					view.WorkerName = wk.Name
					view.WorkerPhone = wk.Phone
				}
			}
			for _, p := range d.Payments {
				if p.RequestID == req.ID {
					cp := p
					view.Payment = &cp
					break
				}
			}
			for _, rv := range d.Reviews {
				if rv.RequestID == req.ID {
					cr := rv
					view.Review = &cr
					break
				}
			}
			items = append(items, view)
		}
	})

	a.render(w, r, "customer.html", map[string]any{
		"Services": services,
		"Areas":    areas,
		"Requests": items,
	})
}

func (a *App) handleCustomerProfile(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Redirect(w, r, "/customer", http.StatusSeeOther)
		return
	}
	u := a.currentUser(r)
	name := strings.TrimSpace(r.FormValue("name"))
	address := strings.TrimSpace(r.FormValue("address"))
	if name == "" || address == "" {
		setFlash(w, "Name and address are required.")
		http.Redirect(w, r, "/customer", http.StatusSeeOther)
		return
	}
	_ = a.store.Update(func(d *Data) error {
		for i := range d.Users {
			if d.Users[i].ID == u.ID {
				d.Users[i].Name = name
				d.Users[i].Address = address
				break
			}
		}
		return nil
	})
	setFlash(w, "Profile updated.")
	http.Redirect(w, r, "/customer", http.StatusSeeOther)
}

func (a *App) handleCustomerNewRequest(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Redirect(w, r, "/customer", http.StatusSeeOther)
		return
	}
	u := a.currentUser(r)
	serviceID := strings.TrimSpace(r.FormValue("service_id"))
	areaID := strings.TrimSpace(r.FormValue("area_id"))
	address := strings.TrimSpace(r.FormValue("address"))
	problem := strings.TrimSpace(r.FormValue("problem"))
	preferred := strings.TrimSpace(r.FormValue("preferred_datetime"))

	if serviceID == "" || areaID == "" || address == "" || problem == "" || preferred == "" {
		setFlash(w, "All request fields are required.")
		http.Redirect(w, r, "/customer", http.StatusSeeOther)
		return
	}
	now := time.Now().Format(time.RFC3339)
	_ = a.store.Update(func(d *Data) error {
		d.Requests = append(d.Requests, ServiceRequest{
			ID:                "req_" + RandomHex(4),
			CustomerID:        u.ID,
			ServiceID:         serviceID,
			AreaID:            areaID,
			Address:           address,
			Problem:           problem,
			PreferredDateTime: preferred,
			Status:            "Pending",
			CreatedAt:         now,
			UpdatedAt:         now,
		})
		return nil
	})
	setFlash(w, "Service request posted! Waiting for admin to set the final price.")
	http.Redirect(w, r, "/customer", http.StatusSeeOther)
}

func (a *App) handleCustomerAcceptPrice(w http.ResponseWriter, r *http.Request) {
	u := a.currentUser(r)
	id := r.FormValue("id")
	_ = a.store.Update(func(d *Data) error {
		for i := range d.Requests {
			if d.Requests[i].ID == id && d.Requests[i].CustomerID == u.ID && d.Requests[i].Status == "Priced" {
				d.Requests[i].Status = "Confirmed"
				d.Requests[i].UpdatedAt = time.Now().Format(time.RFC3339)
				break
			}
		}
		return nil
	})
	setFlash(w, "Price accepted! Admin will assign a verified technician shortly.")
	http.Redirect(w, r, "/customer", http.StatusSeeOther)
}

func (a *App) handleCustomerCancel(w http.ResponseWriter, r *http.Request) {
	u := a.currentUser(r)
	id := r.FormValue("id")
	_ = a.store.Update(func(d *Data) error {
		for i := range d.Requests {
			req := &d.Requests[i]
			if req.ID == id && req.CustomerID == u.ID && (req.Status == "Pending" || req.Status == "Priced") {
				req.Status = "Cancelled"
				req.UpdatedAt = time.Now().Format(time.RFC3339)
				break
			}
		}
		return nil
	})
	setFlash(w, "Request cancelled.")
	http.Redirect(w, r, "/customer", http.StatusSeeOther)
}

func (a *App) handleCustomerCompleteRequest(w http.ResponseWriter, r *http.Request) {
	u := a.currentUser(r)
	id := r.FormValue("id")
	bothCompleted := false
	_ = a.store.Update(func(d *Data) error {
		for i := range d.Requests {
			req := &d.Requests[i]
			if req.ID == id && req.CustomerID == u.ID && req.Status == "In Progress" {
				req.CustomerCompleted = true
				req.UpdatedAt = time.Now().Format(time.RFC3339)
				if req.WorkerCompleted && req.CustomerCompleted {
					req.Status = "Completed"
					bothCompleted = true
				}
				break
			}
		}
		return nil
	})
	if bothCompleted {
		setFlash(w, "Both you and the technician confirmed completion! Job is now Completed (Unpaid).")
	} else {
		setFlash(w, "You confirmed completion. Waiting for the technician to also mark Completed.")
	}
	http.Redirect(w, r, "/customer", http.StatusSeeOther)
}

func (a *App) handleCustomerPay(w http.ResponseWriter, r *http.Request) {
	u := a.currentUser(r)
	id := r.FormValue("id")
	method := strings.TrimSpace(r.FormValue("method"))
	trxID := strings.TrimSpace(r.FormValue("trx_id"))
	sender := strings.TrimSpace(r.FormValue("sender_number"))

	if method != "Cash" && method != "bKash" && method != "Nagad" {
		setFlash(w, "Choose Cash, bKash, or Nagad.")
		http.Redirect(w, r, "/customer", http.StatusSeeOther)
		return
	}
	if method != "Cash" && (trxID == "" || !bdPhoneRegex.MatchString(sender)) {
		setFlash(w, "For bKash/Nagad, enter a valid sender phone number and transaction ID.")
		http.Redirect(w, r, "/customer", http.StatusSeeOther)
		return
	}

	_ = a.store.Update(func(d *Data) error {
		for _, p := range d.Payments {
			if p.RequestID == id {
				return nil
			}
		}
		for _, req := range d.Requests {
			if req.ID == id && req.CustomerID == u.ID && req.Status == "Completed" {
				d.Payments = append(d.Payments, Payment{
					ID:           "pay_" + RandomHex(4),
					RequestID:    req.ID,
					CustomerID:   u.ID,
					Amount:       req.Price,
					Method:       method,
					TrxID:        trxID,
					SenderNumber: sender,
					Status:       "Awaiting confirmation",
					CreatedAt:    time.Now().Format(time.RFC3339),
				})
				break
			}
		}
		return nil
	})
	setFlash(w, "Payment submitted! Status: Awaiting admin confirmation.")
	http.Redirect(w, r, "/customer", http.StatusSeeOther)
}

func (a *App) handleCustomerReview(w http.ResponseWriter, r *http.Request) {
	u := a.currentUser(r)
	id := r.FormValue("id")
	rating, _ := strconv.Atoi(r.FormValue("rating"))
	comment := strings.TrimSpace(r.FormValue("comment"))
	if rating < 1 || rating > 5 || comment == "" {
		setFlash(w, "Please choose 1-5 stars and write a short review.")
		http.Redirect(w, r, "/customer", http.StatusSeeOther)
		return
	}
	_ = a.store.Update(func(d *Data) error {
		for _, rv := range d.Reviews {
			if rv.RequestID == id {
				return nil
			}
		}
		for _, req := range d.Requests {
			if req.ID == id && req.CustomerID == u.ID && req.Status == "Paid" {
				d.Reviews = append(d.Reviews, Review{
					ID:         "rev_" + RandomHex(4),
					RequestID:  req.ID,
					CustomerID: u.ID,
					WorkerID:   req.WorkerID,
					Rating:     rating,
					Comment:    comment,
					CreatedAt:  time.Now().Format(time.RFC3339),
				})
				break
			}
		}
		return nil
	})
	setFlash(w, "Thank you for your review!")
	http.Redirect(w, r, "/customer", http.StatusSeeOther)
}
