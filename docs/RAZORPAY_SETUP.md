# Razorpay Payment Gateway Setup & Go-Live Guide

This guide covers configuring, testing, and safely deploying the Razorpay fee payment integration alongside the existing Manual School UPI QR system.

---

## 1. Environment Variables (`backend/.env`)

```env
# Master switch (keeps online Razorpay checkout disabled until explicitly turned on)
RAZORPAY_ENABLED=false

# Mode: test | live (ALWAYS validate keys match mode prefix)
RAZORPAY_MODE=test

# In test mode, RAZORPAY_KEY_ID MUST begin with rzp_test_
# In live mode, RAZORPAY_KEY_ID MUST begin with rzp_live_
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=
```

> **Security Rules**
> - Keep `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` **strictly on the backend**. Never put them in `frontend/.env` (`VITE_*`) or commit `.env` files to GitHub.
> - Only `RAZORPAY_KEY_ID` (public publishable key) is shared with the browser when `RAZORPAY_ENABLED=true`.
> - If `RAZORPAY_MODE=test` detects an `rzp_live_` key (or vice versa), backend validation blocks checkout creation (`HTTP 503`) to prevent accidental live/test key mix-ups.

---

## 2. Static UPI QR Image vs Razorpay Merchant Account

Uploading a static personal or school QR image in **UPI & Portal Settings** configures **Manual School UPI QR** payments (where parents submit UTR numbers for manual admin verification). It does **not** configure Razorpay settlement.

To receive automated online fee settlements directly into the school bank account via Razorpay:
1. Create and complete KYC onboarding on the [Razorpay Merchant Dashboard](https://dashboard.razorpay.com/).
2. Configure your institution's **Settlement Bank Account** inside Razorpay Dashboard -> **Account & Settings -> Bank Account Details** (Razorpay settles captured funds on its T+1 / T+2 settlement cycle).
3. Under **Account & Settings -> API Keys**, generate **Test Mode** (`rzp_test_...`) keys first, then after full KYC approval generate separate **Live Mode** (`rzp_live_...`) keys.

---

## 3. Webhook Registration & Verification

The backend verifies incoming webhooks using the exact raw request body (`express.raw`) BEFORE JSON parsing at:

- **Endpoint URL**: `https://<your-backend-domain>/api/fees/razorpay/webhook`
- **Secret**: Copy a strong secret string into both Razorpay Dashboard -> **Webhooks** and backend `.env` as `RAZORPAY_WEBHOOK_SECRET`.
- **Events to Subscribe**:
  - `payment.captured` (authoritative payment settlement & out-of-order fallback if user closes browser before redirect/callback)
  - `order.paid` (order-level confirmation, deduplicated against `payment.captured`)
  - `payment.failed` (records gateway failures without altering invoice balances)
  - `payment.authorized` (marks authorized-pending-capture without falsely settling invoice)
  - `refund.processed` (audit logs + admin notification when refunds clear at Razorpay)

### Local Webhook Testing (ngrok / cloudflared)
1. Start local backend (`npm run dev:local` on port `5000`).
2. Expose port 5000: `ngrok http 5000` (or Cloudflare Quick Tunnel).
3. Temporarily register `https://<tunnel-url>/api/fees/razorpay/webhook` in Razorpay **Test Mode** Webhooks.
4. Or use **Admin Fees -> Testing Playground -> Webhook Diagnostics** to verify HMAC signature verification, replay protection, and amount-mismatch rejection right inside the app.

---

## 4. Using the Payment Testing Playground (Test Mode Only)

1. Set in `backend/.env`:
   ```env
   RAZORPAY_ENABLED=true
   RAZORPAY_MODE=test
   RAZORPAY_KEY_ID=rzp_test_...
   RAZORPAY_KEY_SECRET=...
   RAZORPAY_WEBHOOK_SECRET=...
   ```
2. Restart the backend and open **Fees Management -> Testing Playground**.
3. Pick preset test amounts (`₹1`, `₹10`, `₹50`, `₹100`, `₹500`, `₹1,000`, `₹5,000`) or any custom amount and click **Test Pay**.
4. Inside Razorpay Test Checkout:
   - UPI Success: `success@razorpay`
   - UPI Failure: `failure@razorpay`
5. Every test transaction runs inside the isolated `PlaygroundTransaction` collection (`isTest: true`), generates watermarked **`TEST RECEIPT`** PDFs, and **never alters real student invoices or financial reports**.
6. Switching `RAZORPAY_MODE=live` immediately blocks (`HTTP 403`) all Playground endpoints.

---

## 5. Production Go-Live Checklist

1. Complete Razorpay Merchant KYC & verify school bank account settlement in Razorpay Dashboard.
2. Replace `rzp_test_*` keys in production host environment (Render/Railway/VPS) with `rzp_live_*` keys, set `RAZORPAY_MODE=live`, `RAZORPAY_ENABLED=true`, and set the production `RAZORPAY_WEBHOOK_SECRET`.
3. Register the **Live Mode** webhook endpoint (`https://<prod-api>/api/fees/razorpay/webhook`) in Razorpay Live Dashboard.
4. Perform a small live verification test (e.g., `₹10` invoice/fee) and inspect **Admin -> Payment Records** (`Payment Source: Razorpay Gateway`) and **Reports** (`Captured Pending Bank Settlement` -> `Settled` in Razorpay settlements dashboard).
5. **Captured vs Settled Note**: Razorpay marks a payment `captured` immediately when funds are secured from the payer, and deposits net funds minus MDR/GST into the school bank account separately on its settlement schedule.
