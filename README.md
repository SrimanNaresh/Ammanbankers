# Amman Bankers

React PWA (Vite) frontend + Node.js/Express API on MS SQL (`T_AmmanBankers` @ 147.93.155.21).

Live: https://ammanbankers.thangaminfotech.com  (server 156.67.104.242, systemd `ammanbankers`, 127.0.0.1:5220, `/opt/projects/ammanbankers`)

## Layout
- `backend/` – Express API (`/api/auth/login`, `/api/auth/me`, `/api/dashboard/summary`, `/api/health`); also serves `frontend/dist`
- `frontend/` – React app: Login page, Dashboard; PWA (manifest, service worker, install + update prompts)
- `database/schema.sql` – tables Users, Customers, Loans, Payments (idempotent)
- `deploy/deploy.py` – paramiko deploy script

## Run locally
```
cd backend && npm install && npm run db:init   # creates tables + admin user (prints the password once)
npm start                                      # http://127.0.0.1:5220
cd ../frontend && npm install && npm run dev   # http://localhost:5173 (proxies /api to 5220)
```

## Deploy
```
cd frontend && npm run build
cd .. && $env:SSH_PASSWORD='...'; python deploy/deploy.py --yes
```
The server's `backend/.env` is written on the first deploy and kept afterwards.
App icons: edit `frontend/public/favicon.svg`, then `npm run icons`.
