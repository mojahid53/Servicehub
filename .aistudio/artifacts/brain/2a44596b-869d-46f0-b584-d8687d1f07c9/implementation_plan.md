# Auth Hardening & Frictionless Technician Registration Fix

This plan resolves the stuck Technician registration submission (where conflicting "Application received" and "Unable to reach the server" messages could appear together), removes the unnecessary NID Number text entry while keeping confidential NID card photo verification required, and enforces a consistent **6+ character password rule** across both Customer and Technician accounts.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> Both product decisions below were confirmed and are locked into this plan:

- **Confirmed Decision 1 — NID Verification Scope**: Remove only the **NID Number** text entry field and its digit-length validation. Keep the **NID Card Photo** upload required (and Profile Photo optional) so Admins continue verifying technician identity visually side-by-side.
- **Confirmed Decision 2 — 6+ Character Password Scope**: Enforce a minimum of **6 characters** for both **Customers** and **Technicians** on new account signups as well as in-account password changes. Keep the internal **Admin Secret PIN** flexible at 4+ characters.

---

## 1. Overview & Core Concept

- **What It Does**:
  1. **Reliable Technician Application Submission**: Eliminates upload drops, stale banner conflicts, and duplicate error boxes so new technicians submit smoothly on the first try and land directly on their **Pending Admin Approval** workspace.
  2. **Consistent 6+ Character Passwords**: Aligns frontend validation, bilingual field hints, and server enforcement at **6+ characters** for Customer and Technician signups and profile password changes.
  3. **Streamlined NID Verification**: Removes the NID Number input section and cleans up residual "NID not provided" labels across Technician and Admin views while preserving confidential NID photo upload and Admin review.
- **Target Audience / Persona**: New Customers booking home repairs in Sylhet, new Technicians applying for verification, and ServiceHub Admins reviewing technician applications.
- **Key Value**: Removes the #1 signup blocker for new technicians, eliminates confusing contradictory feedback, and raises baseline account password hygiene across all customer and technician accounts.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Technician Application Flow (Before vs. After Fix)**:
   - Technician opens **Register with NID**, enters Personal Details, Sylhet Thana, Experience, Street Address, a **6+ character password**, uploads a **NID Card Photo** (required) and optional **Profile Photo**, picks trade skills, and writes a short work history.
   - No NID Number field appears anywhere in the form, and the left-side eligibility checklist clearly reflects **6+ character password** and **NID card photo verification**.
   - As soon as the user clicks **Submit Application**, any stale top-level flash banner is cleared immediately, images are compactly encoded in memory so browser file references never expire or exceed proxy payload limits, and the request submits reliably (with automatic single retry on transient network blips).
   - **If a field needs attention**: Only actual field validation messages appear inside the bottom summary box, and the page scrolls smoothly to the first invalid field.
   - **If a connection issue happens**: A single clear connection alert with retry guidance appears — never duplicated under "Please fix the following before submitting" and never paired with an old green "Application received" banner.
   - **On success**: The technician is immediately authenticated, routed straight to the **Pending Admin Approval** screen, and protected against any background bootstrap race resetting their session.

2. **Customer & Technician Password Experience**:
   - Both signup forms display clear bilingual labels (`Password (6+ chars)` / `পাসওয়ার্ড (৬+ অক্ষর)`) and inline validation if fewer than 6 characters are entered.
   - Both Customer and Technician **Security / Change Password** tabs enforce the same 6+ character minimum with matching client and server validation.

3. **Admin & Technician Identity Display Cleanup**:
   - In the Technician pending screen and Admin verification modal, applicants without an NID number display a clean **NID Photo Submitted** / **Confidential NID Verification** status rather than `"Not provided"`, while legacy/seeded accounts that already carry an NID number still render cleanly.

### Visual Identity & Interactive Feedback

- Preserves ServiceHub's existing high-trust palette (`#0F2544` deep navy sidebar & headers, `#0D9488` teal technician actions, `#FACC15` yellow primary CTAs, `#F8FAFC` light canvas) and full **English + বাংলা** bilingual labels.
- Clear visual separation between **field validation errors** (inline under each field + compact form checklist) and **server/network errors** (single top alert banner inside the card).
- Smooth button states (`Preparing photo...` → `Submitting application...`) prevent accidental double-submissions while images finish compacting.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Compact In-Memory Photo Encoding + Dual-Format Submission**
  - *Chosen Approach*: Compress the NID photo cleanly in browser memory (capped dimensions and compact JPEG target size) and buffer any fallback image into an in-memory copy, then submit the Technician application as a compact JSON payload (matching the Customer signup path that already works reliably across preview proxies), while keeping `multipart/form-data` support active on the backend for full API compatibility.
  - *Why*: In browser previews behind reverse proxies, large multi-file `multipart/form-data` uploads and stale local `File` handles are the primary cause of `TypeError: Failed to fetch` ("Unable to reach the server"). Compact in-memory encoding reduces a typical two-photo application to a few hundred kilobytes and eliminates file-handle failures.
  - *Alternatives Considered*: Keeping raw multi-MB multipart uploads only — rejected because it remains vulnerable to proxy payload limits and browser file-handle errors.

- **Decision 2 — Clear Stale Flash Banners & Prevent Post-Auth Session Overwrite**
  - *Chosen Approach*: Automatically dismiss any previous global flash notification whenever a user begins a new auth submission or switches auth tabs, and prevent background bootstrap refreshes from overwriting a freshly authenticated user session with `null`.
  - *Why*: Directly eliminates the confusing state shown in the screenshots where an earlier green "Application received!" banner remained visible above a red submission error on an unauthenticated registration page.
  - *Alternatives Considered*: Auto-hiding all flash messages after a short timer — rejected as the sole fix because users might still see conflicting messages within the timeout window and could miss important success messages.

- **Decision 3 — Optional Legacy Compatibility for `nidNumber`**
  - *Chosen Approach*: Remove the NID Number field from the UI and drop required server validation, while treating `nidNumber` as an optional field on stored user records.
  - *Why*: Keeps existing seeded accounts and cloud-synced records 100% compatible without requiring destructive data migration or Firestore rule changes.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Request Flow Diagram

```text
┌──────────────────────────────────────────────────────────────────────┐
│                         Auth Hub (Browser)                           │
│  • Customer Signup (6+ char password)                                │
│  • Technician Signup (6+ char password, NO NID number, NID photo)    │
│  • Clears stale global flash banner on submit / tab switch           │
│  • Separates field validation errors from network/server alerts      │
└───────────────────┬──────────────────────────────────────────────────┘
                    │
                    ▼
┌──────────────────────────────────────────────────────────────────────┐
│                   In-Memory Image Preparation                        │
│  • NID Card Photo: resized & compressed to compact raster JPEG       │
│  • Profile Photo (optional): auto-cropped 300×300 compact JPEG       │
│  • Fallback files buffered in memory (prevents stale File handles)   │
└───────────────────┬──────────────────────────────────────────────────┘
                    │  Compact JSON payload (or multipart fallback)
                    │  + single automatic retry on transient net error
                    ▼
┌──────────────────────────────────────────────────────────────────────┐
│                Backend Auth & Upload Verification                    │
│  • Enforces 6+ char password on customer/worker signup & changes     │
│  • Validates raster image MIME & decoded byte limits (no SVG/HTML)   │
│  • Writes randomized filenames to private NID & profile directories  │
│  • Creates pending worker + session token atomically                 │
└───────────────────┬──────────────────────────────────────────────────┘
                    │  HTTP 201 { user, token }
                    ▼
┌──────────────────────────────────────────────────────────────────────┐
│               App Session Guard & Worker Pending View                │
│  • Stores session token + user immediately                           │
│  • Guards bootstrap refresh against clobbering active session        │
│  • Routes technician directly to Pending Admin Approval dashboard    │
└──────────────────────────────────────────────────────────────────────┘
```

### Data Model & State Mapping

- **Auth State & Flash Lifecycle**: Starting a login or registration attempt clears any prior global flash notification; switching between Customer/Technician/Admin tabs resets inline errors.
- **Error Separation**: Field errors (`name`, `phone`, `address`, `password`, `confirmPassword`, `nidPhoto`, `skills`, `workHistory`) populate per-field messages and the bottom validation summary; connection/server errors (`form`) render exclusively in the single top form alert.
- **Session Stability**: After successful signup or sign-in, the in-memory session token and authenticated user state take precedence while catalog/stats refresh asynchronously without resetting `user` to `null`.
- **Password Policy Consistency**: Both signup forms, both Customer/Technician Security tabs, and the corresponding backend auth endpoints share the exact same **6+ character** threshold (with Admin Secret PIN preserved at 4+ characters).

### Verified Security Safeguards

- **Server-Side Password Enforcement & Hashing**: The 6+ character minimum is enforced on the server (not just in the browser) for Customer and Technician signups and password changes, and all passwords continue to be hashed with salted `scrypt` before storage.
- **Strict Raster Image Validation & Private Storage**: Both JSON base64 and multipart photo uploads validate raster image types only (blocking SVG and non-image payloads), enforce strict decoded byte limits, save under randomized filenames inside confined upload directories, and keep NID photos strictly Admin-only with `X-Content-Type-Options: nosniff`.
- **Safe Session & Upload Cleanup**: Any failed or rejected registration immediately removes temporary uploaded files from disk so orphaned documents are never left behind, and CSRF header/origin checks remain active across all auth mutations.
