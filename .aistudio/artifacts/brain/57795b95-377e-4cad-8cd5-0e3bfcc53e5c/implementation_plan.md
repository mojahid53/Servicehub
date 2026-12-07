# Top Bar "Reviews" Quick-Jump Link

Add a **Reviews** navigation link to the public top bar (desktop and mobile) that smoothly scrolls visitors directly to the **Verified Customer Ratings & Reviews** section near the bottom of the homepage, with a friendly empty state whenever no reviews have been submitted yet.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> Your choices from the clarification step are locked in below. Review and click **Proceed** to apply this update.

- **Confirmed Decision 1 — Visibility**: Show the new **Reviews** link only for **signed-out visitors** (alongside `Services`, `Sylhet Areas`, `Go Project`, and `Sign In`), keeping the signed-in navigation unchanged.
- **Confirmed Decision 2 — Empty Reviews Handling**: **Always render** the Customer Ratings & Reviews section on the homepage with a clean, friendly empty state when 0 reviews exist, so clicking **Reviews** always lands on a valid, clear destination.

---

## 1. Overview & Core Concept

- **What It Does**: Places a **Reviews** (Bangla: **রিভিউ**) link directly inside the top navigation bar (both desktop and mobile drawer) for signed-out visitors. Clicking it from anywhere in the app smoothly scrolls to the customer ratings and reviews section at the bottom of the homepage.
- **Target Audience / Persona**: Prospective Sylhet homeowners browsing ServiceHub before signing in or booking a technician.
- **Key Value**: Gives visitors one-click access to social proof and verified customer ratings without scrolling manually through the entire services and coverage directory.

---

## 2. User Experience & Visual Design

- **Key User Flows**:
  1. **Visitor on Homepage**: Clicks **Reviews** in the navy top bar (or mobile menu) → page smoothly scrolls directly to the **Rated by Sylhet Homeowners** section with comfortable top offset below the sticky header.
  2. **Visitor on Another Page (e.g., Go Project or Sign In)**: Clicks **Reviews** → navigates to the homepage and automatically smooth-scrolls down to the Reviews section.
  3. **Zero-Reviews State**: If all reviews have been cleared or none exist yet, the section remains visible with a crisp star icon, bilingual empty-state copy, and a subtle invitation to book and share feedback after a completed job.
- **Visual Identity & Theme**:
  - Preserves the existing deep navy top bar (`#0F2544`) with crisp slate-200 link text and warm gold (`#FACC15`) hover accent so the new link looks native alongside `Services`, `Sylhet Areas`, `Go Project`, and `Sign In`.
  - Uses the existing white section band (`bg-white border-t border-b border-slate-200`) and card typography for the Reviews section and empty state.
- **Interactive Feedback & Motion**:
  - Smooth scroll transition (`scrollIntoView({ behavior: 'smooth' })`) with `scroll-mt-20` on the target section so the sticky 64px header never clips the section title.
  - Mobile drawer automatically closes upon clicking **Reviews**.

---

## 3. Key Product Decisions & Trade-Offs

- **Link Placement in Top Bar**
  - *Chosen Approach*: Place **Reviews** right after **Sylhet Areas** (`Services · Sylhet Areas · Reviews · Go Project · Sign In`).
  - *Why*: Groups all three homepage anchor jumps (`Services`, `Sylhet Areas`, `Reviews`) in the exact vertical order they appear on the page before transitioning to separate routes (`Go Project`, `Sign In`).
  - *Alternatives Considered*: Placing it after `Sign In` (breaks visual grouping of homepage section links vs. account actions).
- **Persistent Section Anchor + Empty State**
  - *Chosen Approach*: Remove the conditional hide when `reviews.length === 0`, add `id="reviews"` + `scroll-mt-20`, and show a compact empty-state card when no reviews are present.
  - *Why*: Prevents dead clicks when an Admin resets review data or before the first review is posted.
  - *Alternatives Considered*: Hiding the nav link when count is 0 (causes layout shift in the header once reviews load from cloud sync).

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

```
┌──────────────────────────────────────────────────────────────────────┐
│                      Sticky Top Navigation Bar                       │
│   Signed-Out: [Services] [Sylhet Areas] [Reviews] [Go Project] [In]  │
└──────────────────────────────────────────────┬───────────────────────┘
                                               │ onClick: scrollToSection('reviews')
                                               ▼
┌──────────────────────────────────────────────────────────────────────┐
│                       Route & Scroll Controller                      │
│  • On '/'         → document.getElementById('reviews').scrollIntoView│
│  • On other route → navigate('/') → smooth scroll to #reviews        │
│  • Mobile drawer  → auto-close menu                                  │
└──────────────────────────────────────────────┬───────────────────────┘
                                               │
                                               ▼
┌──────────────────────────────────────────────────────────────────────┐
│            Homepage Reviews Section (id="reviews", scroll-mt-20)     │
│  • reviews.length > 0 → Average rating summary + 3-col review cards  │
│  • reviews.length = 0 → Bilingual empty-state card with star icon    │
└──────────────────────────────────────────────────────────────────────┘
```

- **Data Model & State**: No backend or schema changes needed; reuses the existing merged live + Firestore `reviews` array and bilingual i18n dictionary (`en` and `bn` keys for the `Reviews` link label).
- **Interactive Component & State Mapping**:
  - Desktop nav button and mobile drawer button invoke `scrollToSection('reviews')` only when `!user`.
  - Cross-route clicks reuse the existing route switch + deferred smooth-scroll behavior so jumping from `/login`, `/register/*`, or `/go-project` lands accurately on `#reviews`.
