# Mini Quora

A responsive question-and-answer community app built with Node.js, Express, EJS and CSS.

## Features
- Account registration and login with bcrypt password hashing
- Session-based authentication with SQLite-backed session persistence
- CSRF token validation on every POST form
- Login and registration rate limiting
- Helmet security headers and secure cookie settings in production
- Create, view, edit and delete your own questions
- Post, edit and delete your own answers
- Server-side validation, ownership checks and a friendly 404 page
- Responsive layout

## Requirements
- Node.js 18 or later
- npm

## Run locally
1. Clone: `git clone https://github.com/Lakshana-21/Mini-quora.git`
2. Enter folder: `cd Mini-quora`
3. Install: `npm install`
4. Start: `npm start`
5. Visit: `http://localhost:3000`

For automatic restart while developing: `npm run dev`.

## Environment variables
Copy `.env.example` to `.env` and set a long random `SESSION_SECRET` before deployment. Set `NODE_ENV=production` and configure HTTPS at the hosting platform. Never commit `.env`.

## Project structure
```
Mini-quora/
├── data/store.json
├── public/style.css
├── views/
│   ├── partials/header.ejs
│   ├── partials/footer.ejs
│   ├── index.ejs
│   ├── auth.ejs
│   ├── ask.ejs
│   ├── question.ejs
│   └── not-found.ejs
├── test/app.test.js
├── .env.example
├── .github/workflows/ci.yml
├── .gitignore
├── package.json
└── server.js
```

## Tests
Run `npm test`. Automated tests cover home page rendering, registration, login, question creation, answering, editing, deletion, logout, answer ownership, answer editing/deletion, CSRF rejection and 404 handling.

## Storage note
User accounts and questions are stored in a local JSON file for this learning project. Sessions are stored in SQLite. For a larger production service, move account and question records to a managed database, use a shared session store, enable backups and monitor dependency advisories.
