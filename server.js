const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, "data", "store.json");

function readStore() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch (error) {
    return { users: [], questions: [] };
  }
}
function writeStore(store) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2));
}
function makeId() {
  return require("crypto").randomBytes(8).toString("hex");
}
function requireLogin(req, res, next) {
  if (!req.session.user) return res.redirect("/login");
  next();
}
function findQuestion(store, id) {
  return store.questions.find((question) => question.id === id);
}

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.urlencoded({ extended: false, limit: "20kb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use(session({
  secret: process.env.SESSION_SECRET || "replace-this-secret-before-deployment",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", maxAge: 1000 * 60 * 60 * 2 }
}));
app.use((req, res, next) => {
  res.locals.currentUser = req.session.user || null;
  res.locals.notice = req.session.notice || null;
  delete req.session.notice;
  next();
});

app.get("/", (req, res) => {
  const store = readStore();
  const questions = [...store.questions].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.render("index", { questions });
});

app.get("/register", (req, res) => res.render("auth", { mode: "register", error: null }));
app.post("/register", async (req, res) => {
  const username = String(req.body.username || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (username.length < 2 || username.length > 30 || !/^[a-zA-Z0-9_ ]+$/.test(username)) {
    return res.status(400).render("auth", { mode: "register", error: "Use a name of 2–30 letters, numbers, spaces or underscores." });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
    return res.status(400).render("auth", { mode: "register", error: "Enter a valid email and a password with at least 8 characters." });
  }
  const store = readStore();
  if (store.users.some((user) => user.email === email || user.username.toLowerCase() === username.toLowerCase())) {
    return res.status(409).render("auth", { mode: "register", error: "That username or email is already registered." });
  }
  const user = { id: makeId(), username, email, passwordHash: await bcrypt.hash(password, 12) };
  store.users.push(user);
  writeStore(store);
  req.session.user = { id: user.id, username: user.username };
  res.redirect("/");
});

app.get("/login", (req, res) => res.render("auth", { mode: "login", error: null }));
app.post("/login", async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const store = readStore();
  const user = store.users.find((item) => item.email === email);
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).render("auth", { mode: "login", error: "Email or password is incorrect." });
  }
  req.session.user = { id: user.id, username: user.username };
  res.redirect("/");
});
app.post("/logout", (req, res) => {
  req.session.destroy(() => res.redirect("/"));
});

app.get("/ask", requireLogin, (req, res) => res.render("ask", { error: null, question: null }));
app.post("/questions", requireLogin, (req, res) => {
  const title = String(req.body.title || "").trim();
  const body = String(req.body.body || "").trim();
  if (title.length < 8 || title.length > 140 || body.length < 10 || body.length > 5000) {
    return res.status(400).render("ask", { error: "Title must be 8–140 characters and details 10–5000 characters.", question: { title, body } });
  }
  const store = readStore();
  const question = { id: makeId(), title, body, author: req.session.user.username, createdAt: new Date().toISOString(), answers: [] };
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
  question.answers.push({ id: makeId(), body, author: req.session.user.username, createdAt: new Date().toISOString() });
  writeStore(store);
  res.redirect("/questions/" + question.id);
});

app.get("/questions/:id/edit", requireLogin, (req, res) => {
  const question = findQuestion(readStore(), req.params.id);
  if (!question) return res.status(404).render("not-found");
  if (question.author !== req.session.user.username) return res.status(403).send("You can edit only your own questions.");
  res.render("ask", { error: null, question });
});
app.post("/questions/:id/edit", requireLogin, (req, res) => {
  const store = readStore();
  const question = findQuestion(store, req.params.id);
  if (!question) return res.status(404).render("not-found");
  if (question.author !== req.session.user.username) return res.status(403).send("You can edit only your own questions.");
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
  if (question.author !== req.session.user.username) return res.status(403).send("You can delete only your own questions.");
  store.questions = store.questions.filter((item) => item.id !== question.id);
  writeStore(store);
  res.redirect("/");
});

app.use((req, res) => res.status(404).render("not-found"));
app.listen(PORT, () => console.log("Mini Quora running at http://localhost:" + PORT));
