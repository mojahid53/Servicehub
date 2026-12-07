package main

import (
	"encoding/base64"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var bdPhoneRegex = regexp.MustCompile(`^01[3-9][0-9]{8}$`)
var nidRegex = regexp.MustCompile(`^[0-9]{10}$|^[0-9]{13}$|^[0-9]{17}$`)

func normalizePhone(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if strings.EqualFold(trimmed, "admin") {
		return "admin"
	}
	replacer := strings.NewReplacer(" ", "", "-", "", "(", "", ")", "")
	cleaned := replacer.Replace(trimmed)
	if strings.HasPrefix(cleaned, "+8801") && len(cleaned) == 14 {
		return cleaned[3:]
	}
	if strings.HasPrefix(cleaned, "8801") && len(cleaned) == 13 {
		return cleaned[2:]
	}
	return cleaned
}

func setFlash(w http.ResponseWriter, msg string) {
	encoded := base64.URLEncoding.EncodeToString([]byte(msg))
	http.SetCookie(w, &http.Cookie{
		Name:     "sh_flash",
		Value:    encoded,
		Path:     "/",
		MaxAge:   60,
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
	})
}

func popFlash(w http.ResponseWriter, r *http.Request) string {
	c, err := r.Cookie("sh_flash")
	if err != nil || c.Value == "" {
		return ""
	}
	http.SetCookie(w, &http.Cookie{Name: "sh_flash", Value: "", Path: "/", MaxAge: -1})
	raw, err := base64.URLEncoding.DecodeString(c.Value)
	if err != nil {
		return ""
	}
	return string(raw)
}

func (a *App) currentUser(r *http.Request) *User {
	c, err := r.Cookie("sh_session")
	if err != nil || c.Value == "" {
		return nil
	}
	var found *User
	a.store.Read(func(d *Data) {
		for _, sess := range d.Sessions {
			if sess.Token == c.Value {
				exp, _ := time.Parse(time.RFC3339, sess.ExpiresAt)
				if time.Now().After(exp) {
					return
				}
				for _, u := range d.Users {
					if u.ID == sess.UserID && !u.Blocked {
						copyUser := u
						found = &copyUser
						return
					}
				}
			}
		}
	})
	return found
}

func (a *App) createSession(w http.ResponseWriter, u User) {
	token := RandomHex(32)
	exp := time.Now().Add(7 * 24 * time.Hour)
	_ = a.store.Update(func(d *Data) error {
		d.Sessions = append(d.Sessions, Session{
			Token:     token,
			UserID:    u.ID,
			Role:      u.Role,
			ExpiresAt: exp.Format(time.RFC3339),
		})
		return nil
	})
	http.SetCookie(w, &http.Cookie{
		Name:     "sh_session",
		Value:    token,
		Path:     "/",
		Expires:  exp,
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
	})
}

func (a *App) requireRole(role string, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u := a.currentUser(r)
		if u == nil {
			setFlash(w, "Please sign in first.")
			http.Redirect(w, r, "/login", http.StatusSeeOther)
			return
		}
		if u.Role != role {
			setFlash(w, "Access denied for your account role.")
			http.Redirect(w, r, "/"+u.Role, http.StatusSeeOther)
			return
		}
		next(w, r)
	}
}

func (a *App) handleToggleLang(w http.ResponseWriter, r *http.Request) {
	lang := r.URL.Query().Get("l")
	setLangCookie(w, lang)
	ref := r.Header.Get("Referer")
	if ref == "" || !strings.HasPrefix(ref, "http") {
		ref = "/"
	}
	http.Redirect(w, r, ref, http.StatusSeeOther)
}

func (a *App) handleHome(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/" {
		http.NotFound(w, r)
		return
	}
	var services []ServiceItem
	var areas []AreaItem
	a.store.Read(func(d *Data) {
		services = append(services, d.Services...)
		areas = append(areas, d.Areas...)
	})
	a.render(w, r, "home.html", map[string]any{
		"Services": services,
		"Areas":    areas,
	})
}

func (a *App) handleLogin(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		a.render(w, r, "login.html", nil)
		return
	}
	rawPhone := strings.TrimSpace(r.FormValue("phone"))
	phone := normalizePhone(rawPhone)
	password := r.FormValue("password")
	if phone == "" || password == "" {
		a.render(w, r, "login.html", map[string]any{
			"Error": "Phone / Admin ID and password are required.",
			"Phone": rawPhone,
		})
		return
	}

	var matched *User
	a.store.Read(func(d *Data) {
		for _, u := range d.Users {
			if strings.EqualFold(u.Phone, phone) {
				cu := u
				matched = &cu
				break
			}
		}
	})

	if matched == nil {
		a.render(w, r, "login.html", map[string]any{
			"Error": "No account found with that phone number or Admin ID.",
			"Phone": rawPhone,
		})
		return
	}
	if !VerifyPassword(password, matched.PasswordHash) {
		a.render(w, r, "login.html", map[string]any{
			"Error": "Incorrect password. Please try again.",
			"Phone": rawPhone,
		})
		return
	}
	if matched.Blocked {
		a.render(w, r, "login.html", map[string]any{
			"Error": "This account has been blocked by the administrator.",
			"Phone": rawPhone,
		})
		return
	}

	a.createSession(w, *matched)
	setFlash(w, "Welcome back, "+matched.Name+"!")
	http.Redirect(w, r, "/"+matched.Role, http.StatusSeeOther)
}

func (a *App) handleLogout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie("sh_session"); err == nil && c.Value != "" {
		_ = a.store.Update(func(d *Data) error {
			kept := d.Sessions[:0]
			for _, s := range d.Sessions {
				if s.Token != c.Value {
					kept = append(kept, s)
				}
			}
			d.Sessions = kept
			return nil
		})
	}
	http.SetCookie(w, &http.Cookie{Name: "sh_session", Value: "", Path: "/", MaxAge: -1})
	setFlash(w, "Signed out successfully.")
	http.Redirect(w, r, "/", http.StatusSeeOther)
}

func (a *App) handleCustomerRegister(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		a.render(w, r, "register_customer.html", nil)
		return
	}
	name := strings.TrimSpace(r.FormValue("name"))
	phone := normalizePhone(r.FormValue("phone"))
	address := strings.TrimSpace(r.FormValue("address"))
	password := r.FormValue("password")

	if name == "" || address == "" || !bdPhoneRegex.MatchString(phone) || len(password) < 6 {
		a.render(w, r, "register_customer.html", map[string]any{
			"Error":   "Enter a valid name, address, 11-digit BD phone (01XXXXXXXXX), and password (6+ chars).",
			"Name":    name,
			"Phone":   phone,
			"Address": address,
		})
		return
	}

	var created User
	err := a.store.Update(func(d *Data) error {
		for _, u := range d.Users {
			if strings.EqualFold(u.Phone, phone) {
				return os.ErrExist
			}
		}
		created = User{
			ID:           "usr_" + RandomHex(5),
			Role:         "customer",
			Name:         name,
			Phone:        phone,
			Address:      address,
			PasswordHash: HashPassword(password),
			CreatedAt:    time.Now().Format(time.RFC3339),
		}
		d.Users = append(d.Users, created)
		return nil
	})
	if err != nil {
		a.render(w, r, "register_customer.html", map[string]any{
			"Error":   "This phone number is already registered.",
			"Name":    name,
			"Phone":   phone,
			"Address": address,
		})
		return
	}

	a.createSession(w, created)
	setFlash(w, "Account created! You can now submit a service request.")
	http.Redirect(w, r, "/customer", http.StatusSeeOther)
}

func saveUploadedImage(r *http.Request, field, targetDir string) (string, error) {
	file, header, err := r.FormFile(field)
	if err != nil {
		return "", err
	}
	defer file.Close()

	ext := strings.ToLower(filepath.Ext(header.Filename))
	if ext != ".jpg" && ext != ".jpeg" && ext != ".png" && ext != ".webp" {
		return "", os.ErrInvalid
	}
	_ = os.MkdirAll(targetDir, 0755)
	fileName := field + "_" + RandomHex(6) + ext
	destPath := filepath.Join(targetDir, fileName)
	out, err := os.Create(destPath)
	if err != nil {
		return "", err
	}
	defer out.Close()
	if _, err := io.Copy(out, io.LimitReader(file, 5<<20)); err != nil {
		return "", err
	}
	return fileName, nil
}

func (a *App) handleWorkerRegister(w http.ResponseWriter, r *http.Request) {
	loadCatalog := func() ([]ServiceItem, []AreaItem) {
		var services []ServiceItem
		var areas []AreaItem
		a.store.Read(func(d *Data) {
			services = append(services, d.Services...)
			areas = append(areas, d.Areas...)
		})
		return services, areas
	}

	if r.Method == http.MethodGet {
		services, areas := loadCatalog()
		a.render(w, r, "register_worker.html", map[string]any{
			"Services": services,
			"Areas":    areas,
		})
		return
	}

	renderErr := func(msg string) {
		services, areas := loadCatalog()
		a.render(w, r, "register_worker.html", map[string]any{
			"Services": services,
			"Areas":    areas,
			"Error":    msg,
		})
	}

	if err := r.ParseMultipartForm(10 << 20); err != nil {
		renderErr("Upload too large (max 10MB total).")
		return
	}

	name := strings.TrimSpace(r.FormValue("name"))
	phone := normalizePhone(r.FormValue("phone"))
	address := strings.TrimSpace(r.FormValue("address"))
	areaID := strings.TrimSpace(r.FormValue("area_id"))
	password := r.FormValue("password")
	nidNumber := strings.TrimSpace(r.FormValue("nid_number"))
	skills := r.Form["skills"]
	expYears, _ := strconv.Atoi(r.FormValue("experience_years"))
	workHistory := strings.TrimSpace(r.FormValue("work_history"))

	if name == "" || address == "" || !bdPhoneRegex.MatchString(phone) || len(password) < 6 || !nidRegex.MatchString(nidNumber) || len(skills) == 0 {
		renderErr("Check all fields: valid BD phone, 6+ char password, 10/13/17-digit NID, and at least one skill.")
		return
	}

	nidFile, err := saveUploadedImage(r, "nid_photo", filepath.Join("uploads", "nid"))
	if err != nil {
		renderErr("Please upload a valid NID photo (JPG, PNG, or WEBP).")
		return
	}
	profileFile, err := saveUploadedImage(r, "profile_photo", filepath.Join("uploads", "profiles"))
	if err != nil {
		renderErr("Please upload a valid profile photo (JPG, PNG, or WEBP).")
		return
	}

	var created User
	err = a.store.Update(func(d *Data) error {
		for _, u := range d.Users {
			if strings.EqualFold(u.Phone, phone) {
				return os.ErrExist
			}
		}
		created = User{
			ID:              "usr_" + RandomHex(5),
			Role:            "worker",
			Name:            name,
			Phone:           phone,
			Address:         address,
			AreaID:          areaID,
			PasswordHash:    HashPassword(password),
			NIDNumber:       nidNumber,
			NIDPhoto:        nidFile,
			ProfilePhoto:    profileFile,
			Skills:          skills,
			ExperienceYears: expYears,
			WorkHistory:     workHistory,
			ApprovalStatus:  "pending",
			Available:       true,
			CreatedAt:       time.Now().Format(time.RFC3339),
		}
		d.Users = append(d.Users, created)
		return nil
	})
	if err != nil {
		renderErr("Phone number is already registered.")
		return
	}

	a.createSession(w, created)
	setFlash(w, "Registration submitted! Your account is pending admin NID approval.")
	http.Redirect(w, r, "/worker", http.StatusSeeOther)
}
