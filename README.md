# Mini Quora

A simple full-stack question-and-answer community app built with **Node.js, Express.js, EJS and CSS**.

## Features
- Register and log in with email and password
- Password hashing with bcrypt
- Session-based authentication
- View recent community questions
- Create, edit and delete your own questions
- Post answers to questions
- Responsive layout for mobile and desktop
- Input validation and ownership checks

## Requirements
- Node.js 18 or later
- npm

## Run locally
1. Clone this repository:
   `git clone https://github.com/Lakshana-21/Mini-quora.git`
2. Open the project folder:
   `cd Mini-quora`
3. Install packages:
   `npm install`
4. Start the app:
   `npm start`
5. Open `http://localhost:3000` in your browser.

For development with automatic server restart, run `npm run dev`.

## Project structure
```
Mini-quora/
├── data/
│   └── store.json
├── public/
│   └── style.css
├── views/
│   ├── partials/
│   │   ├── header.ejs
│   │   └── footer.ejs
│   ├── ask.ejs
│   ├── auth.ejs
│   ├── index.ejs
│   ├── not-found.ejs
│   └── question.ejs
├── .gitignore
├── package.json
├── README.md
└── server.js
```

## Data storage and deployment note
This learning project stores records in `data/store.json` and uses Express's in-memory session store by default. These choices are suitable for a local demonstration, not a multi-instance production deployment. Before public production use, configure a strong `SESSION_SECRET`, use a persistent session store, add a database, enable HTTPS, and add CSRF protection and rate limiting.

## Learning note
Review the source code, run the app locally, and test registration, login, asking, editing, deleting and answering before presenting or describing the project.
