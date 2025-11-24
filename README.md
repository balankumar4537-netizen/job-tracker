# Job Application Tracker (Node.js + Firestore)

Simple job application tracker with Node.js/Express backend and Google Firestore.

## Features
- Sign up / login (email + password)
- Create / list / update / delete your job applications
- Passwords hashed with bcrypt, JWT-based auth
- Firestore used for cloud storage (via Firebase Admin SDK)

## Setup - Local
1. `git clone <repo>`
2. `cd job-app-tracker`
3. `npm install`
4. Create Firebase project and download service account JSON:
   - Firebase Console → Project Settings → Service Accounts → Generate new private key
   - Save it as `serviceAccountKey.json` in project root OR point to it using `FIREBASE_SERVICE_ACCOUNT_PATH` in `.env`.
5. Copy `.env.example` → `.env` and set values (`JWT_SECRET`, `FIREBASE_PROJECT_ID`).
6. `npm run dev` (or `npm start`)
7. Open `http://localhost:4000`

## Deployment
- Use a host that can securely store and provide the service account JSON (Render, Heroku, Google App Engine).
- Recommended: store service account JSON in a secret and write it to disk in a startup script.
- Set environment variables on the host: `JWT_SECRET`, `FIREBASE_SERVICE_ACCOUNT_PATH`, `FIREBASE_PROJECT_ID`.

## Security notes
- **Do not commit** `serviceAccountKey.json` to source control.
- Use a service account with least privilege: grant only Firestore access needed (restrict other permissions).
- Use HTTPS in production and rotate JWT secret regularly.

## Project Structure
