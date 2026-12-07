package main

import (
	"fmt"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type AdminStats struct {
	Customers         int
	TotalCustomers    int
	Workers           int
	TotalWorkers      int
	AvailableWorkers  int
	PendingWorkers    int
	RejectedWorkers   int
	BlockedUsers      int
	PendingRequests   int
	PricedRequests    int
	ConfirmedRequests int
	ActiveJobs        int
	CompletedJobs     int
	UnpaidJobs        int
	PaidJobs          int
	TotalRevenue      int
}

type AdminRequestView struct {
	Req             ServiceRequest
	Service         ServiceItem
	Area            AreaItem
	CustomerName    string
	CustomerPhone   string
	WorkerName      string
	EligibleWorkers []User
}

func (a *App) handleAdminNIDPhoto(w http.ResponseWriter, r *http.Request) {
	file := filepath.Base(strings.TrimPrefix(r.URL.Path, "/admin/nid/"))
	if file == "." || file == "" || strings.Contains(file, "..") {
		http.NotFound(w, r)
		return
	}
	baseDir, _ := filepath.Abs(filepath.Join("uploads", "nid"))
	fullPath, _ := filepath.Abs(filepath.Join(baseDir, file))
	if !strings.HasPrefix(fullPath, baseDir+string(filepath.Separator)) {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return
	}
	http.ServeFile(w, r, fullPath)
}

func (a *App) handleAdminDashboard(w http.ResponseWriter, r *http.Request) {
	filterStatus := r.URL.Query().Get("status")
	filterArea := r.URL.Query().Get("area")
	filterService := r.URL.Query().Get("service")

	var stats AdminStats
	var pendingWorkers []User
	var allUsers []User
	var reqViews []AdminRequestView
	var payments []Payment
	var reviews []Review
	var services []ServiceItem
	var areas []AreaItem
	var smsLogs []SMSLog

	a.store.Read(func(d *Data) {
		services = append(services, d.Services...)
		areas = append(areas, d.Areas...)
		payments = append(payments, d.Payments...)
		reviews = append(reviews, d.Reviews...)
		smsLogs = append(smsLogs, d.SMSLogs...)

		svcMap := map[string]ServiceItem{}
		for _, s := range d.Services {
			svcMap[s.ID] = s
		}
		areaMap := map[string]AreaItem{}
		for _, ar := range d.Areas {
			areaMap[ar.ID] = ar
		}
		userMap := map[string]User{}
		for _, u := range d.Users {
			userMap[u.ID] = u
			if u.Role != "admin" && u.Blocked {
				stats.BlockedUsers++
			}
			if u.Role == "customer" {
				stats.TotalCustomers++
				if !u.Blocked {
					stats.Customers++
				}
				allUsers = append(allUsers, u)
			} else if u.Role == "worker" {
				stats.TotalWorkers++
				if u.ApprovalStatus == "approved" {
					allUsers = append(allUsers, u)
					if !u.Blocked {
						stats.Workers++
						if u.Available {
							stats.AvailableWorkers++
						}
					}
				} else if u.ApprovalStatus == "pending" {
					stats.PendingWorkers++
					pendingWorkers = append(pendingWorkers, u)
				} else if u.ApprovalStatus == "rejected" {
					stats.RejectedWorkers++
				}
			}
		}

		for _, p := range d.Payments {
			if p.Status == "Paid" {
				stats.TotalRevenue += p.Amount
			}
		}

		for i := len(d.Requests) - 1; i >= 0; i-- {
			req := d.Requests[i]
			switch req.Status {
			case "Pending":
				stats.PendingRequests++
			case "Priced":
				stats.PricedRequests++
			case "Confirmed":
				stats.ConfirmedRequests++
			case "Assigned", "In Progress":
				stats.ActiveJobs++
			case "Completed":
				stats.CompletedJobs++
				stats.UnpaidJobs++
			case "Paid":
				stats.CompletedJobs++
				stats.PaidJobs++
			}

			if filterStatus != "" && req.Status != filterStatus {
				continue
			}
			if filterArea != "" && req.AreaID != filterArea {
				continue
			}
			if filterService != "" && req.ServiceID != filterService {
				continue
			}

			var eligible []User
			for _, u := range d.Users {
				if u.Role == "worker" && u.ApprovalStatus == "approved" && u.Available && !u.Blocked {
					for _, sk := range u.Skills {
						if sk == req.ServiceID {
							eligible = append(eligible, u)
							break
						}
					}
				}
			}
			cust := userMap[req.CustomerID]
			wk := userMap[req.WorkerID]
			reqViews = append(reqViews, AdminRequestView{
				Req:             req,
				Service:         svcMap[req.ServiceID],
				Area:            areaMap[req.AreaID],
				CustomerName:    cust.Name,
				CustomerPhone:   cust.Phone,
				WorkerName:      wk.Name,
				EligibleWorkers: eligible,
			})
		}
	})

	a.render(w, r, "admin.html", map[string]any{
		"Stats":          stats,
		"PendingWorkers": pendingWorkers,
		"Users":          allUsers,
		"Requests":       reqViews,
		"Payments":       payments,
		"Reviews":        reviews,
		"Services":       services,
		"Areas":          areas,
		"SMSLogs":        smsLogs,
		"FilterStatus":   filterStatus,
		"FilterArea":     filterArea,
		"FilterService":  filterService,
	})
}

func (a *App) handleAdminVerifyWorker(w http.ResponseWriter, r *http.Request) {
	id := r.FormValue("id")
	action := r.FormValue("action")
	_ = a.store.Update(func(d *Data) error {
		for i := range d.Users {
			if d.Users[i].ID == id && d.Users[i].Role == "worker" {
				if action == "approve" {
					d.Users[i].ApprovalStatus = "approved"
				} else {
					d.Users[i].ApprovalStatus = "rejected"
				}
				break
			}
		}
		return nil
	})
	setFlash(w, "Worker verification status updated.")
	http.Redirect(w, r, "/admin", http.StatusSeeOther)
}

func (a *App) handleAdminPriceRequest(w http.ResponseWriter, r *http.Request) {
	id := r.FormValue("id")
	price, _ := strconv.Atoi(r.FormValue("price"))
	if price <= 0 {
		setFlash(w, "Price must be a positive number.")
		http.Redirect(w, r, "/admin", http.StatusSeeOther)
		return
	}
	updated := false
	wasPriced := false
	_ = a.store.Update(func(d *Data) error {
		for i := range d.Requests {
			if d.Requests[i].ID == id && (d.Requests[i].Status == "Pending" || d.Requests[i].Status == "Priced") {
				wasPriced = d.Requests[i].Status == "Priced"
				d.Requests[i].Price = price
				d.Requests[i].Status = "Priced"
				d.Requests[i].UpdatedAt = time.Now().Format(time.RFC3339)
				updated = true
				break
			}
		}
		return nil
	})
	if updated && wasPriced {
		setFlash(w, "Quoted price updated.")
	} else if updated {
		setFlash(w, "Final price sent to customer.")
	} else {
		setFlash(w, "Price can only be edited while Pending or Priced.")
	}
	http.Redirect(w, r, "/admin", http.StatusSeeOther)
}

func (a *App) handleAdminRejectRequest(w http.ResponseWriter, r *http.Request) {
	id := r.FormValue("id")
	reason := strings.TrimSpace(r.FormValue("reason"))
	if reason == "" {
		setFlash(w, "Please provide a rejection reason.")
		http.Redirect(w, r, "/admin", http.StatusSeeOther)
		return
	}
	_ = a.store.Update(func(d *Data) error {
		for i := range d.Requests {
			if d.Requests[i].ID == id && (d.Requests[i].Status == "Pending" || d.Requests[i].Status == "Priced") {
				d.Requests[i].Status = "Rejected"
				d.Requests[i].RejectReason = reason
				d.Requests[i].UpdatedAt = time.Now().Format(time.RFC3339)
				break
			}
		}
		return nil
	})
	setFlash(w, "Request rejected.")
	http.Redirect(w, r, "/admin", http.StatusSeeOther)
}

func (a *App) handleAdminAssignWorker(w http.ResponseWriter, r *http.Request) {
	id := r.FormValue("id")
	workerID := strings.TrimSpace(r.FormValue("worker_id"))
	if workerID == "" {
		setFlash(w, "Please choose a technician from the dropdown before assigning.")
		http.Redirect(w, r, "/admin", http.StatusSeeOther)
		return
	}
	var smsPhone, smsMsg string
	reassigned := false
	sameWorker := false

	_ = a.store.Update(func(d *Data) error {
		var worker *User
		for i := range d.Users {
			if d.Users[i].ID == workerID && d.Users[i].Role == "worker" && d.Users[i].ApprovalStatus == "approved" && d.Users[i].Available && !d.Users[i].Blocked {
				worker = &d.Users[i]
				break
			}
		}
		if worker == nil {
			return nil
		}
		for i := range d.Requests {
			req := &d.Requests[i]
			if req.ID == id && (req.Status == "Confirmed" || req.Status == "Assigned") {
				if req.Status == "Assigned" && req.WorkerID == worker.ID {
					sameWorker = true
					break
				}
				reassigned = req.Status == "Assigned"
				req.WorkerID = worker.ID
				req.Status = "Assigned"
				req.UpdatedAt = time.Now().Format(time.RFC3339)
				smsPhone = worker.Phone
				smsMsg = fmt.Sprintf("ServiceHub Job #%s assigned! Price: BDT %d. Preferred: %s. Address: %s", req.ID, req.Price, req.PreferredDateTime, req.Address)
				break
			}
		}
		return nil
	})
	if sameWorker {
		setFlash(w, "That technician is already assigned. Choose a different technician to reassign.")
	} else if smsPhone != "" {
		a.sendSMS(smsPhone, smsMsg)
		if reassigned {
			setFlash(w, "Technician reassigned and placeholder SMS logged.")
		} else {
			setFlash(w, "Worker assigned and placeholder SMS logged.")
		}
	} else {
		setFlash(w, "Select an approved, available technician.")
	}
	http.Redirect(w, r, "/admin", http.StatusSeeOther)
}

func (a *App) handleAdminConfirmPayment(w http.ResponseWriter, r *http.Request) {
	payID := r.FormValue("id")
	now := time.Now().Format(time.RFC3339)
	_ = a.store.Update(func(d *Data) error {
		for i := range d.Payments {
			if d.Payments[i].ID == payID && d.Payments[i].Status != "Paid" {
				d.Payments[i].Status = "Paid"
				d.Payments[i].ConfirmedAt = now
				for j := range d.Requests {
					if d.Requests[j].ID == d.Payments[i].RequestID {
						d.Requests[j].Status = "Paid"
						d.Requests[j].UpdatedAt = now
						break
					}
				}
				break
			}
		}
		return nil
	})
	setFlash(w, "Payment confirmed! Request is now Paid.")
	http.Redirect(w, r, "/admin", http.StatusSeeOther)
}

func (a *App) handleAdminMarkPaid(w http.ResponseWriter, r *http.Request) {
	reqID := r.FormValue("id")
	now := time.Now().Format(time.RFC3339)
	_ = a.store.Update(func(d *Data) error {
		for i := range d.Requests {
			if d.Requests[i].ID == reqID && d.Requests[i].Status == "Completed" {
				foundPay := false
				for j := range d.Payments {
					if d.Payments[j].RequestID == reqID {
						d.Payments[j].Status = "Paid"
						d.Payments[j].ConfirmedAt = now
						foundPay = true
						break
					}
				}
				if !foundPay {
					d.Payments = append(d.Payments, Payment{
						ID:           "pay_" + RandomHex(4),
						RequestID:    d.Requests[i].ID,
						CustomerID:   d.Requests[i].CustomerID,
						Amount:       d.Requests[i].Price,
						Method:       "Cash",
						TrxID:        "CASH-ADMIN",
						SenderNumber: "CASH",
						Status:       "Paid",
						CreatedAt:    now,
						ConfirmedAt:  now,
					})
				}
				d.Requests[i].Status = "Paid"
				d.Requests[i].UpdatedAt = now
				break
			}
		}
		return nil
	})
	setFlash(w, "Completed job marked Paid!")
	http.Redirect(w, r, "/admin", http.StatusSeeOther)
}

func (a *App) handleAdminToggleBlockUser(w http.ResponseWriter, r *http.Request) {
	id := r.FormValue("id")
	_ = a.store.Update(func(d *Data) error {
		for i := range d.Users {
			if d.Users[i].ID == id && d.Users[i].Role != "admin" {
				d.Users[i].Blocked = !d.Users[i].Blocked
				break
			}
		}
		return nil
	})
	setFlash(w, "User block status toggled.")
	http.Redirect(w, r, "/admin", http.StatusSeeOther)
}

func (a *App) handleAdminDeleteUser(w http.ResponseWriter, r *http.Request) {
	id := r.FormValue("id")
	_ = a.store.Update(func(d *Data) error {
		kept := d.Users[:0]
		for _, u := range d.Users {
			if u.ID == id && u.Role != "admin" {
				continue
			}
			kept = append(kept, u)
		}
		d.Users = kept
		return nil
	})
	setFlash(w, "User deleted.")
	http.Redirect(w, r, "/admin", http.StatusSeeOther)
}

func (a *App) handleAdminAddService(w http.ResponseWriter, r *http.Request) {
	en := strings.TrimSpace(r.FormValue("name_en"))
	bn := strings.TrimSpace(r.FormValue("name_bn"))
	if en != "" {
		_ = a.store.Update(func(d *Data) error {
			d.Services = append(d.Services, ServiceItem{ID: "svc_" + RandomHex(4), NameEN: en, NameBN: bn})
			return nil
		})
		setFlash(w, "Service added.")
	}
	http.Redirect(w, r, "/admin", http.StatusSeeOther)
}

func (a *App) handleAdminDeleteService(w http.ResponseWriter, r *http.Request) {
	id := r.FormValue("id")
	_ = a.store.Update(func(d *Data) error {
		kept := d.Services[:0]
		for _, s := range d.Services {
			if s.ID != id {
				kept = append(kept, s)
			}
		}
		d.Services = kept
		return nil
	})
	setFlash(w, "Service removed.")
	http.Redirect(w, r, "/admin", http.StatusSeeOther)
}

func (a *App) handleAdminAddArea(w http.ResponseWriter, r *http.Request) {
	en := strings.TrimSpace(r.FormValue("name_en"))
	bn := strings.TrimSpace(r.FormValue("name_bn"))
	if en != "" {
		_ = a.store.Update(func(d *Data) error {
			d.Areas = append(d.Areas, AreaItem{ID: "area_" + RandomHex(4), NameEN: en, NameBN: bn})
			return nil
		})
		setFlash(w, "Area added.")
	}
	http.Redirect(w, r, "/admin", http.StatusSeeOther)
}

func (a *App) handleAdminDeleteArea(w http.ResponseWriter, r *http.Request) {
	id := r.FormValue("id")
	_ = a.store.Update(func(d *Data) error {
		kept := d.Areas[:0]
		for _, ar := range d.Areas {
			if ar.ID != id {
				kept = append(kept, ar)
			}
		}
		d.Areas = kept
		return nil
	})
	setFlash(w, "Area removed.")
	http.Redirect(w, r, "/admin", http.StatusSeeOther)
}
