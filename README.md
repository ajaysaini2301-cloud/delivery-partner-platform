# Delivery Partner Platform

Web platform connecting Customers who need an item picked up and delivered with nearby, admin-approved Delivery Partners.

- **Backend:** Flask + PostgreSQL (raw SQL, psycopg2, manual migrations) in `backend/`
- **Frontend:** React + TypeScript + Vite + Tailwind in `frontend/`
- **Docs:** product rules, architecture and roadmap in `docs/delivery_partner_platform_docs/delivery_partner_platform_docs/`

## What works today
Registration with email/mobile OTP, role switching, Partner profile + KYC onboarding, Admin review console, Partner availability and location, delivery requests with selected/open matching, atomic first-acceptance-wins, fixed/negotiable pricing with mutual confirmation, in-app chat and notifications, code-verified pickup and delivery. Payments, commission and disputes are intentionally not implemented (see `09-open-decisions.md`).

## Local development
```powershell
# backend (configure backend/.env from backend/.env.example first)
cd backend; .\.venv\Scripts\python.exe run.py
# frontend
cd frontend; npm.cmd run dev
# tests
cd backend; python -m pytest -q          # set TEST_DATABASE_URL to a *_test database for integration tests
cd frontend; npm.cmd run build
```
Create the first Admin with `backend/create_admin.py` (interactive; there is no public Admin signup).

## Deployment
`docker-compose.yml` builds a production-like stack (PostgreSQL, waitress-served API, Nginx serving the SPA and proxying `/api`). Copy `infrastructure/compose.env.example` to `.env`, set `SECRET_KEY` and `DB_PASSWORD`, then `docker compose up --build`. Terminate TLS in front of Nginx: session cookies are `Secure` outside development. Probes: `GET /api/health` (liveness), `GET /api/health/ready` (database). Existing databases are upgraded by applying new `backend/migrations/NNN_*.sql` files in order (see `backend/migrations/README.md`). Uploaded KYC files live in the `uploads` volume; back it up together with the database.

CI (`.github/workflows/ci.yml`) runs the backend suite against PostgreSQL and the frontend build.
