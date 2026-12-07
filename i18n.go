package main

import (
	"net/http"
	"time"
)

var translations = map[string]map[string]string{
	"en": {
		"app_name":          "ServiceHub",
		"tagline":           "Company-managed home technicians in Sylhet",
		"home":              "Home",
		"login":             "Sign In",
		"signup_customer":   "Customer Sign Up",
		"signup_worker":     "Join as Technician",
		"logout":            "Log Out",
		"dashboard":         "Dashboard",
		"book_service":      "Book a Technician",
		"services":          "Services",
		"areas":             "Sylhet Areas",
		"phone":             "Phone Number",
		"password":          "Password",
		"name":              "Full Name",
		"address":           "Full Address",
		"submit":            "Submit",
		"save":              "Save Changes",
		"cancel":            "Cancel",
		"accept_price":      "Accept Final Price",
		"post_request":      "Submit Service Request",
		"problem":           "Problem Description",
		"preferred_time":    "Preferred Date & Time",
		"my_requests":       "My Requests",
		"status":            "Status",
		"price":             "Final Price",
		"assigned_worker":   "Assigned Technician",
		"pay_now":           "Submit Payment",
		"rate_service":      "Rate & Review",
		"availability":      "Availability",
		"available":         "Available",
		"busy":              "Busy",
		"start_job":         "Start Job",
		"complete_job":      "Mark Completed",
		"pending_approval":  "Your NID verification is pending admin approval. Assigned jobs will appear here once approved.",
		"admin_panel":       "Admin Operations",
		"approve":           "Approve",
		"reject":            "Reject",
		"assign":            "Assign Worker",
		"confirm_paid":      "Confirm Paid",
		"block":             "Block",
		"unblock":           "Unblock",
		"delete":            "Delete",
		"status_Pending":     "Pending",
		"status_Priced":      "Priced",
		"status_Confirmed":   "Confirmed",
		"status_Assigned":    "Assigned",
		"status_In Progress": "In Progress",
		"status_Completed":   "Completed",
		"status_Paid":        "Paid",
		"status_Rejected":    "Rejected",
		"status_Cancelled":   "Cancelled",
	},
	"bn": {
		"app_name":          "সার্ভিসহাব",
		"tagline":           "সিলেটে কোম্পানি-পরিচালিত হোম টেকনিশিয়ান সার্ভিস",
		"home":              "হোম",
		"login":             "লগইন",
		"signup_customer":   "গ্রাহক নিবন্ধন",
		"signup_worker":     "টেকনিশিয়ান যোগ দিন",
		"logout":            "লগআউট",
		"dashboard":         "ড্যাশবোর্ড",
		"book_service":      "টেকনিশিয়ান বুক করুন",
		"services":          "সেবাসমূহ",
		"areas":             "সিলেটের এলাকা",
		"phone":             "মোবাইল নম্বর",
		"password":          "পাসওয়ার্ড",
		"name":              "পূর্ণ নাম",
		"address":           "বিস্তারিত ঠিকানা",
		"submit":            "জমা দিন",
		"save":              "সংরক্ষণ করুন",
		"cancel":            "বাতিল করুন",
		"accept_price":      "চূড়ান্ত মূল্য গ্রহণ করুন",
		"post_request":      "সেবার অনুরোধ পাঠান",
		"problem":           "সমস্যার বিবরণ",
		"preferred_time":    "পছন্দের তারিখ ও সময়",
		"my_requests":       "আমার অনুরোধসমূহ",
		"status":            "অবস্থা",
		"price":             "চূড়ান্ত মূল্য",
		"assigned_worker":   "নির্ধারিত টেকনিশিয়ান",
		"pay_now":           "পেমেন্ট জমা দিন",
		"rate_service":      "রেটিং ও রিভিউ দিন",
		"availability":      "উপলব্ধতা",
		"available":         "উপলব্ধ",
		"busy":              "ব্যস্ত",
		"start_job":         "কাজ শুরু করুন",
		"complete_job":      "কাজ সম্পন্ন",
		"pending_approval":  "আপনার এনআইডি যাচাই অ্যাডমিন অনুমোদনের অপেক্ষায় আছে। অনুমোদনের পর কাজের তালিকা এখানে দেখাবে।",
		"admin_panel":       "অ্যাডমিন প্যানেল",
		"approve":           "অনুমোদন",
		"reject":            "প্রত্যাখ্যান",
		"assign":            "টেকনিশিয়ান নির্ধারণ",
		"confirm_paid":      "পেমেন্ট নিশ্চিত করুন",
		"block":             "ব্লক",
		"unblock":           "আনব্লক",
		"delete":            "মুছে ফেলুন",
		"status_Pending":     "অপেক্ষমাণ",
		"status_Priced":      "মূল্য নির্ধারিত",
		"status_Confirmed":   "নিশ্চিত",
		"status_Assigned":    "নির্ধারিত",
		"status_In Progress": "চলমান",
		"status_Completed":   "সম্পন্ন",
		"status_Paid":        "পরিশোধিত",
		"status_Rejected":    "প্রত্যাখ্যাত",
		"status_Cancelled":   "বাতিল",
	},
}

func getLang(r *http.Request) string {
	c, err := r.Cookie("sh_lang")
	if err == nil && (c.Value == "bn" || c.Value == "en") {
		return c.Value
	}
	return "en"
}

func setLangCookie(w http.ResponseWriter, lang string) {
	if lang != "bn" {
		lang = "en"
	}
	http.SetCookie(w, &http.Cookie{
		Name:     "sh_lang",
		Value:    lang,
		Path:     "/",
		Expires:  time.Now().Add(365 * 24 * time.Hour),
		HttpOnly: false,
		SameSite: http.SameSiteLaxMode,
	})
}

func translate(lang, key string) string {
	if m, ok := translations[lang]; ok {
		if v, exists := m[key]; exists {
			return v
		}
	}
	if v, exists := translations["en"][key]; exists {
		return v
	}
	return key
}

func serviceLabel(lang string, s ServiceItem) string {
	if lang == "bn" && s.NameBN != "" {
		return s.NameBN
	}
	return s.NameEN
}

func areaLabel(lang string, a AreaItem) string {
	if lang == "bn" && a.NameBN != "" {
		return a.NameBN
	}
	return a.NameEN
}
