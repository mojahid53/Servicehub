package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type ServiceItem struct {
	ID     string `json:"id"`
	NameEN string `json:"nameEn"`
	NameBN string `json:"nameBn"`
}

type AreaItem struct {
	ID     string `json:"id"`
	NameEN string `json:"nameEn"`
	NameBN string `json:"nameBn"`
}

type User struct {
	ID              string   `json:"id"`
	Role            string   `json:"role"` // customer, worker, admin
	Name            string   `json:"name"`
	Phone           string   `json:"phone"`
	Address         string   `json:"address"`
	PasswordHash    string   `json:"passwordHash"`
	Blocked         bool     `json:"blocked"`
	CreatedAt       string   `json:"createdAt"`
	AreaID          string   `json:"areaId,omitempty"`
	NIDNumber       string   `json:"nidNumber,omitempty"`
	NIDPhoto        string   `json:"nidPhoto,omitempty"`
	ProfilePhoto    string   `json:"profilePhoto,omitempty"`
	Skills          []string `json:"skills,omitempty"`
	ExperienceYears int      `json:"experienceYears,omitempty"`
	WorkHistory     string   `json:"workHistory,omitempty"`
	ApprovalStatus  string   `json:"approvalStatus,omitempty"` // pending, approved, rejected
	Available       bool     `json:"available,omitempty"`
}

type Session struct {
	Token     string `json:"token"`
	UserID    string `json:"userId"`
	Role      string `json:"role"`
	ExpiresAt string `json:"expiresAt"`
}

type ServiceRequest struct {
	ID                string `json:"id"`
	CustomerID        string `json:"customerId"`
	ServiceID         string `json:"serviceId"`
	AreaID            string `json:"areaId"`
	Address           string `json:"address"`
	Problem           string `json:"problem"`
	PreferredDateTime string `json:"preferredDateTime"`
	Status            string `json:"status"`
	Price             int    `json:"price"`
	RejectReason      string `json:"rejectReason,omitempty"`
	WorkerID          string `json:"workerId,omitempty"`
	WorkerCompleted   bool   `json:"workerCompleted,omitempty"`
	CustomerCompleted bool   `json:"customerCompleted,omitempty"`
	CreatedAt         string `json:"createdAt"`
	UpdatedAt         string `json:"updatedAt"`
}

type Payment struct {
	ID           string `json:"id"`
	RequestID    string `json:"requestId"`
	CustomerID   string `json:"customerId"`
	Amount       int    `json:"amount"`
	Method       string `json:"method"` // Cash, bKash, Nagad
	TrxID        string `json:"trxId"`
	SenderNumber string `json:"senderNumber"`
	Status       string `json:"status"` // Awaiting confirmation, Paid
	CreatedAt    string `json:"createdAt"`
	ConfirmedAt  string `json:"confirmedAt,omitempty"`
}

type Review struct {
	ID         string `json:"id"`
	RequestID  string `json:"requestId"`
	CustomerID string `json:"customerId"`
	WorkerID   string `json:"workerId"`
	Rating     int    `json:"rating"`
	Comment    string `json:"comment"`
	CreatedAt  string `json:"createdAt"`
}

type SMSLog struct {
	ID      string `json:"id"`
	Phone   string `json:"phone"`
	Message string `json:"message"`
	SentAt  string `json:"sentAt"`
}

type Data struct {
	Users    []User           `json:"users"`
	Sessions []Session        `json:"sessions"`
	Services []ServiceItem    `json:"services"`
	Areas    []AreaItem       `json:"areas"`
	Requests []ServiceRequest `json:"requests"`
	Payments []Payment        `json:"payments"`
	Reviews  []Review         `json:"reviews"`
	SMSLogs  []SMSLog         `json:"smsLogs"`
}

type Store struct {
	mu       sync.Mutex
	filePath string
	data     Data
}

func NewStore(filePath, adminPassword string) (*Store, error) {
	s := &Store{filePath: filePath}
	if err := s.load(adminPassword); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *Store) load(adminPassword string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	raw, err := os.ReadFile(s.filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			s.data = seedData(adminPassword)
			return s.saveLocked()
		}
		return err
	}
	if err := json.Unmarshal(raw, &s.data); err != nil {
		return err
	}
	if len(s.data.Services) == 0 {
		s.data.Services = defaultServices()
	}
	if len(s.data.Areas) == 0 {
		s.data.Areas = defaultSylhetAreas()
	}
	s.ensureAdminLocked(adminPassword)
	return s.saveLocked()
}

func (s *Store) ensureAdminLocked(adminPassword string) {
	for i := range s.data.Users {
		if s.data.Users[i].Role == "admin" && s.data.Users[i].Phone == "admin" {
			if os.Getenv("ADMIN_PASSWORD") != "" && !VerifyPassword(adminPassword, s.data.Users[i].PasswordHash) {
				s.data.Users[i].PasswordHash = HashPassword(adminPassword)
			}
			return
		}
	}
	s.data.Users = append([]User{{
		ID:           "usr_admin",
		Role:         "admin",
		Name:         "ServiceHub Admin",
		Phone:        "admin",
		Address:      "Zindabazar Head Office, Kotwali, Sylhet",
		PasswordHash: HashPassword(adminPassword),
		CreatedAt:    time.Now().Format(time.RFC3339),
	}}, s.data.Users...)
}

func (s *Store) saveLocked() error {
	bytes, err := json.MarshalIndent(s.data, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.filePath + ".tmp"
	if err := os.WriteFile(tmp, bytes, 0600); err != nil {
		return err
	}
	return os.Rename(tmp, s.filePath)
}

func (s *Store) Read(fn func(d *Data)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	fn(&s.data)
}

func (s *Store) Update(fn func(d *Data) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := fn(&s.data); err != nil {
		return err
	}
	return s.saveLocked()
}

// Pure Go standard-library PBKDF2-HMAC-SHA256 password hashing (no external packages).
func pbkdf2SHA256(password, salt []byte, iter, keyLen int) []byte {
	hashLen := 32
	numBlocks := (keyLen + hashLen - 1) / hashLen
	out := make([]byte, 0, numBlocks*hashLen)
	var blockBuf [4]byte

	for block := 1; block <= numBlocks; block++ {
		mac := hmac.New(sha256.New, password)
		mac.Write(salt)
		binary.BigEndian.PutUint32(blockBuf[:], uint32(block))
		mac.Write(blockBuf[:])
		u := mac.Sum(nil)
		t := make([]byte, len(u))
		copy(t, u)

		for i := 1; i < iter; i++ {
			mac.Reset()
			mac.Write(u)
			u = mac.Sum(nil)
			for j := range t {
				t[j] ^= u[j]
			}
		}
		out = append(out, t...)
	}
	return out[:keyLen]
}

func HashPassword(password string) string {
	salt := make([]byte, 16)
	_, _ = rand.Read(salt)
	dk := pbkdf2SHA256([]byte(password), salt, 60000, 32)
	return hex.EncodeToString(salt) + ":" + hex.EncodeToString(dk)
}

func VerifyPassword(password, stored string) bool {
	parts := strings.Split(stored, ":")
	if len(parts) != 2 {
		return false
	}
	salt, err1 := hex.DecodeString(parts[0])
	want, err2 := hex.DecodeString(parts[1])
	if err1 != nil || err2 != nil {
		return false
	}
	got := pbkdf2SHA256([]byte(password), salt, 60000, len(want))
	return subtle.ConstantTimeCompare(got, want) == 1
}

func RandomHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func defaultServices() []ServiceItem {
	return []ServiceItem{
		{ID: "svc_electrician", NameEN: "Electrician", NameBN: "ইলেকট্রিশিয়ান"},
		{ID: "svc_ac_tech", NameEN: "AC Technician", NameBN: "এসি টেকনিশিয়ান"},
		{ID: "svc_mason", NameEN: "Mason", NameBN: "রাজমিস্ত্রি"},
		{ID: "svc_fridge_tech", NameEN: "Refrigerator Technician", NameBN: "ফ্রিজ টেকনিশিয়ান"},
		{ID: "svc_washer_tech", NameEN: "Washing Machine Technician", NameBN: "ওয়াশিং মেশিন টেকনিশিয়ান"},
		{ID: "svc_tile_fitter", NameEN: "Tile Fitter", NameBN: "টাইলস মিস্ত্রি"},
		{ID: "svc_plumber", NameEN: "Plumber", NameBN: "প্লাম্বার"},
	}
}

func defaultSylhetAreas() []AreaItem {
	return []AreaItem{
		{ID: "area_kotwali", NameEN: "Kotwali (Sylhet Sadar)", NameBN: "কোতোয়ালি (সিলেট সদর)"},
		{ID: "area_jalalabad", NameEN: "Jalalabad", NameBN: "জালালাবাদ"},
		{ID: "area_shahporan", NameEN: "Shahporan", NameBN: "শাহপরান"},
		{ID: "area_moglabazar", NameEN: "Moglabazar", NameBN: "মোগলাবাজার"},
		{ID: "area_south_surma", NameEN: "South Surma", NameBN: "দক্ষিণ সুরমা"},
		{ID: "area_airport", NameEN: "Airport (Bimanbandar)", NameBN: "এয়ারপোর্ট (বিমানবন্দর)"},
		{ID: "area_beanibazar", NameEN: "Beanibazar", NameBN: "বিয়ানীবাজার"},
		{ID: "area_golapganj", NameEN: "Golapganj", NameBN: "গোলাপগঞ্জ"},
		{ID: "area_bishwanath", NameEN: "Bishwanath", NameBN: "বিশ্বনাথ"},
		{ID: "area_jaintiapur", NameEN: "Jaintiapur", NameBN: "জৈন্তাপুর"},
	}
}

func seedData(adminPassword string) Data {
	now := time.Now().Format(time.RFC3339)
	_ = os.MkdirAll(filepath.Join("uploads", "profiles"), 0755)
	_ = os.MkdirAll(filepath.Join("uploads", "nid"), 0755)

	return Data{
		Services: defaultServices(),
		Areas:    defaultSylhetAreas(),
		Users: []User{
			{
				ID:           "usr_admin",
				Role:         "admin",
				Name:         "ServiceHub Admin",
				Phone:        "admin",
				Address:      "Zindabazar Head Office, Kotwali, Sylhet",
				PasswordHash: HashPassword(adminPassword),
				CreatedAt:    now,
			},
			{
				ID:           "usr_cust_1",
				Role:         "customer",
				Name:         "Tariqul Chowdhury",
				Phone:        "01711000001",
				Address:      "House 14, Road 3, Amberkhana, Kotwali, Sylhet",
				PasswordHash: HashPassword("customer123"),
				CreatedAt:    now,
			},
			{
				ID:              "usr_work_1",
				Role:            "worker",
				Name:            "Kamrul Hasan",
				Phone:           "01811000001",
				Address:         "Noyasarak Lane, Kotwali, Sylhet",
				AreaID:          "area_kotwali",
				PasswordHash:    HashPassword("worker123"),
				NIDNumber:       "1991911023481",
				Skills:          []string{"svc_electrician", "svc_ac_tech", "svc_fridge_tech"},
				ExperienceYears: 7,
				WorkHistory:     "7 years servicing split ACs, circuit breakers, and refrigerators in Kotwali and Amberkhana.",
				ApprovalStatus:  "approved",
				Available:       true,
				CreatedAt:       now,
			},
			{
				ID:              "usr_work_3",
				Role:            "worker",
				Name:            "Sohel Ahmed",
				Phone:           "01811000003",
				Address:         "Tilagarh Point, Shahporan, Sylhet",
				AreaID:          "area_shahporan",
				PasswordHash:    HashPassword("worker123"),
				NIDNumber:       "1995913088124",
				Skills:          []string{"svc_ac_tech", "svc_electrician"},
				ExperienceYears: 4,
				WorkHistory:     "4 years installing split ACs and domestic wiring in Shahporan.",
				ApprovalStatus:  "pending",
				Available:       true,
				CreatedAt:       now,
			},
		},
		Requests: []ServiceRequest{
			{
				ID:                "req_1001",
				CustomerID:        "usr_cust_1",
				ServiceID:         "svc_ac_tech",
				AreaID:            "area_kotwali",
				Address:           "House 14, Road 3, Amberkhana, Sylhet",
				Problem:           "1.5-ton split AC running without cooling; water dripping inside.",
				PreferredDateTime: "2026-12-05 11:00",
				Status:            "Pending",
				CreatedAt:         now,
				UpdatedAt:         now,
			},
			{
				ID:                "req_1002",
				CustomerID:        "usr_cust_1",
				ServiceID:         "svc_electrician",
				AreaID:            "area_kotwali",
				Address:           "House 14, Road 3, Amberkhana, Sylhet",
				Problem:           "Main breaker trips whenever geyser and kitchen oven run together.",
				PreferredDateTime: "2026-12-05 15:30",
				Status:            "Priced",
				Price:             1200,
				CreatedAt:         now,
				UpdatedAt:         now,
			},
		},
	}
}
