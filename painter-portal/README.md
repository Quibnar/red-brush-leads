# Red Brush Painter Portal (redbrushleads.com)

Static site (no build step) on Firebase Hosting site `red-brush-portal`, same Firebase project (`red-brush`) and Auth user pool as the admin dashboard.

- `index.html` public landing for painters · `login.html` sign in / create account / verify email
- `apply.html` 6-step application (autosaves via `painterSaveApplication`) · `dashboard.html` status + account
- Roles are custom claims set only by Cloud Functions (`functions/src/roles.ts`): `role: 'admin'` (+ legacy `admin: true`) or `role: 'painter'` + `painterId`.
- Painters never write Firestore directly. Callables in `functions/src/portal.ts`: `painterRegister`, `painterSaveApplication`, `adminReviewApplication`.
- Uploads: `painters/{painterId}/documents/*` (create-only, private) and `painters/{painterId}/portfolio/*`.
- Local dev: serving on localhost auto-connects to the Emulator Suite (see `js/firebase.js`).
- Deploy everything: `.\deploy-portal.ps1`
