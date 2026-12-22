# Phase 4.7 Business Acceptance Checklist & Sign-Off Guide

Use this checklist during stakeholder UAT on the isolated staging environment before authorizing production launch.

## 1. Automated Verification Status (Verified Locally Against Isolated Staging Stack)

- [x] **Storefront Catalog, Search & Mobile Responsiveness** (Desktop `1440×900`, Mobile `390×844`, Tablet `768×1024` — zero horizontal overflow).
- [x] **Checkout Policy Gates** (Blocks quote/submit when `tax_configured = false` or `shipping_policy_configured = false`).
- [x] **Manual Courier Tracking Workflow** (NO Shiprocket; HTTPS-only tracking URLs; **TRACK YOUR ORDER** CTA only when URL supplied; email confirmation check on `/track-order`).
- [x] **Email-Only Transactional Notifications** (`6` mock Resend emails captured during full lifecycle test; SMS/Phone OTP/WhatsApp disabled).
- [x] **Live Overview Dashboard** (Static `experienceSeed` revenue/orders removed; real PostgreSQL Gross Order Value vs Captured Revenue displayed).
- [x] **Live Staff Permissions & Governance Audit** (Demo role switcher removed; DB RBAC matrix enforced; self-escalation to `SUPER_ADMIN` blocked; MFA `aal2` required for sensitive staff/financial mutations).
- [x] **CMS Publishing & Safe Blocks** (Draft isolation, XSS rejection, short-lived preview tokens, published announcement & editorial page live on storefront).
- [x] **Verified Product Reviews** (No fabricated reviews; verified purchase badge strictly requires owned non-cancelled `order_item_id`).

## 2. Pending Business-Owner Acceptance Sign-Off (Cloud Staging + Real Credentials)

- [ ] **Remote Cloud Staging Walkthrough**: Provision Supabase Staging, Railway API/Worker/Redis, and Vercel/Railway Frontends per [`staging-deployment.md`](../infrastructure/staging-deployment.md).
- [ ] **Resend External Inbox Check**: Send test order shipped email & allowlisted campaign preview to real business Gmail/Outlook inbox after DNS verification.
- [ ] **Decision `D1` (Shipping Policy)**: Confirm flat fee, free-shipping threshold, expedited fee, and regional rules.
- [ ] **Decision `D2` (CA-Approved GST / HSN)**: Confirm GSTIN, HSN codes, rate slabs, and inclusive/exclusive tax pricing.
- [ ] **Decision `D3` (Primary Payment Gateway)**: Select **Razorpay** or **Cashfree**, complete KYC, run ₹1 live/sandbox capture + partial/full refund test.
- [ ] **Decision `D4` (COD Rules)**: Confirm enabled/disabled, max order value, and COD fee.
- [ ] **Decision `D5` (Custom Tailoring Policy)**: Confirm cancellation, return, and COD eligibility.
- [ ] **Decision `D6` & `D7` (Returns & Refunds)**: Confirm return window days, exchange enabled/disabled, reverse shipping fee, and partial refund policy.
- [ ] **Decision `D8` (Showroom Stocktake)**: Verify physical SKU quantities before flipping inventory balances from `unverified` to `verified`.
- [ ] **Legal Pages Sign-Off**: Review and publish final copy for Privacy Policy, Terms, Shipping Policy, Return Policy, About, and Contact via Website CMS.

