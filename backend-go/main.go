// ServiceHub API server in Go (it replaced the original Express/TypeScript
// server.ts).
//
// It serves the /api routes used by the React frontend, keeps its data in
// data.json and uploads/ in the project root, and serves the
// React frontend (the built dist/ folder, or a running Vite dev server).
//
// Run from the project root:
//
//	go -C backend-go run . -root ..                                (serves dist/)
//	go -C backend-go run . -root .. -vite http://localhost:5173    (development)
package main

import (
	"bufio"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"servicehub-api/gobundle"
)

type App struct {
	store                *Store
	envAdminPass         string
	defaultPaymentNumber string
	goFiles              []gobundle.File
	frontend             http.Handler
}

func main() {
	root := flag.String("root", ".", "project root folder (holds data.json, uploads/ and dist/)")
	viteURL := flag.String("vite", "", "Vite dev server URL to proxy the frontend to (e.g. http://localhost:5173); also read from VITE_DEV_URL")
	openBrowser := flag.Bool("open", false, "open the site in the default browser after starting")
	flag.Parse()

	if err := os.Chdir(*root); err != nil {
		log.Fatalf("Cannot open project root %q: %v", *root, err)
	}
	loadDotEnv(".env")

	app, err := newApp(".", firstNonEmpty(*viteURL, os.Getenv("VITE_DEV_URL")))
	if err != nil {
		log.Fatalf("Failed to start ServiceHub server: %v", err)
	}

	listener, port, err := listen(os.Getenv("PORT"))
	if err != nil {
		log.Fatal(err)
	}
	srv := &http.Server{
		Handler:           app.routes(),
		ReadHeaderTimeout: 15 * time.Second,
	}
	localURL := "http://localhost:" + port
	log.Printf("ServiceHub running on http://0.0.0.0:%s", port)
	log.Printf("Open %s in your browser (Ctrl+C to stop)", localURL)
	if *openBrowser {
		openInBrowser(localURL)
	}
	if err := srv.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatalf("Server stopped: %v", err)
	}
}

// listen binds the requested port. Without an explicit PORT it starts at 3000
// and moves on to the next free port (up to 3010) if 3000 is already in use.
func listen(requested string) (net.Listener, string, error) {
	if requested != "" {
		l, err := net.Listen("tcp", "0.0.0.0:"+requested)
		if err != nil {
			return nil, "", fmt.Errorf("port %s is already in use (another ServiceHub or `npm run dev` may be running). "+
				"Stop it with Ctrl+C in its terminal, or pick another port: $env:PORT=3001", requested)
		}
		return l, requested, nil
	}
	for p := 3000; p <= 3010; p++ {
		port := strconv.Itoa(p)
		if l, err := net.Listen("tcp", "0.0.0.0:"+port); err == nil {
			if p != 3000 {
				log.Printf("Port 3000 is busy (another server is running there), using port %s instead", port)
			}
			return l, port, nil
		}
	}
	return nil, "", errors.New("ports 3000-3010 are all in use; stop the other servers or set $env:PORT")
}

// openInBrowser opens url in the default browser.
func openInBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	if err := cmd.Start(); err != nil {
		log.Printf("Could not open the browser automatically: %v", err)
	}
}

func newApp(root, viteURL string) (*App, error) {
	envAdminPass := jsTrim(os.Getenv("ADMIN_PASSWORD"))
	adminPassword := envAdminPass
	if adminPassword == "" {
		adminPassword = "admin123"
	}
	store, err := NewStore(root, adminPassword, envAdminPass != "")
	if err != nil {
		return nil, err
	}
	files, err := gobundle.Files()
	if err != nil {
		return nil, fmt.Errorf("reading embedded Go project bundle: %w", err)
	}

	defaultPayment := "01700-112233"
	if raw := jsTrim(os.Getenv("COMPANY_PAYMENT_NUMBER")); paymentNumberRe.MatchString(raw) {
		defaultPayment = raw
	}

	app := &App{
		store:                store,
		envAdminPass:         envAdminPass,
		defaultPaymentNumber: defaultPayment,
		goFiles:              files,
	}
	if viteURL != "" {
		target, err := url.Parse(viteURL)
		if err != nil || target.Host == "" {
			return nil, fmt.Errorf("invalid Vite dev server URL %q", viteURL)
		}
		app.frontend = httputil.NewSingleHostReverseProxy(target)
		log.Printf("Frontend: proxying to Vite dev server at %s", viteURL)
	} else {
		dist := filepath.Join(root, "dist")
		if !fileExists(filepath.Join(dist, "index.html")) {
			log.Printf("WARNING: %s not found. Build the frontend with `npm run build`, or start Vite and pass -vite http://localhost:5173.",
				filepath.Join(dist, "index.html"))
		}
		app.frontend = spaHandler(dist)
	}
	return app, nil
}

func (a *App) routes() http.Handler {
	mux := http.NewServeMux()
	admin := func(h authedHandler) http.HandlerFunc { return a.requireRole("admin", h) }
	customer := func(h authedHandler) http.HandlerFunc { return a.requireRole("customer", h) }
	worker := func(h authedHandler) http.HandlerFunc { return a.requireRole("worker", h) }

	// Public & bootstrap
	mux.HandleFunc("GET /api/bootstrap", a.handleBootstrap)
	mux.HandleFunc("POST /api/lang", a.handleLang)

	// Private & profile uploads
	mux.HandleFunc("GET /api/uploads/profile/{filename}", a.handleProfilePhoto)
	mux.HandleFunc("GET /api/uploads/nid/{filename}", admin(a.handleNidPhoto))
	mux.HandleFunc("GET /api/uploads/issue/{filename}", a.requireAuth(a.handleIssuePhoto))

	// Authentication
	mux.HandleFunc("POST /api/auth/login", a.handleLogin)
	mux.HandleFunc("POST /api/auth/claim-admin", a.handleClaimAdmin)
	mux.HandleFunc("POST /api/auth/change-password", a.requireAuth(a.handleChangePassword))
	mux.HandleFunc("POST /api/auth/logout", a.handleLogout)
	mux.HandleFunc("POST /api/auth/register-customer", a.handleRegisterCustomer)
	mux.HandleFunc("POST /api/auth/register-worker", a.handleRegisterWorker)
	mux.HandleFunc("PUT /api/profile", a.requireAuth(a.handleUpdateProfile))

	// Customer panel
	mux.HandleFunc("GET /api/customer/requests", customer(a.handleCustomerRequests))
	mux.HandleFunc("POST /api/customer/requests", customer(a.handleCreateRequest))
	mux.HandleFunc("POST /api/customer/requests/{id}/accept", customer(a.handleAcceptRequest))
	mux.HandleFunc("POST /api/customer/requests/{id}/cancel", customer(a.handleCancelRequest))
	mux.HandleFunc("POST /api/customer/requests/{id}/complete", customer(a.handleCustomerComplete))
	mux.HandleFunc("POST /api/customer/requests/{id}/pay", customer(a.handlePayRequest))
	mux.HandleFunc("POST /api/customer/requests/{id}/review", customer(a.handleReviewRequest))

	// Worker panel
	mux.HandleFunc("GET /api/worker/dashboard", worker(a.handleWorkerDashboard))
	mux.HandleFunc("POST /api/worker/availability", worker(a.handleWorkerAvailability))
	mux.HandleFunc("PUT /api/worker/profile", worker(a.handleWorkerProfile))
	mux.HandleFunc("POST /api/worker/jobs/{id}/start", worker(a.handleWorkerStart))
	mux.HandleFunc("POST /api/worker/jobs/{id}/complete", worker(a.handleWorkerComplete))

	// Admin panel
	mux.HandleFunc("GET /api/admin/overview", admin(a.handleAdminOverview))
	mux.HandleFunc("POST /api/admin/workers/{id}/approve", admin(a.handleApproveWorker))
	mux.HandleFunc("POST /api/admin/workers/{id}/reject", admin(a.handleRejectWorker))
	mux.HandleFunc("POST /api/admin/workers/{id}/toggle-availability", admin(a.handleToggleWorkerAvailability))
	mux.HandleFunc("POST /api/admin/requests/{id}/price", admin(a.handlePriceRequest))
	mux.HandleFunc("POST /api/admin/requests/{id}/reject", admin(a.handleRejectRequest))
	mux.HandleFunc("POST /api/admin/requests/{id}/assign", admin(a.handleAssignRequest))
	mux.HandleFunc("POST /api/admin/payments/{id}/confirm", admin(a.handleConfirmPayment))
	mux.HandleFunc("POST /api/admin/requests/{id}/mark-paid", admin(a.handleMarkPaid))
	mux.HandleFunc("PUT /api/admin/users/{id}", admin(a.handleAdminEditUser))
	mux.HandleFunc("POST /api/admin/users/{id}/toggle-block", admin(a.handleToggleBlock))
	mux.HandleFunc("DELETE /api/admin/users/{id}", admin(a.handleDeleteUser))
	mux.HandleFunc("POST /api/admin/services", admin(a.catalogAdd(serviceCatalog)))
	mux.HandleFunc("PUT /api/admin/services/{id}", admin(a.catalogEdit(serviceCatalog)))
	mux.HandleFunc("DELETE /api/admin/services/{id}", admin(a.catalogDelete(serviceCatalog)))
	mux.HandleFunc("POST /api/admin/areas", admin(a.catalogAdd(areaCatalog)))
	mux.HandleFunc("PUT /api/admin/areas/{id}", admin(a.catalogEdit(areaCatalog)))
	mux.HandleFunc("DELETE /api/admin/areas/{id}", admin(a.catalogDelete(areaCatalog)))
	mux.HandleFunc("PUT /api/admin/settings/payment-number", admin(a.handlePaymentNumber))

	// Public reviews, cloud sync bridge, reset
	mux.HandleFunc("GET /api/public/reviews", a.handlePublicReviews)
	mux.HandleFunc("GET /api/admin/cloud-sync/export", admin(a.handleCloudExport))
	mux.HandleFunc("POST /api/admin/cloud-sync/hydrate", admin(a.handleCloudHydrate))
	mux.HandleFunc("POST /api/admin/reset", admin(a.handleAdminReset))

	// Go standard-library project bundle & zip
	mux.HandleFunc("GET /api/go-project/files", a.handleGoProjectFiles)
	mux.HandleFunc("GET /api/go-project/download", a.handleGoProjectDownload)

	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeErr(w, http.StatusNotFound, "Not found.")
	})
	mux.Handle("/", a.frontend)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if (r.URL.Path == "/api" || strings.HasPrefix(r.URL.Path, "/api/")) && !csrfOK(r) {
			writeErr(w, http.StatusForbidden, "Invalid request origin.")
			return
		}
		mux.ServeHTTP(w, r)
	})
}

// spaHandler serves the built React app from dist/, falling back to
// index.html for client-side routes (like express.static + app.get('*')).
func spaHandler(dist string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "Cannot "+r.Method+" "+r.URL.Path, http.StatusNotFound)
			return
		}
		clean := path.Clean("/" + r.URL.Path)
		hidden := false
		for _, seg := range strings.Split(clean, "/") {
			if strings.HasPrefix(seg, ".") {
				hidden = true
			}
		}
		if !hidden && clean != "/" {
			full := filepath.Join(dist, filepath.FromSlash(clean))
			if info, err := os.Stat(full); err == nil && !info.IsDir() {
				http.ServeFile(w, r, full)
				return
			}
		}
		index := filepath.Join(dist, "index.html")
		if !fileExists(index) {
			http.Error(w, "Frontend not built yet: run `npm run build` in the project root.", http.StatusNotFound)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		http.ServeFile(w, r, index)
	})
}

// loadDotEnv reads KEY=VALUE lines like the dotenv package: existing
// environment variables win, '#' starts a comment, values may be quoted.
func loadDotEnv(file string) {
	f, err := os.Open(file)
	if err != nil {
		return
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		line = strings.TrimPrefix(line, "export ")
		key, val, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		key = strings.TrimSpace(key)
		val = strings.TrimSpace(val)
		if n := len(val); n >= 2 && (val[0] == '"' || val[0] == '\'' || val[0] == '`') {
			if end := strings.IndexByte(val[1:], val[0]); end >= 0 {
				quote := val[0]
				val = val[1 : end+1]
				if quote == '"' {
					val = strings.ReplaceAll(val, `\n`, "\n")
				}
			}
		} else if i := strings.Index(val, " #"); i >= 0 {
			val = strings.TrimSpace(val[:i])
		}
		if _, exists := os.LookupEnv(key); !exists && key != "" {
			_ = os.Setenv(key, val)
		}
	}
	if err := sc.Err(); err != nil {
		log.Printf("Could not read %s completely: %v", file, err)
	}
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}
