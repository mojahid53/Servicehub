package main

// JSON-file store. All data lives in data.json in the project root and
// uploads under uploads/.

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/scrypt"
)

var (
	DefaultServices = []CatalogItem{
		{ID: "svc_electrician", NameEn: "Electrician", NameBn: "ইলেকট্রিশিয়ান"},
		{ID: "svc_ac_tech", NameEn: "AC Technician", NameBn: "এসি টেকনিশিয়ান"},
		{ID: "svc_mason", NameEn: "Mason", NameBn: "রাজমিস্ত্রি"},
		{ID: "svc_fridge_tech", NameEn: "Refrigerator Technician", NameBn: "ফ্রিজ টেকনিশিয়ান"},
		{ID: "svc_washer_tech", NameEn: "Washing Machine Technician", NameBn: "ওয়াশিং মেশিন টেকনিশিয়ান"},
		{ID: "svc_tile_fitter", NameEn: "Tile Fitter", NameBn: "টাইলস মিস্ত্রি"},
		{ID: "svc_plumber", NameEn: "Plumber", NameBn: "প্লাম্বার"},
	}
	DefaultSylhetAreas = []CatalogItem{
		{ID: "area_kotwali", NameEn: "Kotwali (Sylhet Sadar)", NameBn: "কোতোয়ালি (সিলেট সদর)"},
		{ID: "area_jalalabad", NameEn: "Jalalabad", NameBn: "জালালাবাদ"},
		{ID: "area_shahporan", NameEn: "Shahporan", NameBn: "শাহপরান"},
		{ID: "area_moglabazar", NameEn: "Moglabazar", NameBn: "মোগলাবাজার"},
		{ID: "area_south_surma", NameEn: "South Surma", NameBn: "দক্ষিণ সুরমা"},
		{ID: "area_airport", NameEn: "Airport (Bimanbandar)", NameBn: "এয়ারপোর্ট (বিমানবন্দর)"},
		{ID: "area_beanibazar", NameEn: "Beanibazar", NameBn: "বিয়ানীবাজার"},
		{ID: "area_golapganj", NameEn: "Golapganj", NameBn: "গোলাপগঞ্জ"},
		{ID: "area_bishwanath", NameEn: "Bishwanath", NameBn: "বিশ্বনাথ"},
		{ID: "area_jaintiapur", NameEn: "Jaintiapur", NameBn: "জৈন্তাপুর"},
	}
)

func copyCatalog(items []CatalogItem) []CatalogItem { return append([]CatalogItem{}, items...) }

// ---------------- crypto helpers ----------------

func randomHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

func generateID(prefix string) string { return prefix + "_" + randomHex(5) }
func generateToken() string           { return randomHex(32) }

// scrypt parameters match Node's crypto.scryptSync defaults, so hashes
// written by the TypeScript server keep verifying.
func scryptKey(password, salt string) []byte {
	k, err := scrypt.Key([]byte(password), []byte(salt), 16384, 8, 1, 64)
	if err != nil {
		panic(err)
	}
	return k
}

func hashPassword(password string) string {
	salt := randomHex(16)
	return salt + ":" + hex.EncodeToString(scryptKey(password, salt))
}

func verifyPassword(password, stored string) bool {
	parts := strings.Split(stored, ":")
	if len(parts) != 2 {
		return false
	}
	key, err := hex.DecodeString(parts[1])
	if err != nil {
		return false
	}
	derived := scryptKey(password, parts[0])
	if len(key) != len(derived) {
		return false
	}
	return subtle.ConstantTimeCompare(key, derived) == 1
}

func safeSecretEqual(a, b string) bool {
	ha := sha256.Sum256([]byte(a))
	hb := sha256.Sum256([]byte(b))
	return subtle.ConstantTimeCompare(ha[:], hb[:]) == 1
}

// ---------------- store ----------------

type UploadPaths struct {
	Root, Profiles, Nid, Issues string
}

type Store struct {
	mu       sync.RWMutex
	data     *DB
	dataFile string
	Uploads  UploadPaths
}

// codeErr is a sentinel error used inside Write closures, like the
// `throw new Error('CODE')` pattern of the TypeScript handlers.
type codeErr string

func (e codeErr) Error() string { return string(e) }

func NewStore(root, adminPassword string, adminPasswordFromEnv bool) (*Store, error) {
	uploadsRoot := filepath.Join(root, "uploads")
	s := &Store{
		dataFile: filepath.Join(root, "data.json"),
		Uploads: UploadPaths{
			Root:     uploadsRoot,
			Profiles: filepath.Join(uploadsRoot, "profiles"),
			Nid:      filepath.Join(uploadsRoot, "nid"),
			Issues:   filepath.Join(uploadsRoot, "issues"),
		},
	}
	s.ensureSampleUploads(root)
	db, err := s.loadFromDisk(adminPassword)
	if err != nil {
		return nil, err
	}
	s.data = db
	s.ensureAdminAccount(adminPassword, adminPasswordFromEnv)
	if err := s.saveLocked(); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *Store) loadFromDisk(adminPassword string) (*DB, error) {
	raw, err := os.ReadFile(s.dataFile)
	if errors.Is(err, os.ErrNotExist) {
		return buildSeedData(adminPassword), nil
	}
	if err != nil {
		return nil, err
	}
	var db DB
	if err := json.Unmarshal(raw, &db); err != nil {
		var syntaxErr *json.SyntaxError
		if !errors.As(err, &syntaxErr) {
			return nil, fmt.Errorf("data.json has a value of an unexpected type (%v); fix or remove it", err)
		}
		// Same recovery as the TypeScript store (recreate the seed), but keep
		// the unreadable file instead of silently overwriting it.
		backup := fmt.Sprintf("%s.broken-%d", s.dataFile, time.Now().Unix())
		_ = os.Rename(s.dataFile, backup)
		log.Printf("[Store] Failed to parse data.json (%v); moved it to %s and recreated seed data", err, backup)
		return buildSeedData(adminPassword), nil
	}
	if db.Users == nil {
		db.Users = []UserRecord{}
	}
	if db.Sessions == nil {
		db.Sessions = []SessionRecord{}
	}
	if len(db.Services) == 0 {
		db.Services = copyCatalog(DefaultServices)
	}
	if len(db.Areas) == 0 {
		db.Areas = copyCatalog(DefaultSylhetAreas)
	}
	if db.Requests == nil {
		db.Requests = []RequestRecord{}
	}
	if db.Payments == nil {
		db.Payments = []PaymentRecord{}
	}
	if db.Reviews == nil {
		db.Reviews = []ReviewRecord{}
	}
	if db.SmsLogs == nil {
		db.SmsLogs = []SmsLogRecord{}
	}
	if db.AdminLogs == nil {
		db.AdminLogs = []AdminActionLog{}
	}
	return &db, nil
}

func (s *Store) ensureAdminAccount(adminPassword string, fromEnv bool) {
	for i := range s.data.Users {
		u := &s.data.Users[i]
		if u.Role == "admin" && u.Phone == "admin" {
			// Sync admin password when ADMIN_PASSWORD is explicitly set and not overridden in-app
			if fromEnv && !s.data.AdminPinClaimed && !verifyPassword(adminPassword, u.PasswordHash) {
				u.PasswordHash = hashPassword(adminPassword)
			}
			return
		}
	}
	admin := UserRecord{
		ID:           "usr_admin",
		Role:         "admin",
		Name:         "ServiceHub Admin",
		Phone:        "admin",
		Address:      "Zindabazar Head Office, Kotwali, Sylhet",
		PasswordHash: hashPassword(adminPassword),
		CreatedAt:    isoNow(),
	}
	s.data.Users = append([]UserRecord{admin}, s.data.Users...)
}

func (s *Store) saveLocked() error {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(s.data); err != nil {
		return err
	}
	out := bytes.TrimRight(buf.Bytes(), "\n")
	tmp := s.dataFile + ".tmp"
	if err := os.WriteFile(tmp, out, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, s.dataFile)
}

// Read runs fn with shared (read-only) access to the data.
func (s *Store) Read(fn func(db *DB)) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fn(s.data)
}

// Write runs fn with exclusive access and saves data.json afterwards, like
// store.withLock in the TypeScript version. If fn returns an error nothing
// is saved.
func (s *Store) Write(fn func(db *DB) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := fn(s.data); err != nil {
		return err
	}
	if err := s.saveLocked(); err != nil {
		log.Printf("[Store] Failed to save data.json: %v", err)
		return err
	}
	return nil
}

// ---------------- lookups (call with the lock held) ----------------

func (db *DB) findUser(id string) *UserRecord {
	for i := range db.Users {
		if db.Users[i].ID == id {
			return &db.Users[i]
		}
	}
	return nil
}

func (db *DB) findService(id string) *CatalogItem {
	for i := range db.Services {
		if db.Services[i].ID == id {
			return &db.Services[i]
		}
	}
	return nil
}

func (db *DB) findArea(id string) *CatalogItem {
	for i := range db.Areas {
		if db.Areas[i].ID == id {
			return &db.Areas[i]
		}
	}
	return nil
}

func (db *DB) findRequest(match func(r *RequestRecord) bool) *RequestRecord {
	for i := range db.Requests {
		if match(&db.Requests[i]) {
			return &db.Requests[i]
		}
	}
	return nil
}

func (db *DB) paymentForRequest(requestID string) *PaymentRecord {
	for i := range db.Payments {
		if db.Payments[i].RequestID == requestID {
			return &db.Payments[i]
		}
	}
	return nil
}

func (db *DB) reviewForRequest(requestID string) *ReviewRecord {
	for i := range db.Reviews {
		if db.Reviews[i].RequestID == requestID {
			return &db.Reviews[i]
		}
	}
	return nil
}

func (db *DB) phoneTaken(phone string) bool {
	lp := strings.ToLower(phone)
	for _, u := range db.Users {
		if strings.ToLower(u.Phone) == lp {
			return true
		}
	}
	return false
}

func (db *DB) removeSessions(keep func(s SessionRecord) bool) {
	out := db.Sessions[:0]
	for _, s := range db.Sessions {
		if keep(s) {
			out = append(out, s)
		}
	}
	db.Sessions = out
}

func (db *DB) addSession(token string, u *UserRecord, maxAge time.Duration) {
	db.Sessions = append(db.Sessions, SessionRecord{
		Token:     token,
		UserID:    u.ID,
		Role:      u.Role,
		ExpiresAt: isoTime(time.Now().Add(maxAge)),
	})
}

func (db *DB) toPublicUser(u *UserRecord) PublicUser {
	p := PublicUser{UserRecord: u.clone()}
	if u.AreaID != "" {
		if a := db.findArea(u.AreaID); a != nil {
			p.AreaNameEn, p.AreaNameBn = a.NameEn, a.NameBn
		}
	}
	if u.ProfilePhoto != "" {
		p.ProfilePhotoURL = "/api/uploads/profile/" + encodeURIComponent(u.ProfilePhoto)
	}
	if u.NidPhoto != "" {
		p.NidPhotoURL = "/api/uploads/nid/" + encodeURIComponent(u.NidPhoto)
	}
	return p
}

func (db *DB) enrichRequest(r *RequestRecord, includeWorkerContact bool) EnrichedRequest {
	e := EnrichedRequest{
		RequestRecord: r.clone(),
		ServiceNameEn: "Removed Service",
		ServiceNameBn: "অপসারিত সেবা",
		AreaNameEn:    "Sylhet",
		AreaNameBn:    "সিলেট",
	}
	if svc := db.findService(r.ServiceID); svc != nil {
		e.ServiceNameEn, e.ServiceNameBn = svc.NameEn, svc.NameBn
	}
	if area := db.findArea(r.AreaID); area != nil {
		e.AreaNameEn, e.AreaNameBn = area.NameEn, area.NameBn
	}
	if cust := db.findUser(r.CustomerID); cust != nil {
		e.CustomerName, e.CustomerPhone = cust.Name, cust.Phone
	}
	var worker *UserRecord
	if r.WorkerID != "" {
		worker = db.findUser(r.WorkerID)
	}
	switch r.Status {
	case "Assigned", "In Progress", "Completed", "Paid":
		if includeWorkerContact && worker != nil {
			e.WorkerName, e.WorkerPhone = worker.Name, worker.Phone
			if worker.AreaID != "" {
				if wa := db.findArea(worker.AreaID); wa != nil {
					e.WorkerAreaEn, e.WorkerAreaBn = wa.NameEn, wa.NameBn
				}
			}
		}
	}
	if r.IssuePhoto != "" {
		e.IssuePhotoURL = "/api/uploads/issue/" + encodeURIComponent(r.IssuePhoto)
	}
	if p := db.paymentForRequest(r.ID); p != nil {
		cp := *p
		e.Payment = &cp
	}
	if rv := db.reviewForRequest(r.ID); rv != nil {
		cr := *rv
		e.Review = &cr
	}
	return e
}

// enrichReview builds the review card data; the fallback names differ between
// the admin view and the public/cloud views, so they are passed in.
func (db *DB) enrichReview(rv ReviewRecord, custFallback, workerFallback, svcEn, svcBn string) EnrichedReview {
	e := EnrichedReview{
		ReviewRecord:  rv,
		CustomerName:  custFallback,
		WorkerName:    workerFallback,
		ServiceNameEn: svcEn,
		ServiceNameBn: svcBn,
		AreaNameEn:    "Sylhet",
		AreaNameBn:    "সিলেট",
	}
	if c := db.findUser(rv.CustomerID); c != nil {
		e.CustomerName = c.Name
	}
	if w := db.findUser(rv.WorkerID); w != nil {
		e.WorkerName = w.Name
	}
	if req := db.findRequest(func(r *RequestRecord) bool { return r.ID == rv.RequestID }); req != nil {
		if svc := db.findService(req.ServiceID); svc != nil {
			e.ServiceNameEn, e.ServiceNameBn = svc.NameEn, svc.NameBn
		}
		if area := db.findArea(req.AreaID); area != nil {
			e.AreaNameEn, e.AreaNameBn = area.NameEn, area.NameBn
		}
	}
	return e
}

func appendAdminLog(db *DB, category, action, detail string) {
	entry := AdminActionLog{
		ID:        generateID("act"),
		Category:  category,
		Action:    action,
		Detail:    detail,
		CreatedAt: isoNow(),
	}
	db.AdminLogs = append([]AdminActionLog{entry}, db.AdminLogs...)
	if len(db.AdminLogs) > 200 {
		db.AdminLogs = db.AdminLogs[:200]
	}
}

// SendSMS is the replaceable SMS gateway placeholder (swap with BulkSMSBD or
// SSL Wireless later). It only logs the message.
func (s *Store) SendSMS(phone, message string) (SmsLogRecord, error) {
	entry := SmsLogRecord{ID: generateID("sms"), Phone: phone, Message: message, SentAt: isoNow()}
	log.Printf("[ServiceHub SMS PLACEHOLDER] To: %s | Message: %s", phone, message)
	err := s.Write(func(db *DB) error {
		db.SmsLogs = append([]SmsLogRecord{entry}, db.SmsLogs...)
		if len(db.SmsLogs) > 100 {
			db.SmsLogs = db.SmsLogs[:100]
		}
		return nil
	})
	return entry, err
}

// ---------------- seed data ----------------

func (s *Store) ensureSampleUploads(root string) {
	for _, d := range []string{s.Uploads.Profiles, s.Uploads.Nid, s.Uploads.Issues} {
		_ = os.MkdirAll(d, 0o755)
	}

	// Copy generated avatar into uploads/profiles for seeded workers if present
	sampleProfile := filepath.Join(s.Uploads.Profiles, "sample-worker-profile.jpg")
	avatar := filepath.Join(root, "src", "assets", "images", "sample_worker_avatar_1796363988540.jpg")
	if !fileExists(sampleProfile) && fileExists(avatar) {
		if b, err := os.ReadFile(avatar); err == nil {
			_ = os.WriteFile(sampleProfile, b, 0o644)
		}
	}

	// Sample NID verification specimen SVGs inside private uploads/nid/
	samples := []struct{ file, name, nid, area string }{
		{"sample-nid-kamrul.svg", "Kamrul Hasan", "1991911023481", "Kotwali, Sylhet"},
		{"sample-nid-rafiqul.svg", "Rafiqul Islam", "1988912045892", "Jalalabad, Sylhet"},
		{"sample-nid-sohel.svg", "Sohel Ahmed (Pending Verification)", "1995913088124", "Shahporan, Sylhet"},
	}
	for _, it := range samples {
		dest := filepath.Join(s.Uploads.Nid, it.file)
		if fileExists(dest) {
			continue
		}
		svg := fmt.Sprintf(`<svg xmlns="http://www.w3.org/2000/svg" width="560" height="340" viewBox="0 0 560 340">
  <rect width="560" height="340" rx="14" fill="#F8FAFC" stroke="#0F2544" stroke-width="2"/>
  <rect width="560" height="68" rx="12" fill="#0F2544"/>
  <rect y="54" width="560" height="14" fill="#0D9488"/>
  <text x="28" y="34" fill="#FFFFFF" font-family="sans-serif" font-size="16" font-weight="700">NATIONAL ID CARD (SAMPLE SPECIMEN)</text>
  <text x="28" y="50" fill="#CBD5E1" font-family="sans-serif" font-size="11">ServiceHub Admin Verification Preview — Sylhet Division</text>
  <rect x="28" y="92" width="110" height="132" rx="6" fill="#E2E8F0" stroke="#94A3B8"/>
  <circle cx="83" cy="136" r="24" fill="#64748B"/>
  <path d="M46 212 C46 180 120 180 120 212" fill="#64748B"/>
  <text x="160" y="114" fill="#64748B" font-family="sans-serif" font-size="11" font-weight="600">NAME</text>
  <text x="160" y="136" fill="#0F172A" font-family="sans-serif" font-size="18" font-weight="700">%s</text>
  <text x="160" y="168" fill="#64748B" font-family="sans-serif" font-size="11" font-weight="600">NID NUMBER</text>
  <text x="160" y="192" fill="#0F2544" font-family="monospace" font-size="18" font-weight="700">%s</text>
  <text x="160" y="224" fill="#64748B" font-family="sans-serif" font-size="11" font-weight="600">ADDRESS</text>
  <text x="160" y="246" fill="#334155" font-family="sans-serif" font-size="14">%s</text>
  <rect x="28" y="274" width="504" height="40" rx="6" fill="#FEF9C3" stroke="#EAB308"/>
  <text x="44" y="299" fill="#0F2544" font-family="sans-serif" font-size="12" font-weight="600">Admin-only confidential document — blocked from customers and workers</text>
</svg>`, it.name, it.nid, it.area)
		_ = os.WriteFile(dest, []byte(svg), 0o644)
	}
}

func fileExists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

func buildSeedData(adminPassword string) *DB {
	now := time.Now()
	iso := func(daysAgo float64) string {
		return isoTime(now.Add(-time.Duration(daysAgo * 86400000 * float64(time.Millisecond))))
	}
	worker := func(id, name, phone, address, area, nid, nidPhoto, history, status string, skills []string, exp float64, daysAgo float64) UserRecord {
		return UserRecord{
			ID: id, Role: "worker", Name: name, Phone: phone, Address: address, AreaID: area,
			PasswordHash: hashPassword("worker123"), CreatedAt: iso(daysAgo),
			NidNumber: nid, NidPhoto: nidPhoto, ProfilePhoto: "sample-worker-profile.jpg",
			Skills: skills, ExperienceYears: floatPtr(exp), WorkHistory: history,
			ApprovalStatus: status, Available: boolPtr(true),
		}
	}
	users := []UserRecord{
		{ID: "usr_admin", Role: "admin", Name: "ServiceHub Admin", Phone: "admin",
			Address: "Zindabazar Head Office, Kotwali, Sylhet", PasswordHash: hashPassword(adminPassword), CreatedAt: iso(30)},
		{ID: "usr_cust_1", Role: "customer", Name: "Tariqul Chowdhury", Phone: "01711000001",
			Address: "House 14, Road 3, Amberkhana, Kotwali, Sylhet", PasswordHash: hashPassword("customer123"), CreatedAt: iso(14)},
		{ID: "usr_cust_2", Role: "customer", Name: "Nusrat Jahan", Phone: "01711000002",
			Address: "Flat 4B, Surma View, Subidbazar, Jalalabad, Sylhet", PasswordHash: hashPassword("customer123"), CreatedAt: iso(10)},
		worker("usr_work_1", "Kamrul Hasan", "01811000001", "Noyasarak Lane, Kotwali, Sylhet", "area_kotwali",
			"1991911023481", "sample-nid-kamrul.svg",
			"7 years servicing inverter split ACs, residential circuit breakers, IPS lines, and double-door refrigerators across Kotwali and Amberkhana.",
			"approved", []string{"svc_electrician", "svc_ac_tech", "svc_fridge_tech"}, 7, 20),
		worker("usr_work_2", "Rafiqul Islam", "01811000002", "Modina Market Road, Jalalabad, Sylhet", "area_jalalabad",
			"1988912045892", "sample-nid-rafiqul.svg",
			"9 years in concealed bathroom plumbing, ceramic floor tiling, wall plastering, and front-load washing machine drain repairs.",
			"approved", []string{"svc_plumber", "svc_tile_fitter", "svc_mason", "svc_washer_tech"}, 9, 18),
		worker("usr_work_3", "Sohel Ahmed", "01811000003", "Tilagarh Point, Shahporan, Sylhet", "area_shahporan",
			"1995913088124", "sample-nid-sohel.svg",
			"4 years with a local Sylhet HVAC workshop installing 1.5-ton split units, gas refilling, and house wiring.",
			"pending", []string{"svc_ac_tech", "svc_electrician"}, 4, 1),
	}

	req := func(id, cust, svc, area, addr, problem, pref, status string, price float64, workerID string, created, updated float64) RequestRecord {
		return RequestRecord{ID: id, CustomerID: cust, ServiceID: svc, AreaID: area, Address: addr, Problem: problem,
			PreferredDateTime: pref, Status: status, Price: price, WorkerID: workerID, CreatedAt: iso(created), UpdatedAt: iso(updated)}
	}
	amberkhana := "House 14, Road 3, Amberkhana, Sylhet"
	subidbazar := "Flat 4B, Surma View, Subidbazar, Sylhet"
	requests := []RequestRecord{
		req("req_1001", "usr_cust_1", "svc_ac_tech", "area_kotwali", amberkhana,
			"1.5-ton bedroom split AC is running but not cooling; water dripping from indoor unit.", "2026-12-05 11:00", "Pending", 0, "", 0.4, 0.4),
		req("req_1002", "usr_cust_1", "svc_electrician", "area_kotwali", amberkhana,
			"Main distribution board breaker trips whenever kitchen geyser and oven run together.", "2026-12-05 15:30", "Priced", 1200, "", 1, 0.6),
		req("req_1003", "usr_cust_2", "svc_plumber", "area_jalalabad", subidbazar,
			"Kitchen sink trap is leaking heavily and bathroom mixer tap pressure is very low.", "2026-12-04 10:00", "Confirmed", 950, "", 2, 1.5),
		req("req_1004", "usr_cust_1", "svc_fridge_tech", "area_kotwali", amberkhana,
			"Bottom refrigerator chamber is warm while freezer is frosty; compressor clicks every 5 minutes.", "2026-12-04 14:00", "Assigned", 1850, "usr_work_1", 3, 2),
		req("req_1005", "usr_cust_2", "svc_washer_tech", "area_jalalabad", subidbazar,
			"Front-load washing machine stops before spin cycle with drain error code.", "2026-12-02 16:00", "Completed", 1400, "usr_work_2", 5, 2.5),
		req("req_1006", "usr_cust_1", "svc_electrician", "area_kotwali", amberkhana,
			"Replace 4 ceiling fan capacitors and install 2 new wall sockets in study room.", "2026-11-28 11:00", "Paid", 1100, "usr_work_1", 7, 6),
		req("req_1007", "usr_cust_2", "svc_tile_fitter", "area_jalalabad", subidbazar,
			"Six cracked bathroom floor tiles need replacing and the grout around the shower area is coming loose.", "2026-11-26 10:00", "Paid", 1600, "usr_work_2", 9, 8),
	}

	return &DB{
		Users:    users,
		Sessions: []SessionRecord{},
		Services: copyCatalog(DefaultServices),
		Areas:    copyCatalog(DefaultSylhetAreas),
		Requests: requests,
		Payments: []PaymentRecord{
			{ID: "pay_1005", RequestID: "req_1005", CustomerID: "usr_cust_2", Amount: 1400, Method: "bKash",
				TrxID: "BKH948271XZ", SenderNumber: "01711000002", Status: "Awaiting confirmation", CreatedAt: iso(1.2)},
			{ID: "pay_1006", RequestID: "req_1006", CustomerID: "usr_cust_1", Amount: 1100, Method: "Nagad",
				TrxID: "NGD773120QA", SenderNumber: "01711000001", Status: "Paid", CreatedAt: iso(6.2), ConfirmedAt: iso(6)},
			{ID: "pay_1007", RequestID: "req_1007", CustomerID: "usr_cust_2", Amount: 1600, Method: "bKash",
				TrxID: "BKH615204QM", SenderNumber: "01711000002", Status: "Paid", CreatedAt: iso(8.2), ConfirmedAt: iso(8)},
		},
		Reviews: []ReviewRecord{
			{ID: "rev_1006", RequestID: "req_1006", CustomerID: "usr_cust_1", WorkerID: "usr_work_1", Rating: 5,
				Comment: "Arrived right on schedule in Amberkhana, neat wiring work, and exact fixed price with no surprises.", CreatedAt: iso(5.8)},
			{ID: "rev_1007", RequestID: "req_1007", CustomerID: "usr_cust_2", WorkerID: "usr_work_2", Rating: 5,
				Comment: "Rafiqul replaced the cracked bathroom tiles in one visit, matched the colour well and left the place clean.", CreatedAt: iso(7.8)},
		},
		SmsLogs: []SmsLogRecord{
			{ID: "sms_1001", Phone: "01811000001",
				Message: "ServiceHub Dispatch: New Refrigerator Technician job (#req_1004) in Kotwali (Sylhet Sadar). Price: BDT 1850. Preferred: 2026-12-04 14:00. Open ServiceHub to start.",
				SentAt:  iso(2)},
		},
		AdminLogs: []AdminActionLog{},
	}
}
