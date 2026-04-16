# NGO Connect (MVP)

Professional networking and coordination platform for NGOs and volunteers with trust-first workflows:
NGO verification, campaign management, volunteer applications/selection/participation, and verifiable certificates.

## Tech Stack
- Frontend: Next.js (App Router) + Tailwind
- Backend: Node.js (Express) + TypeScript + Prisma (PostgreSQL)
- Auth: Email/password + Google OAuth (Passport) with JWT stored in `httpOnly` secure cookies

## Folder Structure
### Backend (`backend/`)
- `src/api/`
  - `routes/auth.ts`
  - `routes/ngos.ts` (NGO profile + documents)
  - `routes/campaigns.ts`
  - `routes/volunteers.ts`
  - `routes/certificates.ts`
  - `routes/recommendations.ts`
  - `routes/feed.ts`
  - `routes/admin.ts` (NGO verification moderation)
- `src/middleware/`
  - `authJwt.ts` (access + refresh cookie JWT auth)
  - `rbac.ts` (role-based access control)
  - `errorHandler.ts`, `notFoundHandler.ts`
- `src/services/`
  - `tokenService.ts` (JWT signing/verification)
  - `googleOAuth.ts` (Passport Google strategy)
- `src/utils/`
  - `matchingScore.ts` (explainable scoring)
  - `transparencyScore.ts` (NGO trust score)
- `prisma/schema.prisma` (database schema)
- `prisma/seed.ts` (Demo Mode data seeding)

### Frontend (`frontend/`)
- `app/` (routes)
  - `(auth)/login`, `(auth)/register/*`
  - `(dashboard)/ngo/dashboard`, `(dashboard)/volunteer/dashboard`
  - `feed`
  - `campaigns/[id]`
  - `ngos/[id]`
  - `certificates`, `certificates/[certificateUniqueId]/verify`
- `components/`
  - `NavBar.tsx`, `RequireAuth.tsx`
- `lib/`
  - `apiClient.ts`, `auth.ts`

## Database Schema (Prisma models)
Key models:
- `User` (role + status, password hash for email/password)
- `NgoProfile` + `NgoDocument` + `FocusArea` + `NgoFocusArea` (verification & trust)
- `VolunteerProfile` + `Skill` + `Interest` + `UserSkill` + `UserInterest`
- `Campaign` + `CampaignRequiredSkill`
- `CampaignApplication` + `Participation`
- `Certificate` (unique ID + verifiable payload hash + HMAC signature + stored PDF URL)
- `AdminActionLog`

See: `backend/prisma/schema.prisma`

## REST API Endpoints (implemented in this MVP)
### Auth
- `GET  /api/auth/me`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `POST /api/auth/register/ngo`
- `POST /api/auth/register/volunteer`
- `GET  /api/auth/google/start?role=NGO|VOLUNTEER`
- `GET  /api/auth/google/callback`

### NGO
- `GET  /api/ngo/me` (NGO only)
- `PUT  /api/ngo/me` (NGO only)
- `POST /api/ngo/me/documents` (multipart `file`, optional `type`) (NGO only)
- `GET  /api/ngo/:id` (public, verified NGOs only)

### Admin (Trust/Safety)
- `GET  /api/admin/ngo/verifications` (ADMIN only; pending NGOs)
- `POST /api/admin/ngo/verifications/:id/approve` (ADMIN only)
- `POST /api/admin/ngo/verifications/:id/reject` (ADMIN only)

### Campaigns / Applications / Participation
- `POST /api/campaigns` (NGO only)
- `GET  /api/campaigns` (public discovery; published campaigns)
- `GET  /api/campaigns/:id` (public; published campaigns)
- `PUT  /api/campaigns/:id` (NGO only)
- `DELETE /api/campaigns/:id` (NGO only; soft close)
- `POST /api/campaigns/:id/applications` (Volunteer only)
- `GET  /api/campaigns/:id/applicants` (NGO only)
- `POST /api/campaigns/:id/select` (NGO selects applicant; creates participation row)
- `POST /api/campaigns/:id/participation` (NGO updates attendance/contribution)

### Volunteer
- `GET /api/volunteer/me`
- `GET /api/volunteer/certificates`

### Certificates (Verifiable)
- `POST /api/certificates/issue` (NGO only; requires selected + completed participation)
- `GET  /api/certificates/:certificateUniqueId` (public metadata)
- `GET  /api/certificates/:certificateUniqueId/download` (public PDF)
- `POST /api/certificates/:certificateUniqueId/verify` (public verification)

### Matching / Discovery
- `GET /api/recommendations/campaigns` (Volunteer only)
- `GET /api/recommendations/ngos` (Volunteer only)
- `GET /api/feed?tab=campaigns|news|ngos` (JWT required)

## Key UI Pages (routes)
Auth:
- `/login`
- `/register`
- `/register/ngo`
- `/register/volunteer`

Discovery:
- `/feed?tab=campaigns|news|ngos`

Dashboards:
- `/ngo/dashboard`
- `/volunteer/dashboard`

Campaign / NGO:
- `/campaigns/[id]`
- `/ngos/[id]`

Certificates:
- `/certificates`
- `/certificates/[certificateUniqueId]/verify`

## Demo Mode Seed Data
- Seeding script: `backend/prisma/seed.ts`
- Runner: `backend/scripts/run-seed.ps1`
- Demo Mode labeling: core seed rows set `isDemoMode=true`

## Local Run Instructions (Windows / PowerShell)
1. **Prereqs**
   - Node.js
   - PostgreSQL (must be reachable from your machine)
2. **Backend setup**
   - `cd backend`
   - Copy env template: `copy .env.example .env`
   - Install deps (if needed): `npm i`
   - Create schema:
     - `npx prisma migrate dev --name init`
   - Seed demo data:
     - `.\scripts\run-seed.ps1`
   - Start backend:
     - `npm run dev`
3. **Frontend setup**
   - `cd frontend`
   - Copy env template: `copy .env.example .env.local`
   - Start frontend:
     - `npm run dev`
4. **Quick seeded logins**
   - Admin: `admin@demo.ngoapp.local` / `DemoPass!123`
   - NGO: `ngo1@demo.ngoapp.local` / `DemoPass!123`
   - Volunteer: `vol1@demo.ngoapp.local` / `DemoPass!123`

## MVP Smoke Tests (manual)
1. Login as volunteer (`vol1@...`) → verify `/volunteer/dashboard` loads and shows:
   - skills/interests
   - recommended campaigns
2. Login as NGO (`ngo1@...`) → verify `/ngo/dashboard` loads:
   - verification status + transparency score
   - document upload UI works (POSTs to `/api/ngo/me/documents`)
3. Open `/campaigns/[id]`:
   - As volunteer: click “Apply”
   - As NGO: view applicants and click “Select”
4. Certificates verification flow:
   - If you issue a certificate via `POST /api/certificates/issue`, confirm:
     - `/certificates/[id]/verify` shows `valid: true`
     - download endpoint returns a PDF

## Notes / MVP Scope Limits
- Chat, group chat, NGO-to-NGO collaboration, micro-volunteering, gamification levels/badges, and content publishing are not implemented in this MVP iteration.
- Feed requires an authenticated session (`JWT cookies`).

