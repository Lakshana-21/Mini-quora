const express = require("express");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const envFile = path.join(__dirname, ".env");
if (fs.existsSync(envFile) && process.loadEnvFile) process.loadEnvFile(envFile);

const app = express();
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "store.json");
const IS_PRODUCTION = process.env.NODE_ENV === "production";

if (IS_PRODUCTION && !process.env.SESSION_SECRET) {
  throw new Error("SESSION_SECRET must be set in production.");
}
fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, JSON.stringify({ users: [], questions: [] }, null, 2));

function readStore() {
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return { users: Array.isArray(data.users) ? data.users : [], questions: Array.isArray(data.questions) ? data.questions : [] };
  } catch (error) {
    console.error("Could not read application data:", error.message);
    throw new Error("Application data could not be read.");
  }
}
function writeStore(store) {
  const temp = DATA_FILE + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(store, null, 2), "utf8");
  fs.renameSync(temp, DATA_FILE);
}
function makeId() { return crypto.randomBytes(12).toString("hex"); }
function findQuestion(store, id) { return store.questions.find((q) => q.id === id); }
function requireLogin(req, res, next) {
  if (!req.session.user) return res.redirect("/login");
  next();
}
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: { directives: {
    "default-src": ["'self'"],
    "style-src": ["'self'", "https://fonts.googleapis.com", "'unsafe-inline'"],
    "font-src": ["'self'", "https://fonts.gstatic.com"],
    "script-src": ["'self'"],
    "img-src": ["'self'", "data:"]
  }}
}));
app.use(express.urlencoded({ extended: false, limit: "20kb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use(session({
  store: new SQLiteStore({ db: "sessions.sqlite", dir: DATA_DIR, table: "sessions" }),
  name: "miniQuora.sid",
  secret: process.env.SESSION_SECRET || "local-development-secret-change-before-deploy-please",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: IS_PRODUCTION, maxAge: 2 * 60 * 60 * 1000 }
}));
app.use((req, res, next) => {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(32).toString("hex");
  res.locals.csrfToken = req.session.csrfToken;
  res.locals.currentUser = req.session.user || null;
  next();
});
app.use((req, res, next) => {
  if (req.method === "POST" && !safeEqual(req.body && req.body._csrf, req.session.csrfToken)) {
    return res.status(403).send("Invalid or missing form token. Refresh the page and try again.");
  }
  next();
});

let registrationQueue = Promise.resolve();\n\nconst authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: "Too many attempts. Please try again in 15 minutes."
});

app.get("/", (req, res) => {
  const questions = [...readStore().questions].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.render("index", { questions });
});

app.get("/register", (req, res) => res.render("auth", { mode: "register", error: null }));
app.post("/register", authLimiter, async (req, res, next) => {
  try {
    const username = String(req.body.username || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    if (username.length < 2 || username.length > 30 || !/^[a-zA-Z0-9_ ]+$/.test(username)) {
      return res.status(400).render("auth", { mode: "register", error: "Use a name of 2–30 letters, numbers, spaces or underscores." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 72) {
      return res.status(400).render("auth", { mode: "register", error: "Enter a valid email and a password with 8–72 characters." });
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const user = { id: makeId(), username, email, passwordHash };

    // Serialize registration writes so simultaneous requests cannot overwrite each other.
    const registration = registrationQueue.then(() => {
      const store = readStore();
      if (store.users.some((u) => u.email === email || u.username.toLowerCase() === username.toLowerCase())) {
        return false;
      }
      store.users.push(user);
      writeStore(store);
      return true;
    });
    registrationQueue = registration.catch(() => {});
    const registered = await registration;
    if (!registered) {
      return res.status(409).render("auth", { mode: "register", error: "That username or email is already registered." });
    }
    req.session.regenerate((error) => {
      if (error) return next(error);
      req.session.user = { id: user.id, username: user.username };
      req.session.csrfToken = crypto.randomBytes(32).toString("hex");
      req.session.save((saveError) => saveError ? next(saveError) : res.redirect("/"));
    });
  } catch (error) { next(error); }
});

app.get("/login", (req, res) => res.render("auth", { mode: "login", error: null }));
app.post("/login", authLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const user = readStore().users.find((u) => u.email === email);
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).render("auth", { mode: "login", error: "Email or password is incorrect." });
    }
    req.session.regenerate((error) => {
      if (error) return next(error);
      req.session.user = { id: user.id, username: user.username };
      req.session.csrfToken = crypto.randomBytes(32).toString("hex");
      req.session.save((saveError) => saveError ? next(saveError) : res.redirect("/"));
    });
  } catch (error) { next(error); }
});

app.post("/logout", requireLogin, (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie("miniQuora.sid", { httpOnly: true, sameSite: "lax", secure: IS_PRODUCTION });
    res.redirect("/");
  });
});

app.get("/ask", requireLogin, (req, res) => res.render("ask", { error: null, question: null }));
app.post("/questions", requireLogin, (req, res) => {
  const title = String(req.body.title || "").trim();
  const body = String(req.body.body || "").trim();
  if (title.length < 8 || title.length > 140 || body.length < 10 || body.length > 5000) {
    return res.status(400).render("ask", { error: "Title must be 8–140 characters and details 10–5000 characters.", question: { title, body } });
  }
  const store = readStore();
  const question = { id: makeId(), title, body, authorId: req.session.user.id, author: req.session.user.username, createdAt: new Date().toISOString(), answers: [] };
  store.questions.push(question);
  writeStore(store);
  res.redirect("/questions/" + question.id);
});

app.get("/questions/:id", (req, res) => {
  const question = findQuestion(readStore(), req.params.id);
  if (!question) return res.status(404).render("not-found");
  res.render("question", { question, error: null });
});
app.post("/questions/:id/answers", requireLogin, (req, res) => {
  const body = String(req.body.body || "").trim();
  const store = readStore();
  const question = findQuestion(store, req.params.id);
  if (!question) return res.status(404).render("not-found");
  if (body.length < 2 || body.length > 3000) {
    return res.status(400).render("question", { question, error: "Answer must be between 2 and 3000 characters." });
  }
  question.answers.push({ id: makeId(), body, authorId: req.session.user.id, author: req.session.user.username, createdAt: new Date().toISOString() });
  writeStore(store);
  res.redirect("/questions/" + question.id);
});

app.get("/questions/:id/answers/:answerId/edit", requireLogin, (req, res) => {
  const question = findQuestion(readStore(), req.params.id);
  if (!question) return res.status(404).render("not-found");
  const answer = question.answers.find((item) => item.id === req.params.answerId);
  if (!answer) return res.status(404).render("not-found");
  if (answer.authorId !== req.session.user.id) return res.status(403).send("You can edit only your own answers.");
  res.render("edit-answer", { question, answer, error: null });
});
app.post("/questions/:id/answers/:answerId/edit", requireLogin, (req, res) => {
  const store = readStore();
  const question = findQuestion(store, req.params.id);
  if (!question) return res.status(404).render("not-found");
  const answer = question.answers.find((item) => item.id === req.params.answerId);
  if (!answer) return res.status(404).render("not-found");
  if (answer.authorId !== req.session.user.id) return res.status(403).send("You can edit only your own answers.");
  const body = String(req.body.body || "").trim();
  if (body.length < 2 || body.length > 3000) {
    return res.status(400).render("edit-answer", { question, answer: { ...answer, body }, error: "Answer must be between 2 and 3000 characters." });
  }
  answer.body = body;
  writeStore(store);
  res.redirect("/questions/" + question.id);
});
app.post("/questions/:id/answers/:answerId/delete", requireLogin, (req, res) => {
  const store = readStore();
  const question = findQuestion(store, req.params.id);
  if (!question) return res.status(404).render("not-found");
  const answer = question.answers.find((item) => item.id === req.params.answerId);
  if (!answer) return res.status(404).render("not-found");
  if (answer.authorId !== req.session.user.id) return res.status(403).send("You can delete only your own answers.");
  question.answers = question.answers.filter((item) => item.id !== answer.id);
  writeStore(store);
  res.redirect("/questions/" + question.id);
});

app.get("/questions/:id/edit", requireLogin, (req, res) => {
  const question = findQuestion(readStore(), req.params.id);
  if (!question) return res.status(404).render("not-found");
  if (question.authorId !== req.session.user.id) return res.status(403).send("You can edit only your own questions.");
  res.render("ask", { error: null, question });
});
app.post("/questions/:id/edit", requireLogin, (req, res) => {
  const store = readStore();
  const question = findQuestion(store, req.params.id);
  if (!question) return res.status(404).render("not-found");
  if (question.authorId !== req.session.user.id) return res.status(403).send("You can edit only your own questions.");
  const title = String(req.body.title || "").trim();
  const body = String(req.body.body || "").trim();
  if (title.length < 8 || title.length > 140 || body.length < 10 || body.length > 5000) {
    return res.status(400).render("ask", { error: "Title must be 8–140 characters and details 10–5000 characters.", question: { ...question, title, body } });
  }
  question.title = title;
  question.body = body;
  writeStore(store);
  res.redirect("/questions/" + question.id);
});
app.post("/questions/:id/delete", requireLogin, (req, res) => {
  const store = readStore();
  const question = findQuestion(store, req.params.id);
  if (!question) return res.status(404).render("not-found");
  if (question.authorId !== req.session.user.id) return res.status(403).send("You can delete only your own questions.");
  store.questions = store.questions.filter((q) => q.id !== question.id);
  writeStore(store);
  res.redirect("/");
});

app.use((req, res) => res.status(404).render("not-found"));
app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  res.status(500).send(IS_PRODUCTION ? "Something went wrong. Please try again." : "Server error: " + error.message);
});

if (require.main === module) {
  app.listen(PORT, () => console.log("Mini Quora running at http://localhost:" + PORT));
}
module.exports = app;