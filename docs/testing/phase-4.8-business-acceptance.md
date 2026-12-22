# Phase 4.8 — Business Owner Staging Acceptance Testing Guide

Use this structured UAT script once the remote cloud staging URLs are live. **Do not use real customer data, live cards, or real promotional sends.**

| # | Area | Scenario Steps | Expected Outcome | Result / Notes |
|---|---|---|---|---|
| **1** | **Browsing & Search** | Open `staging.thehouseoflabels.shop` on desktop & phone; open Sarees collection; search "Banarasi"; open a product page. | Zero layout overflow, images load smoothly, variant sizes show honest availability, no fake reviews appear. | Pending remote staging |
| **2** | **Cart & Wishlist** | Add product to wishlist and cart; change quantity; remove item; register/log in with test email and verify bag persists. | Bag count updates accurately, prices come from backend database, guest items merge on sign-in. | Pending remote staging |
| **3** | **Checkout Policy Gates** | Attempt checkout before setting tax/shipping policies. | Checkout blocks clearly instead of inventing GST/shipping amounts. | Pending remote staging |
| **4** | **Test Order (Staging Sandbox Only)** | Configure clearly labelled staging test tax/shipping rules; add Indian address; submit COD test order. | Order confirmation renders with unique `THOL-2026-...` reference; order appears immediately in Backoffice `/orders`. | Pending remote staging |
| **5** | **Inventory Control** | In Backoffice `/inventory`, inspect unverified vs verified stock; run an opening-stock verification and manual adjustment. | Movement ledger records append-only audit row; negative stock and unverified purchases remain blocked. | Pending remote staging |
| **6** | **Order Processing & Manual Shipping** | Step order `unfulfilled → processing → packed`; record courier name (`Blue Dart`), AWB, and `https://` tracking URL; mark `delivered`. | Non-HTTPS URLs rejected; zero Shiprocket UI; customer `/track-order` (with matching email) displays **TRACK YOUR ORDER** linking to exact courier URL. | Pending remote staging |
| **7** | **Resend Transactional Emails** | Trigger order placed & shipped emails to allowlisted internal test email. | Email arrives in inbox with **TRACK YOUR ORDER** button, no fabricated delivery date, no internal notes; webhook marks `delivered`. | Pending Resend creds |
| **8** | **Support & Customer Notes** | Customer opens thread in `/account`; staff adds internal-only note + customer-visible reply in `/support`. | Customer sees **only** customer-visible reply; private notes and CRM notes remain hidden. | Pending remote staging |
| **9** | **Returns & Refunds** | Request return from `/account`; approve, record manual reverse tracking URL, reject premature restock, approve QC inspection, restock, issue MFA (`aal2`) refund. | Restock blocked before inspection approval; refund requires MFA (`aal2`) and respects remaining refundable balance. | Pending remote staging |
| **10** | **Website CMS** | Edit homepage announcement bar in `/cms`; generate preview link; verify draft hidden publicly; click Publish. | Public homepage updates automatically via `/api/revalidate` without code changes. | Pending remote staging |
| **11** | **Staff Permissions (RBAC)** | Log in as `ORDER_MANAGER`; attempt opening `/staff` or inviting a `SUPER_ADMIN`. | Restricted nav hidden; direct API call returns `403`; governance audit history logs every staff mutation. | Pending remote staging |
| **12** | **Analytics** | Open Backoffice `/` and `/analytics`; compare totals against staging test orders and refunds. | Gross Order Value, Captured Revenue, COD pending, and Net Revenue match exact staging DB rows (zero fake demo numbers). | Pending remote staging |

---

## Defect & Feedback Log

| ID | Area | Severity | Description | Status |
|---|---|---|---|---|
| *None yet* | — | — | Populate during stakeholder remote staging UAT. | — |

