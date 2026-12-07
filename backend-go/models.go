package main

// Data shapes mirror src/types.ts and the layout of data.json. Optional
// TypeScript fields ("field?: T") use omitempty/omitzero so they are left out
// of the JSON exactly when the TypeScript server left them undefined.

type CatalogItem struct {
	ID     string `json:"id"`
	NameEn string `json:"nameEn"`
	NameBn string `json:"nameBn"`
}

type UserRecord struct {
	ID           string `json:"id"`
	Role         string `json:"role"`
	Name         string `json:"name"`
	Phone        string `json:"phone"`
	Address      string `json:"address"`
	PasswordHash string `json:"passwordHash"`
	Blocked      bool   `json:"blocked"`
	CreatedAt    string `json:"createdAt"`
	// Worker-specific fields
	AreaID          string   `json:"areaId,omitempty"`
	NidNumber       string   `json:"nidNumber,omitempty"`
	NidPhoto        string   `json:"nidPhoto,omitempty"`
	ProfilePhoto    string   `json:"profilePhoto,omitempty"`
	Skills          []string `json:"skills,omitzero"`
	ExperienceYears *float64 `json:"experienceYears,omitempty"`
	WorkHistory     string   `json:"workHistory,omitempty"`
	ApprovalStatus  string   `json:"approvalStatus,omitempty"`
	Available       *bool    `json:"available,omitempty"`
}

func (u UserRecord) clone() UserRecord {
	c := u
	if u.Skills != nil {
		c.Skills = append([]string{}, u.Skills...)
	}
	if u.ExperienceYears != nil {
		v := *u.ExperienceYears
		c.ExperienceYears = &v
	}
	if u.Available != nil {
		v := *u.Available
		c.Available = &v
	}
	return c
}

func (u UserRecord) isAvailable() bool { return u.Available != nil && *u.Available }

func (u UserRecord) hasSkill(id string) bool {
	for _, s := range u.Skills {
		if s == id {
			return true
		}
	}
	return false
}

// SafeUser is a user without the password hash. The shallower PasswordHash
// field wins over the embedded one and, being empty, is omitted.
type SafeUser struct {
	UserRecord
	PasswordHash string `json:"passwordHash,omitempty"`
}

type PublicUser struct {
	UserRecord
	PasswordHash    string `json:"passwordHash,omitempty"`
	AreaNameEn      string `json:"areaNameEn,omitempty"`
	AreaNameBn      string `json:"areaNameBn,omitempty"`
	ProfilePhotoURL string `json:"profilePhotoUrl,omitempty"`
	NidPhotoURL     string `json:"nidPhotoUrl,omitempty"`
}

type SessionRecord struct {
	Token     string `json:"token"`
	UserID    string `json:"userId"`
	Role      string `json:"role"`
	ExpiresAt string `json:"expiresAt"`
}

type RequestRecord struct {
	ID                  string  `json:"id"`
	CustomerID          string  `json:"customerId"`
	ServiceID           string  `json:"serviceId"`
	AreaID              string  `json:"areaId"`
	Address             string  `json:"address"`
	Problem             string  `json:"problem"`
	IssuePhoto          string  `json:"issuePhoto,omitempty"`
	PreferredDateTime   string  `json:"preferredDateTime"`
	Status              string  `json:"status"`
	Price               float64 `json:"price"`
	RejectReason        string  `json:"rejectReason,omitempty"`
	WorkerID            string  `json:"workerId,omitempty"`
	WorkerCompleted     *bool   `json:"workerCompleted,omitempty"`
	WorkerCompletedAt   string  `json:"workerCompletedAt,omitempty"`
	CustomerCompleted   *bool   `json:"customerCompleted,omitempty"`
	CustomerCompletedAt string  `json:"customerCompletedAt,omitempty"`
	CreatedAt           string  `json:"createdAt"`
	UpdatedAt           string  `json:"updatedAt"`
}

func (r RequestRecord) clone() RequestRecord {
	c := r
	if r.WorkerCompleted != nil {
		v := *r.WorkerCompleted
		c.WorkerCompleted = &v
	}
	if r.CustomerCompleted != nil {
		v := *r.CustomerCompleted
		c.CustomerCompleted = &v
	}
	return c
}

type PaymentRecord struct {
	ID           string  `json:"id"`
	RequestID    string  `json:"requestId"`
	CustomerID   string  `json:"customerId"`
	Amount       float64 `json:"amount"`
	Method       string  `json:"method"`
	TrxID        string  `json:"trxId"`
	SenderNumber string  `json:"senderNumber"`
	Status       string  `json:"status"`
	CreatedAt    string  `json:"createdAt"`
	ConfirmedAt  string  `json:"confirmedAt,omitempty"`
}

type ReviewRecord struct {
	ID         string  `json:"id"`
	RequestID  string  `json:"requestId"`
	CustomerID string  `json:"customerId"`
	WorkerID   string  `json:"workerId"`
	Rating     float64 `json:"rating"`
	Comment    string  `json:"comment"`
	CreatedAt  string  `json:"createdAt"`
}

type SmsLogRecord struct {
	ID      string `json:"id"`
	Phone   string `json:"phone"`
	Message string `json:"message"`
	SentAt  string `json:"sentAt"`
}

type AdminActionLog struct {
	ID        string `json:"id"`
	Category  string `json:"category"`
	Action    string `json:"action"`
	Detail    string `json:"detail"`
	CreatedAt string `json:"createdAt"`
}

// DB is the whole of data.json.
type DB struct {
	AdminPinClaimed      bool             `json:"adminPinClaimed"`
	CompanyPaymentNumber string           `json:"companyPaymentNumber,omitempty"`
	Users                []UserRecord     `json:"users"`
	Sessions             []SessionRecord  `json:"sessions"`
	Services             []CatalogItem    `json:"services"`
	Areas                []CatalogItem    `json:"areas"`
	Requests             []RequestRecord  `json:"requests"`
	Payments             []PaymentRecord  `json:"payments"`
	Reviews              []ReviewRecord   `json:"reviews"`
	SmsLogs              []SmsLogRecord   `json:"smsLogs"`
	AdminLogs            []AdminActionLog `json:"adminLogs"`
}

type EnrichedRequest struct {
	RequestRecord
	ServiceNameEn string         `json:"serviceNameEn"`
	ServiceNameBn string         `json:"serviceNameBn"`
	AreaNameEn    string         `json:"areaNameEn"`
	AreaNameBn    string         `json:"areaNameBn"`
	CustomerName  string         `json:"customerName,omitempty"`
	CustomerPhone string         `json:"customerPhone,omitempty"`
	WorkerName    string         `json:"workerName,omitempty"`
	WorkerPhone   string         `json:"workerPhone,omitempty"`
	WorkerAreaEn  string         `json:"workerAreaEn,omitempty"`
	WorkerAreaBn  string         `json:"workerAreaBn,omitempty"`
	IssuePhotoURL string         `json:"issuePhotoUrl,omitempty"`
	Payment       *PaymentRecord `json:"payment,omitempty"`
	Review        *ReviewRecord  `json:"review,omitempty"`
}

type EnrichedPayment struct {
	PaymentRecord
	CustomerName  string `json:"customerName"`
	CustomerPhone string `json:"customerPhone"`
	ServiceNameEn string `json:"serviceNameEn"`
	ServiceNameBn string `json:"serviceNameBn"`
	AreaNameEn    string `json:"areaNameEn"`
	AreaNameBn    string `json:"areaNameBn"`
	RequestStatus string `json:"requestStatus"`
}

type EnrichedReview struct {
	ReviewRecord
	CustomerName  string `json:"customerName"`
	WorkerName    string `json:"workerName"`
	ServiceNameEn string `json:"serviceNameEn"`
	ServiceNameBn string `json:"serviceNameBn"`
	AreaNameEn    string `json:"areaNameEn"`
	AreaNameBn    string `json:"areaNameBn"`
}

type AdminStats struct {
	Customers                 int     `json:"customers"`
	TotalCustomers            int     `json:"totalCustomers"`
	Workers                   int     `json:"workers"`
	TotalWorkers              int     `json:"totalWorkers"`
	AvailableWorkers          int     `json:"availableWorkers"`
	PendingWorkers            int     `json:"pendingWorkers"`
	RejectedWorkers           int     `json:"rejectedWorkers"`
	BlockedUsers              int     `json:"blockedUsers"`
	PendingRequests           int     `json:"pendingRequests"`
	PricedRequests            int     `json:"pricedRequests"`
	ConfirmedRequests         int     `json:"confirmedRequests"`
	ActiveJobs                int     `json:"activeJobs"`
	CompletedJobs             int     `json:"completedJobs"`
	UnpaidJobs                int     `json:"unpaidJobs"`
	PaidJobs                  int     `json:"paidJobs"`
	RejectedCancelledRequests int     `json:"rejectedCancelledRequests"`
	AwaitingPayments          int     `json:"awaitingPayments"`
	TotalRevenue              float64 `json:"totalRevenue"`
	TotalAdminActions         int     `json:"totalAdminActions"`
}

func boolPtr(b bool) *bool        { return &b }
func floatPtr(f float64) *float64 { return &f }
