package main

import (
	"archive/zip"
	"bytes"
	"encoding/base64"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// A 1x1 PNG.
var tinyPNG, _ = base64.StdEncoding.DecodeString(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")

type client struct {
	t     *testing.T
	base  string
	token string
}

func newTestServer(t *testing.T, root string) (*httptest.Server, *App) {
	t.Helper()
	t.Setenv("ADMIN_PASSWORD", "")
	app, err := newApp(root, "")
	if err != nil {
		t.Fatalf("newApp: %v", err)
	}
	srv := httptest.NewServer(app.routes())
	t.Cleanup(srv.Close)
	return srv, app
}

func (c *client) do(method, path string, body any) (int, map[string]any) {
	c.t.Helper()
	var rdr io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rdr = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, c.base+path, rdr)
	req.Header.Set("X-Requested-With", "ServiceHub")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	return c.send(req)
}

func (c *client) send(req *http.Request) (int, map[string]any) {
	c.t.Helper()
	if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		c.t.Fatalf("%s %s: %v", req.Method, req.URL.Path, err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	out := map[string]any{}
	_ = json.Unmarshal(raw, &out)
	return res.StatusCode, out
}

func (c *client) multipart(method, path string, fields map[string]string, fileField string, file []byte, fileMime string) (int, map[string]any) {
	c.t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	for k, v := range fields {
		_ = mw.WriteField(k, v)
	}
	if fileField != "" {
		h := textproto.MIMEHeader{}
		h.Set("Content-Disposition", `form-data; name="`+fileField+`"; filename="photo.png"`)
		h.Set("Content-Type", fileMime)
		fw, _ := mw.CreatePart(h)
		_, _ = fw.Write(file)
	}
	mw.Close()
	req, _ := http.NewRequest(method, c.base+path, &buf)
	req.Header.Set("X-Requested-With", "ServiceHub")
	req.Header.Set("Content-Type", mw.FormDataContentType())
	return c.send(req)
}

func (c *client) login(phone, password string) map[string]any {
	c.t.Helper()
	status, body := c.do("POST", "/api/auth/login", map[string]any{"phone": phone, "password": password})
	if status != 200 {
		c.t.Fatalf("login %s: %d %v", phone, status, body)
	}
	c.token = body["token"].(string)
	return body["user"].(map[string]any)
}

func expect(t *testing.T, label string, gotStatus, wantStatus int, body map[string]any) {
	t.Helper()
	if gotStatus != wantStatus {
		t.Fatalf("%s: got HTTP %d, want %d (body %v)", label, gotStatus, wantStatus, body)
	}
}

func obj(v any) map[string]any { m, _ := v.(map[string]any); return m }

func TestFullServiceLifecycle(t *testing.T) {
	root := t.TempDir()
	srv, _ := newTestServer(t, root)
	anon := &client{t: t, base: srv.URL}

	// Bootstrap and CSRF
	st, boot := anon.do("GET", "/api/bootstrap", nil)
	expect(t, "bootstrap", st, 200, boot)
	if boot["user"] != nil || len(boot["services"].([]any)) != 7 || boot["companyPaymentNumber"] != "01700-112233" {
		t.Fatalf("unexpected bootstrap: %v", boot)
	}
	if obj(boot["publicStats"])["verifiedWorkers"].(float64) != 2 {
		t.Fatalf("verifiedWorkers: %v", boot["publicStats"])
	}
	req, _ := http.NewRequest("POST", srv.URL+"/api/auth/login", strings.NewReader(`{}`))
	req.Header.Set("Content-Type", "application/json")
	if st, b := anon.send(req); st != 403 || b["error"] != "Invalid request origin." {
		t.Fatalf("csrf: %d %v", st, b)
	}

	// Login errors carry the field the form highlights
	st, b := anon.do("POST", "/api/auth/login", map[string]any{"phone": "01711000001", "password": "nope"})
	if st != 401 || b["field"] != "password" {
		t.Fatalf("bad password: %d %v", st, b)
	}
	st, b = anon.do("POST", "/api/auth/login", map[string]any{"phone": "+8801799999999", "password": "x"})
	if st != 401 || b["field"] != "phone" {
		t.Fatalf("unknown phone: %d %v", st, b)
	}

	// Customer registration (Bengali digits are normalised) and duplicate detection
	cust := &client{t: t, base: srv.URL}
	st, b = cust.do("POST", "/api/auth/register-customer", map[string]any{
		"name": "রহিম", "phone": "০১৯১২৩৪৫৬৭৮", "address": "Zindabazar, Sylhet", "password": "secret1"})
	expect(t, "register customer", st, 201, b)
	cust.token = b["token"].(string)
	u := obj(b["user"])
	if u["phone"] != "01912345678" || u["role"] != "customer" {
		t.Fatalf("registered user: %v", u)
	}
	if _, leaked := u["passwordHash"]; leaked {
		t.Fatal("passwordHash must not be sent to the client")
	}
	st, b = anon.do("POST", "/api/auth/register-customer", map[string]any{
		"name": "Dup", "phone": "01912345678", "address": "Sylhet", "password": "secret1"})
	if st != 409 || b["field"] != "phone" {
		t.Fatalf("duplicate phone: %d %v", st, b)
	}

	// Visit times in the past are refused; from now onwards they are accepted
	futureVisit := time.Now().In(bangladeshTime).Add(48 * time.Hour).Format("2006-01-02T15:04")
	pastVisit := time.Now().In(bangladeshTime).Add(-2 * time.Hour).Format("2006-01-02T15:04")
	st, b = cust.do("POST", "/api/customer/requests", map[string]any{
		"serviceId": "svc_electrician", "areaId": "area_kotwali", "address": "House 1, Zindabazar",
		"problem": "Ceiling fan makes sparks when switched on", "preferredDateTime": pastVisit})
	if st != 400 || !strings.Contains(b["error"].(string), "not in the past") {
		t.Fatalf("past visit time: %d %v", st, b)
	}

	// Customer creates a request with an issue photo (multipart)
	st, b = cust.multipart("POST", "/api/customer/requests", map[string]string{
		"serviceId": "svc_electrician", "areaId": "area_kotwali", "address": "House 1, Zindabazar",
		"problem": "Ceiling fan makes sparks when switched on", "preferredDateTime": futureVisit,
	}, "issuePhoto", tinyPNG, "image/png")
	expect(t, "create request", st, 201, b)
	reqItem := obj(b["request"])
	reqID := reqItem["id"].(string)
	if reqItem["status"] != "Pending" || reqItem["serviceNameEn"] != "Electrician" || reqItem["price"].(float64) != 0 {
		t.Fatalf("created request: %v", reqItem)
	}
	photoURL := reqItem["issuePhotoUrl"].(string)
	if !strings.HasPrefix(photoURL, "/api/uploads/issue/issue_") || !strings.HasSuffix(photoURL, ".png") {
		t.Fatalf("issue photo url: %s", photoURL)
	}

	// Issue photo is private to its customer, the admin and the assigned worker
	photoReq, _ := http.NewRequest("GET", srv.URL+photoURL, nil)
	if st, _ := cust.send(photoReq); st != 200 {
		t.Fatalf("owner photo fetch: %d", st)
	}
	other := &client{t: t, base: srv.URL}
	other.login("01711000002", "customer123")
	photoReq, _ = http.NewRequest("GET", srv.URL+photoURL, nil)
	if st, _ := other.send(photoReq); st != 403 {
		t.Fatalf("other customer photo fetch: %d", st)
	}

	// SVG uploads are refused
	st, b = cust.multipart("POST", "/api/customer/requests", map[string]string{}, "issuePhoto", []byte("<svg/>"), "image/svg+xml")
	if st != 400 || b["field"] != "issuePhoto" {
		t.Fatalf("svg upload: %d %v", st, b)
	}

	// Admin prices, customer accepts, admin assigns
	admin := &client{t: t, base: srv.URL}
	admin.login("admin", "admin123")
	st, b = admin.do("POST", "/api/admin/requests/"+reqID+"/price", map[string]any{"price": "1499.6"})
	expect(t, "price", st, 200, b)
	if obj(b["request"])["price"].(float64) != 1500 || obj(b["request"])["status"] != "Priced" {
		t.Fatalf("priced: %v", b)
	}
	st, b = cust.do("POST", "/api/customer/requests/"+reqID+"/accept", nil)
	expect(t, "accept", st, 200, b)

	st, b = admin.do("POST", "/api/admin/requests/"+reqID+"/assign", map[string]any{"workerId": "usr_work_2"})
	if st != 400 || !strings.Contains(b["error"].(string), "skill") {
		t.Fatalf("skill mismatch: %d %v", st, b)
	}
	st, b = admin.do("POST", "/api/admin/requests/"+reqID+"/assign", map[string]any{"workerId": "usr_work_1"})
	expect(t, "assign", st, 200, b)
	if !strings.Contains(obj(b["smsLog"])["message"].(string), "Price: BDT 1500.") {
		t.Fatalf("sms: %v", b["smsLog"])
	}
	if obj(b["request"])["workerName"] != "Kamrul Hasan" {
		t.Fatalf("worker contact should be visible once assigned: %v", b["request"])
	}

	// Worker starts and both sides confirm completion
	worker := &client{t: t, base: srv.URL}
	worker.login("01811000001", "worker123")
	photoReq, _ = http.NewRequest("GET", srv.URL+photoURL, nil)
	if st, _ := worker.send(photoReq); st != 200 {
		t.Fatalf("assigned worker photo fetch: %d", st)
	}
	st, b = worker.do("POST", "/api/worker/jobs/"+reqID+"/start", nil)
	expect(t, "start", st, 200, b)
	st, b = worker.do("POST", "/api/worker/jobs/"+reqID+"/complete", nil)
	expect(t, "worker complete", st, 200, b)
	if b["bothCompleted"] != false || b["alreadyConfirmed"] != false {
		t.Fatalf("worker complete flags: %v", b)
	}
	st, b = cust.do("POST", "/api/customer/requests/"+reqID+"/complete", nil)
	expect(t, "customer complete", st, 200, b)
	if b["bothCompleted"] != true || obj(b["request"])["status"] != "Completed" {
		t.Fatalf("customer complete: %v", b)
	}

	// Payment, admin confirmation, review
	st, b = cust.do("POST", "/api/customer/requests/"+reqID+"/pay", map[string]any{
		"method": "bKash", "trxId": "TRX12345", "senderNumber": "01912345678"})
	expect(t, "pay", st, 201, b)
	payID := obj(b["payment"])["id"].(string)
	st, b = cust.do("POST", "/api/customer/requests/"+reqID+"/pay", map[string]any{"method": "Cash"})
	if st != 400 || !strings.Contains(b["error"].(string), "already") {
		t.Fatalf("double pay: %d %v", st, b)
	}
	st, b = admin.do("POST", "/api/admin/payments/"+payID+"/confirm", nil)
	expect(t, "confirm payment", st, 200, b)
	st, b = cust.do("POST", "/api/customer/requests/"+reqID+"/review", map[string]any{"rating": 4.5, "comment": "Great"})
	expect(t, "fractional rating rejected", st, 400, b)
	st, b = cust.do("POST", "/api/customer/requests/"+reqID+"/review", map[string]any{"rating": 5, "comment": "Fixed quickly"})
	expect(t, "review", st, 201, b)

	st, b = anon.do("GET", "/api/public/reviews", nil)
	expect(t, "public reviews", st, 200, b)
	first := obj(b["reviews"].([]any)[0])
	if first["comment"] != "Fixed quickly" || first["workerName"] != "Kamrul Hasan" || first["customerName"] != "রহিম" {
		t.Fatalf("newest review first: %v", first)
	}

	// Worker dashboard shows the earning
	st, b = worker.do("GET", "/api/worker/dashboard", nil)
	expect(t, "dashboard", st, 200, b)
	if b["totalEarnings"].(float64) != 1500+1100 {
		t.Fatalf("earnings: %v", b["totalEarnings"])
	}

	// Admin overview stats
	st, b = admin.do("GET", "/api/admin/overview", nil)
	expect(t, "overview", st, 200, b)
	stats := obj(b["stats"])
	if stats["paidJobs"].(float64) != 3 || stats["totalRevenue"].(float64) != 4200 || stats["pendingWorkers"].(float64) != 1 {
		t.Fatalf("stats: %v", stats)
	}
	for _, w := range b["workers"].([]any) {
		if _, leaked := obj(w)["passwordHash"]; leaked {
			t.Fatal("overview leaked passwordHash")
		}
	}

	// Role guards
	st, b = cust.do("GET", "/api/admin/overview", nil)
	expect(t, "customer on admin route", st, 403, b)
	st, b = anon.do("GET", "/api/customer/requests", nil)
	expect(t, "anonymous on customer route", st, 401, b)
	nidReq, _ := http.NewRequest("GET", srv.URL+"/api/uploads/nid/sample-nid-kamrul.svg", nil)
	if st, _ := cust.send(nidReq); st != 403 {
		t.Fatalf("NID must be admin-only, got %d", st)
	}

	// Data survives a restart (data.json round trip)
	_, app2 := newTestServer(t, root)
	app2.store.Read(func(db *DB) {
		if db.reviewForRequest(reqID) == nil || db.findUser(u["id"].(string)) == nil {
			t.Fatal("data not persisted to data.json")
		}
	})
}

func TestWorkerRegistrationAndProfile(t *testing.T) {
	srv, _ := newTestServer(t, t.TempDir())
	w := &client{t: t, base: srv.URL}
	dataURL := "data:image/png;base64," + base64.StdEncoding.EncodeToString(tinyPNG)

	st, b := w.do("POST", "/api/auth/register-worker", map[string]any{
		"name": "Jamal Uddin", "phone": "01722222222", "address": "Ambarkhana, Sylhet",
		"areaId": "area_jalalabad", "password": "worker99", "nidNumber": "১৯৯০ ১২৩৪-৫৬৭৮",
		"experienceYears": "৭", "workHistory": "Five years of AC repair",
		"skills": []any{"svc_ac_tech", "svc_unknown"}, "nidPhotoDataUrl": dataURL,
	})
	expect(t, "register worker", st, 201, b)
	w.token = b["token"].(string)
	u := obj(b["user"])
	if u["approvalStatus"] != "pending" || u["nidNumber"] != "199012345678" || u["experienceYears"].(float64) != 7 {
		t.Fatalf("worker record: %v", u)
	}
	if skills := u["skills"].([]any); len(skills) != 1 || skills[0] != "svc_ac_tech" {
		t.Fatalf("skills: %v", skills)
	}
	if !strings.HasPrefix(u["nidPhotoUrl"].(string), "/api/uploads/nid/nid_") {
		t.Fatalf("nid url: %v", u["nidPhotoUrl"])
	}

	st, b = w.do("GET", "/api/worker/dashboard", nil)
	if st != 200 || b["approved"] != false || b["approvalStatus"] != "pending" {
		t.Fatalf("pending dashboard: %d %v", st, b)
	}

	// Missing NID photo is reported on the right field
	st, b = (&client{t: t, base: srv.URL}).do("POST", "/api/auth/register-worker", map[string]any{
		"name": "No Nid", "phone": "01733333333", "address": "Sylhet", "password": "worker99",
		"skills": "svc_plumber", "workHistory": "Plumbing"})
	if st != 400 || b["field"] != "nidPhoto" {
		t.Fatalf("missing nid: %d %v", st, b)
	}

	// Profile update over multipart, with skills sent as a JSON string
	st, b = w.multipart("PUT", "/api/worker/profile", map[string]string{
		"name": "Jamal Uddin Ahmed", "areaId": "area_kotwali", "address": "Ambarkhana Point, Sylhet",
		"experienceYears": "8", "workHistory": "Eight years of AC repair",
		"skills": `["svc_ac_tech","svc_electrician"]`,
	}, "profilePhoto", tinyPNG, "image/png")
	expect(t, "worker profile", st, 200, b)
	u = obj(b["user"])
	if u["name"] != "Jamal Uddin Ahmed" || len(u["skills"].([]any)) != 2 || u["areaNameEn"] != "Kotwali (Sylhet Sadar)" {
		t.Fatalf("updated profile: %v", u)
	}
	if !strings.HasPrefix(u["profilePhotoUrl"].(string), "/api/uploads/profile/profile_") {
		t.Fatalf("profile photo: %v", u["profilePhotoUrl"])
	}
}

func TestExistingDataJSONStillWorks(t *testing.T) {
	src, err := os.ReadFile(filepath.Join("..", "data.json"))
	if err != nil {
		t.Skip("no data.json in the project root")
	}
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "data.json"), src, 0o644); err != nil {
		t.Fatal(err)
	}
	srv, app := newTestServer(t, root)

	// A password hash written by the Node.js server verifies in Go
	c := &client{t: t, base: srv.URL}
	var hasSeedCustomer bool
	app.store.Read(func(db *DB) {
		u := db.findUser("usr_cust_1")
		hasSeedCustomer = u != nil && verifyPassword("customer123", u.PasswordHash)
	})
	if hasSeedCustomer {
		c.login("01711000001", "customer123")
		st, b := c.do("GET", "/api/customer/requests", nil)
		expect(t, "customer requests from existing data", st, 200, b)
	}

	// Re-saving keeps every record: compare the decoded original and rewritten files
	var before, after map[string]any
	_ = json.Unmarshal(src, &before)
	rewritten, _ := os.ReadFile(filepath.Join(root, "data.json"))
	_ = json.Unmarshal(rewritten, &after)
	for _, key := range []string{"users", "requests", "payments", "reviews", "services", "areas", "smsLogs", "adminLogs"} {
		bl, _ := before[key].([]any)
		al, _ := after[key].([]any)
		if len(bl) != len(al) {
			t.Errorf("%s: %d records before, %d after", key, len(bl), len(al))
		}
	}
	if !jsonEqual(before["requests"], after["requests"]) || !jsonEqual(before["payments"], after["payments"]) {
		t.Error("requests/payments changed when the Go server re-saved data.json")
	}
}

func jsonEqual(a, b any) bool {
	ja, _ := json.Marshal(a)
	jb, _ := json.Marshal(b)
	return bytes.Equal(ja, jb)
}

func TestAdminToolsAndBundle(t *testing.T) {
	srv, _ := newTestServer(t, t.TempDir())
	admin := &client{t: t, base: srv.URL}
	admin.login("admin", "admin123")

	st, b := admin.do("POST", "/api/admin/services", map[string]any{"nameEn": "Painter"})
	expect(t, "add service", st, 201, b)
	svc := obj(b["service"])
	if svc["nameBn"] != "Painter" || !strings.HasPrefix(svc["id"].(string), "svc_") {
		t.Fatalf("service: %v", svc)
	}
	st, b = admin.do("PUT", "/api/admin/settings/payment-number", map[string]any{"companyPaymentNumber": "01800-000000"})
	expect(t, "payment number", st, 200, b)

	st, b = admin.do("GET", "/api/admin/cloud-sync/export", nil)
	expect(t, "export", st, 200, b)
	for _, u := range b["users"].([]any) {
		if _, leaked := obj(u)["passwordHash"]; leaked {
			t.Fatal("cloud export leaked passwordHash")
		}
	}
	st, b = admin.do("POST", "/api/admin/cloud-sync/hydrate", map[string]any{
		"users":   []any{map[string]any{"id": "usr_cloud", "phone": "01755555555", "name": "Cloud User", "role": "customer"}},
		"reviews": []any{map[string]any{"id": "rev_cloud", "requestId": "req_1006", "rating": "9", "comment": "ok"}},
	})
	expect(t, "hydrate", st, 200, b)
	if b["restored"].(float64) != 2 || b["reviewCount"].(float64) != 3 {
		t.Fatalf("hydrate summary: %v", b)
	}
	cloud := &client{t: t, base: srv.URL}
	cloud.login("01755555555", "customer123") // restored users get the default password

	st, b = admin.do("POST", "/api/admin/reset", map[string]any{"confirmText": "reset", "clearRequests": true})
	expect(t, "reset needs RESET", st, 400, b)
	st, b = admin.do("POST", "/api/admin/reset", map[string]any{"confirmText": "RESET", "clearRequests": true, "clearCustomers": true})
	expect(t, "reset", st, 200, b)
	if obj(b["cleared"])["requests"].(float64) != 7 || obj(b["cleared"])["customers"].(float64) != 3 {
		t.Fatalf("cleared: %v", b["cleared"])
	}

	st, b = admin.do("GET", "/api/go-project/files", nil)
	expect(t, "go files", st, 200, b)
	if n := len(b["files"].([]any)); n != 21 {
		t.Fatalf("go bundle files: %d", n)
	}
	res, err := http.Get(srv.URL + "/api/go-project/download")
	if err != nil {
		t.Fatal(err)
	}
	zipBytes, _ := io.ReadAll(res.Body)
	res.Body.Close()
	zr, err := zip.NewReader(bytes.NewReader(zipBytes), int64(len(zipBytes)))
	if err != nil || len(zr.File) != 21 || !bytes.HasPrefix(zipBytes, []byte("PK\x03\x04")) {
		t.Fatalf("zip: err=%v files=%d", err, len(zr.File))
	}

	st, b = admin.do("GET", "/api/does-not-exist", nil)
	expect(t, "unknown api route", st, 404, b)
}

func TestJSHelpers(t *testing.T) {
	cases := map[string]string{
		"+8801712345678": "01712345678",
		"8801712345678":  "01712345678",
		"1712345678":     "01712345678",
		"০১৭১২-৩৪৫ ৬৭৮":  "01712345678",
		" Admin ":        "admin",
	}
	for in, want := range cases {
		if got := normalizePhone(in); got != want {
			t.Errorf("normalizePhone(%q) = %q, want %q", in, got, want)
		}
	}
	if jsLen("রহিম") != 4 || jsLen("ab") != 2 {
		t.Error("jsLen must count UTF-16 units like JavaScript")
	}
	if jsNumber("") != 0 || jsNumber(" 12 ") != 12 || isFinite(jsNumber("12abc")) || jsNumber("0x10") != 16 {
		t.Error("jsNumber does not match Number()")
	}
	if jsRound(2.5) != 3 || jsRound(-2.5) != -2 {
		t.Error("jsRound does not match Math.round")
	}
	if encodeURIComponent("a b&c.jpg") != "a%20b%26c.jpg" {
		t.Error("encodeURIComponent mismatch")
	}
	if jsNumberString(1500) != "1500" || jsNumberString(0.5) != "0.5" {
		t.Error("jsNumberString mismatch")
	}
}

func TestIsPastVisitTime(t *testing.T) {
	now := time.Date(2026, 12, 8, 14, 0, 0, 0, bangladeshTime)
	cases := map[string]bool{
		"2026-12-08T13:00":    true,  // an hour ago
		"2026-12-08T13:58":    false, // within the grace period
		"2026-12-08T14:00":    false, // right now
		"2026-12-09T09:30":    false, // tomorrow
		"2026-12-07 10:00":    true,  // older seed-data format
		"Flexible":            false, // unknown formats are left alone
		"2026-12-08T14:30:00": false,
	}
	for in, want := range cases {
		if got := isPastVisitTime(in, now); got != want {
			t.Errorf("isPastVisitTime(%q) = %v, want %v", in, got, want)
		}
	}
}
