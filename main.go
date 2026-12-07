package main

import (
	"fmt"
	"html/template"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type App struct {
	store                *Store
	templates            map[string]*template.Template
	companyPaymentNumber string
}

func main() {
	adminPass := os.Getenv("ADMIN_PASSWORD")
	if strings.TrimSpace(adminPass) == "" {
		adminPass = "admin123"
	}
	companyPay := os.Getenv("COMPANY_PAYMENT_NUMBER")
	if strings.TrimSpace(companyPay) == "" {
		companyPay = "01700-112233"
	}
	port := os.Getenv("PORT")
	if strings.TrimSpace(port) == "" {
		port = "8080"
	}

	store, err := NewStore("data.json", adminPass)
	if err != nil {
		log.Fatalf("Failed to initialize data.json store: %v", err)
	}

	app := &App{
		store:                store,
		templates:            loadTemplates(),
		companyPaymentNumber: companyPay,
	}

	mux := http.NewServeMux()

	// Static CSS and public worker profile photos
	mux.Handle("/static/", http.StripPrefix("/static/", http.FileServer(http.Dir("static"))))
	mux.Handle("/uploads/profiles/", http.StripPrefix("/uploads/profiles/", http.FileServer(http.Dir(filepath.Join("uploads", "profiles")))))
	// Private NID photo route: ONLY admin can access!
	mux.HandleFunc("/admin/nid/", app.requireRole("admin", app.handleAdminNIDPhoto))

	// Public & Auth routes
	mux.HandleFunc("/", app.handleHome)
	mux.HandleFunc("/lang", app.handleToggleLang)
	mux.HandleFunc("/login", app.handleLogin)
	mux.HandleFunc("/logout", app.handleLogout)
	mux.HandleFunc("/register/customer", app.handleCustomerRegister)
	mux.HandleFunc("/register/worker", app.handleWorkerRegister)

	// Customer routes
	mux.HandleFunc("/customer", app.requireRole("customer", app.handleCustomerDashboard))
	mux.HandleFunc("/customer/profile", app.requireRole("customer", app.handleCustomerProfile))
	mux.HandleFunc("/customer/requests/new", app.requireRole("customer", app.handleCustomerNewRequest))
	mux.HandleFunc("/customer/requests/accept", app.requireRole("customer", app.handleCustomerAcceptPrice))
	mux.HandleFunc("/customer/requests/cancel", app.requireRole("customer", app.handleCustomerCancel))
	mux.HandleFunc("/customer/requests/complete", app.requireRole("customer", app.handleCustomerCompleteRequest))
	mux.HandleFunc("/customer/requests/pay", app.requireRole("customer", app.handleCustomerPay))
	mux.HandleFunc("/customer/requests/review", app.requireRole("customer", app.handleCustomerReview))

	// Worker routes
	mux.HandleFunc("/worker", app.requireRole("worker", app.handleWorkerDashboard))
	mux.HandleFunc("/worker/availability", app.requireRole("worker", app.handleWorkerAvailability))
	mux.HandleFunc("/worker/jobs/start", app.requireRole("worker", app.handleWorkerStartJob))
	mux.HandleFunc("/worker/jobs/complete", app.requireRole("worker", app.handleWorkerCompleteJob))

	// Admin routes
	mux.HandleFunc("/admin", app.requireRole("admin", app.handleAdminDashboard))
	mux.HandleFunc("/admin/workers/verify", app.requireRole("admin", app.handleAdminVerifyWorker))
	mux.HandleFunc("/admin/requests/price", app.requireRole("admin", app.handleAdminPriceRequest))
	mux.HandleFunc("/admin/requests/reject", app.requireRole("admin", app.handleAdminRejectRequest))
	mux.HandleFunc("/admin/requests/assign", app.requireRole("admin", app.handleAdminAssignWorker))
	mux.HandleFunc("/admin/requests/mark-paid", app.requireRole("admin", app.handleAdminMarkPaid))
	mux.HandleFunc("/admin/payments/confirm", app.requireRole("admin", app.handleAdminConfirmPayment))
	mux.HandleFunc("/admin/users/block", app.requireRole("admin", app.handleAdminToggleBlockUser))
	mux.HandleFunc("/admin/users/delete", app.requireRole("admin", app.handleAdminDeleteUser))
	mux.HandleFunc("/admin/services/add", app.requireRole("admin", app.handleAdminAddService))
	mux.HandleFunc("/admin/services/delete", app.requireRole("admin", app.handleAdminDeleteService))
	mux.HandleFunc("/admin/areas/add", app.requireRole("admin", app.handleAdminAddArea))
	mux.HandleFunc("/admin/areas/delete", app.requireRole("admin", app.handleAdminDeleteArea))

	fmt.Printf("ServiceHub Go server running on http://localhost:%s\n", port)
	fmt.Printf("Admin login -> phone: admin | password: %s\n", "(from ADMIN_PASSWORD env or default admin123)")
	log.Fatal(http.ListenAndServe(":"+port, mux))
}

func loadTemplates() map[string]*template.Template {
	funcs := template.FuncMap{
		"t":            translate,
		"serviceLabel": serviceLabel,
		"areaLabel":    areaLabel,
		"hasSkill": func(skills []string, id string) bool {
			for _, s := range skills {
				if s == id {
					return true
				}
			}
			return false
		},
	}

	pages := []string{"home.html", "login.html", "register_customer.html", "register_worker.html", "customer.html", "worker.html", "admin.html"}
	out := make(map[string]*template.Template, len(pages))
	for _, page := range pages {
		tmpl := template.Must(template.New("layout.html").Funcs(funcs).ParseFiles(
			filepath.Join("templates", "layout.html"),
			filepath.Join("templates", page),
		))
		out[page] = tmpl
	}
	return out
}

func (a *App) render(w http.ResponseWriter, r *http.Request, page string, data map[string]any) {
	if data == nil {
		data = map[string]any{}
	}
	data["Lang"] = getLang(r)
	data["Flash"] = popFlash(w, r)
	data["User"] = a.currentUser(r)
	data["CompanyPaymentNumber"] = a.companyPaymentNumber

	tmpl, ok := a.templates[page]
	if !ok {
		http.Error(w, "Template not found: "+page, http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	if err := tmpl.ExecuteTemplate(w, "layout.html", data); err != nil {
		log.Printf("template error (%s): %v", page, err)
	}
}

// sendSMS is a clean placeholder ready to replace with BulkSMSBD or SSL Wireless HTTP API later.
func (a *App) sendSMS(phone, message string) {
	log.Printf("[SMS PLACEHOLDER] To=%s | Message=%s", phone, message)
	_ = a.store.Update(func(d *Data) error {
		d.SMSLogs = append([]SMSLog{{
			ID:      "sms_" + RandomHex(4),
			Phone:   phone,
			Message: message,
			SentAt:  time.Now().Format(time.RFC3339),
		}}, d.SMSLogs...)
		return nil
	})
}
