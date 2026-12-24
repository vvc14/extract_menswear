# Production Deployment Guide — EXTRACT Premium Wear

Recommended production architecture for fast, interruption-free shopping across India (especially Hyderabad & South India):

| Part | Recommended Host | Config in this repo |
|---|---|---|
| Storefront (`client/`, React + Vite + PWA) | **Vercel** (Indian edge CDN) | `client/vercel.json`, `client/public/sw.js` |
| API (`server/`, Express) | **Option A: Google Cloud Run (`asia-south1`, Mumbai)** *(best India speed + auto load balancing + monitoring)*<br>**Option B: Render Starter (`singapore`)** *(simplest 1-click flat rate)* | `server/Dockerfile`<br>`render.yaml` |
| Database | **MongoDB Atlas** — **AWS Mumbai (`ap-south-1`)** | — |
| Images | **Cloudinary** (`f_auto,q_auto:eco`) + bundled `-480.webp` local catalog images | — |
| Email | **Brevo HTTPS API** | `BREVO_API_KEY` |
| Payments | **Razorpay** (Checkout + Server Webhook + Mobile Redirect Callback) | `/api/payment/razorpay/webhook` |

---

## 0. Before You Deploy

- [ ] **Back up MongoDB** before pointing production traffic at a database. On boot, `server/utils/startupMigrations.js` runs idempotent data safety checks.
- [ ] **Generate a fresh `JWT_SECRET`** (32+ random characters, e.g. `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`). Never reuse a local or git-history secret.
- [ ] **Use a custom domain** (`www.extractmenswear.com` → Vercel, `api.extractmenswear.com` → Cloud Run or Render). Keeping the API on `api.<yourdomain>` lets you switch backend providers later with a single DNS change without touching Razorpay webhooks, Google OAuth, or Vercel env vars.

---

## 1. MongoDB Atlas (Mumbai `ap-south-1`)

1. Create a cluster in **AWS / Mumbai (`ap-south-1`)** so database queries sit right next to your backend (~2–5 ms RTT).
2. Create a database user with a strong random password.
3. Under **Network Access**, allow your host's outbound access (`0.0.0.0/0` for Cloud Run/Render Starter, relying on TLS + strong DB credentials; upgrade to VPC peering / PrivateLink when scaling to Atlas M10+).
4. Copy the connection string into `MONGO_URI`.

---

## 2. Backend API — Choose Option A (Cloud Run Mumbai) or Option B (Render Starter)

### Option A (Recommended for India): Google Cloud Run (`asia-south1` — Mumbai)

Gives ~15–25 ms latency from Hyderabad, automatic Google HTTPS load balancing, horizontal autoscaling during ads/festive sales, and built-in latency/error/traffic monitoring dashboards + email alerts.

1. Install Google Cloud CLI (`gcloud`), authenticate (`gcloud auth login`), and set your project (`gcloud config set project YOUR_PROJECT_ID`).
2. **Set a monthly Billing Budget Alert** in Google Cloud Console → Billing → Budgets & alerts (e.g. ₹500 or ₹1,000) so you never get surprise charges.
3. Prepare a local `env.yaml` (never commit it!) containing your required production variables (`MONGO_URI`, `JWT_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `CLIENT_URL`, etc. — see Section 6) so the server passes its startup checks on the very first revision.
4. Deploy straight from `server/` using the production `server/Dockerfile` *(bump `--memory 1Gi` if admins upload large product videos, since Cloud Run `/tmp` uses in-memory `tmpfs`)*:

   **For ₹0/month free-tier start** *(scales to zero when idle; ~1.5–3s wake-up; checkout automatically reclaims expired stock & awaits Brevo email cleanly)*:
   ```bash
   gcloud run deploy extract-menswear-api \
     --source ./server \
     --region asia-south1 \
     --allow-unauthenticated \
     --min-instances 0 \
     --max-instances 5 \
     --concurrency 40 \
     --memory 512Mi \
     --cpu 1 \
     --timeout 60 \
     --env-vars-file env.yaml
   ```

   **For zero cold starts / 24×7 always-on UX** *(once live orders start flowing; ~₹500–₹1,200/month, covered by Google Cloud's $300 90-day trial credit initially)*:
   ```bash
   gcloud run deploy extract-menswear-api \
     --source ./server \
     --region asia-south1 \
     --allow-unauthenticated \
     --min-instances 1 \
     --max-instances 5 \
     --no-cpu-throttling \
     --concurrency 40 \
     --memory 512Mi \
     --cpu 1 \
     --timeout 60 \
     --env-vars-file env.yaml
   ```

   *(Alternatively, configure secrets in Cloud Run Console → **Edit & deploy new revision → Variables & Secrets** using Google Secret Manager.)*
5. Configure the **Startup probe** to HTTP GET `/api/health` (returns `200` only after MongoDB connects and migrations finish). Do **not** attach `/api/health` to the **Liveness probe**, so transient MongoDB Atlas primary elections let Mongoose reconnect cleanly instead of restarting containers.
6. *(Optional, for `min-instances=0`)*: Create a free **Cloud Scheduler** job every 15 minutes sending `POST https://api.extractmenswear.com/api/internal/expire-orders` with header `Authorization: Bearer <CRON_SECRET>` (must match `CRON_SECRET` env var, ≥ 24 chars). Even without this job, checkout automatically sweeps expired reservations before checking stock.
7. Map your custom domain `api.extractmenswear.com` in Cloud Run → **Integrations / Domain mappings** (automatic SSL certificate).

### Option B (Simplest Flat Rate): Render Starter (`render.yaml`)

1. Render Dashboard → **New → Blueprint** → connect this GitHub repo (`render.yaml` is pre-configured with Node 22, Singapore region, `plan: starter` at $7/mo flat, `/api/health`, `TZ=Asia/Kolkata`, and `autoDeployTrigger: checksPass`).
2. Fill in all `sync: false` environment variables (Section 6).
3. **Do not downgrade to Render Free** for a live shop — Render Free sleeps after 15 idle minutes with ~50–60s wake-up delays that break checkout and Razorpay webhooks.

Verify either host by opening `https://api.extractmenswear.com/api/health` → `{"status":"ok","db":"connected"}`.

---

## 3. Storefront on Vercel (`client/`)

1. Vercel → **Add New Project** → import this repo → set **Root Directory = `client`** (Vite auto-detected: build `npm run build`, output `dist`).
2. Set build-time environment variables (redeploy after changing any `VITE_*` value):

   | Variable | Value |
   |---|---|
   | `VITE_API_URL` | `https://api.extractmenswear.com/api` |
   | `VITE_RAZORPAY_KEY_ID` | Razorpay public key (`rzp_live_…`) |
   | `VITE_GOOGLE_CLIENT_ID` | Google OAuth Client ID |
   | `VITE_ADMIN_PATH` | Your private admin URL segment |
   | `VITE_API_CLIENT_KEY` | Optional shared header key (only if `API_CLIENT_KEY` is set on the server) |

3. `client/vercel.json` handles SPA rewrites (excluding `/assets/*`, `/images/*`, `/robots.txt`, `/sitemap.xml`, `/sw.js`, `/manifest.webmanifest`), immutable asset caching, `no-cache` on `/sw.js` and `/index.html`, and strict security headers. It also serves `/sitemap.xml` from `https://api.extractmenswear.com/sitemap.xml`, which lists every product; change that address there if your API lives elsewhere.
4. Set the backend's `CLIENT_URL` to your exact storefront origin (e.g. `https://www.extractmenswear.com`), and add any apex/secondary origin to `CORS_ORIGINS` (e.g. `https://extractmenswear.com`).

---

## 4. Razorpay (Live Payments & Webhooks)

1. Complete Razorpay KYC, switch to **Live Mode**, and verify your website compliance pages are live:
   - `/terms` (Terms of Use)
   - `/privacy` (Privacy Policy)
   - `/shipping` (Shipping Policy)
   - `/returns` (Returns & Refunds Policy)
   - `/contact` (Contact Us)
2. Enable **Automatic Payment Capture** (Settings → Payment Capture).
3. Add a **Webhook** (Settings → Webhooks → Add):
   - **URL:** `https://api.extractmenswear.com/api/payment/razorpay/webhook`
   - **Secret:** strong random string matching `RAZORPAY_WEBHOOK_SECRET`
   - **Events:** `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`, `refund.failed`

---

## 5. Email (Brevo) & Google Sign-In

- **Brevo:** Verify your sending domain (**DKIM + SPF + DMARC**), set `BREVO_API_KEY`, `EMAIL_FROM=orders@extractmenswear.com`, `EMAIL_REPLY_TO=support@extractmenswear.com`, and `ADMIN_NOTIFY_EMAIL`. Never send from `@gmail.com`.
- **Google OAuth:** In Google Cloud Console → Credentials → your OAuth Web Client, add `https://www.extractmenswear.com` (and apex domain if used) to **Authorized JavaScript origins**. Use the exact same Client ID in `GOOGLE_CLIENT_ID` (server) and `VITE_GOOGLE_CLIENT_ID` (Vercel).

---

## 6. Backend Environment Variables Reference

| Variable | Required | Notes |
|---|---|---|
| `NODE_ENV` | Yes | `production` |
| `TZ` | Yes | `Asia/Kolkata` (IST invoice dates & sequential numbers) |
| `MONGO_URI` | Yes | MongoDB Atlas connection string (Mumbai `ap-south-1`) |
| `JWT_SECRET` | Yes | Fresh random string ≥ 32 chars |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Yes | Live keys |
| `RAZORPAY_WEBHOOK_SECRET` | Yes | Matches Razorpay Dashboard webhook secret |
| `CLIENT_URL` | Yes | Primary storefront origin (`https://www.extractmenswear.com`) |
| `CORS_ORIGINS` | Optional | Extra allowed storefront origins, comma-separated |
| `API_CLIENT_KEY` | Optional | Extra shared header key (must match `VITE_API_CLIENT_KEY`) |
| `CRON_SECRET` | Optional | ≥ 24 chars secret to enable `POST /api/internal/expire-orders` |
| `MONGO_MAX_POOL_SIZE` | Optional | Defaults to `10` (safe for Atlas M0 + Cloud Run autoscaling) |
| `TRUST_PROXY_HOPS` | Optional | `1` on Cloud Run and Render |
| `GOOGLE_CLIENT_ID` | For Google login | Same as `VITE_GOOGLE_CLIENT_ID` |
| `CLOUDINARY_CLOUD_NAME` / `_API_KEY` / `_API_SECRET` | For uploads | Product & review image uploads |
| `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME`, `EMAIL_REPLY_TO` | For email | Transactional OTP, invoice PDF, shipping & refund emails |
| `ADMIN_NOTIFY_EMAIL` | Optional | Defaults to `EMAIL_REPLY_TO` |

---

## 7. Pre-Launch Manual Testing Checklist

Run through this checklist on both **desktop** and **mobile (iPhone + Android)** before going live:

- [ ] **Health & SEO:**
  - `GET /api/health` returns `{"status":"ok","db":"connected"}`.
  - `GET /robots.txt` and `GET /sitemap.xml` (storefront + API live product sitemap) load cleanly.
  - Refreshing deep links (`/shirts`, `/trousers`, `/product/<id>`, `/terms`, `/privacy`) works with zero 404s.
- [ ] **Browsing & Filters:**
  - Home Image Wall alternates shirts/trousers with no prices shown; tapping any card opens the product.
  - Product cards show hover quick-size bar on desktop and interactive color swatches below every card.
  - Mobile navbar drawer opens cleanly with text-only navigation (no heavy image grid) and Sign in / Account access.
  - Filtering on desktop keeps sidebar scroll fixed while centering onto the grid; mobile bottom sheet closes and focuses products.
- [ ] **Product Page & Account:**
  - Color variant switcher, category-specific Size Guide link (`?tab=shirts` / `?tab=trousers`), Fabric/Care details, and Recently Viewed rail all work.
  - Email OTP signup, Google Sign-In, password reset, Profile updates, and adding/editing/deleting addresses all succeed.
- [ ] **Booking & Payments (Razorpay Test Mode first):**
  - Guest cart merges into account on sign-in; coupon applies and recalculates if bag changes.
  - Complete a test order → confirmation page renders GST receipt, PDF invoice downloads cleanly (including on iOS Safari), confirmation email arrives with PDF attached, and size stock decrements.
  - Cancel a paid order from `/orders` → stock returns and Razorpay test refund succeeds.
  - Close Razorpay checkout without paying → reserved stock releases cleanly.
- [ ] **Slow Network & Offline (Chrome DevTools → Network → Slow 3G / Offline):**
  - Load Home + Shirts on Slow 3G → images serve lightweight WebP / `q_auto:eco`, animations stay calm, and checkout shows step-by-step progress (`Reserving your pieces… → Opening Razorpay… → Confirming your order…`).
  - Toggle **Offline** → top offline banner appears, previously visited pages & catalog still browse, Pay button disables with `Reconnect to pay`, and toggling back **Online** shows `Back online` and automatically re-syncs cart/wishlist.
- [ ] **Admin Panel:**
  - Only admin users see Admin Dashboard (non-admins get a normal 404).
  - Create/edit product, publish & preview Offer Pop-up (center + top modes), ship/deliver/cancel/RTO/return-approve/close-return orders, and confirm refund actions.
