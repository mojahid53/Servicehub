package main

import (
	"net/http"
	"time"
)

type WorkerJobView struct {
	Req           ServiceRequest
	Service       ServiceItem
	Area          AreaItem
	CustomerName  string
	CustomerPhone string
}

func (a *App) handleWorkerDashboard(w http.ResponseWriter, r *http.Request) {
	u := a.currentUser(r)
	if u.ApprovalStatus != "approved" {
		a.render(w, r, "worker.html", map[string]any{
			"Approved": false,
		})
		return
	}

	var activeJobs []WorkerJobView
	var history []WorkerJobView
	totalEarnings := 0

	a.store.Read(func(d *Data) {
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
			if req.WorkerID != u.ID {
				continue
			}
			cust := userMap[req.CustomerID]
			view := WorkerJobView{
				Req:           req,
				Service:       svcMap[req.ServiceID],
				Area:          areaMap[req.AreaID],
				CustomerName:  cust.Name,
				CustomerPhone: cust.Phone,
			}
			if req.Status == "Assigned" || req.Status == "In Progress" {
				activeJobs = append(activeJobs, view)
			} else if req.Status == "Completed" || req.Status == "Paid" {
				history = append(history, view)
				totalEarnings += req.Price
			}
		}
	})

	a.render(w, r, "worker.html", map[string]any{
		"Approved":      true,
		"ActiveJobs":    activeJobs,
		"History":       history,
		"TotalEarnings": totalEarnings,
	})
}

func (a *App) handleWorkerAvailability(w http.ResponseWriter, r *http.Request) {
	u := a.currentUser(r)
	if u.ApprovalStatus != "approved" {
		http.Redirect(w, r, "/worker", http.StatusSeeOther)
		return
	}
	_ = a.store.Update(func(d *Data) error {
		for i := range d.Users {
			if d.Users[i].ID == u.ID {
				d.Users[i].Available = !d.Users[i].Available
				break
			}
		}
		return nil
	})
	setFlash(w, "Availability status updated.")
	http.Redirect(w, r, "/worker", http.StatusSeeOther)
}

func (a *App) handleWorkerStartJob(w http.ResponseWriter, r *http.Request) {
	u := a.currentUser(r)
	id := r.FormValue("id")
	_ = a.store.Update(func(d *Data) error {
		for i := range d.Requests {
			req := &d.Requests[i]
			if req.ID == id && req.WorkerID == u.ID && req.Status == "Assigned" {
				req.Status = "In Progress"
				req.UpdatedAt = time.Now().Format(time.RFC3339)
				break
			}
		}
		return nil
	})
	setFlash(w, "Job marked In Progress.")
	http.Redirect(w, r, "/worker", http.StatusSeeOther)
}

func (a *App) handleWorkerCompleteJob(w http.ResponseWriter, r *http.Request) {
	u := a.currentUser(r)
	id := r.FormValue("id")
	bothCompleted := false
	_ = a.store.Update(func(d *Data) error {
		for i := range d.Requests {
			req := &d.Requests[i]
			if req.ID == id && req.WorkerID == u.ID && req.Status == "In Progress" {
				req.WorkerCompleted = true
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
		setFlash(w, "Both you and the customer confirmed completion! Job is now Completed (Unpaid).")
	} else {
		setFlash(w, "You marked work completed. Waiting for the customer to also confirm completion.")
	}
	http.Redirect(w, r, "/worker", http.StatusSeeOther)
}
