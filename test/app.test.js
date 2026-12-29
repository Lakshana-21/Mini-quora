const test = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "mini-quora-test-"));
process.env.SESSION_SECRET = "test-only-session-secret-at-least-32-characters";
process.env.DATA_DIR = tempDir;
fs.writeFileSync(path.join(tempDir, "store.json"), JSON.stringify({
  users: [],
  questions: [{
    id: "seed-1",
    title: "What is the best way to start learning web development?",
    body: "I know HTML and CSS and want to learn more.",
    authorId: "seed-admin",
    author: "Admin",
    createdAt: "2026-12-29T10:00:00.000Z",
    answers: []
  }]
}));
const app = require(path.join(__dirname, "..", "server.js"));

function csrfFrom(html) {
  const match = html.match(/name="_csrf" value="([a-f0-9]+)"/);
  assert.ok(match, "CSRF token should be present in form");
  return match[1];
}

test("home page renders seeded question", async () => {
  const res = await request(app).get("/");
  assert.equal(res.status, 200);
  assert.match(res.text, /Recent questions/);
  assert.match(res.text, /best way to start learning web development/i);
});

test("registration, question CRUD, answer, logout and login flow", async () => {
  const agent = request.agent(app);
  let res = await agent.get("/register");
  assert.equal(res.status, 200);
  let token = csrfFrom(res.text);
  res = await agent.post("/register").type("form").send({
    _csrf: token, username: "Test User", email: "test@example.com", password: "safe-password-123"
  });
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, "/");

  res = await agent.get("/ask");
  assert.equal(res.status, 200);
  token = csrfFrom(res.text);
  res = await agent.post("/questions").type("form").send({
    _csrf: token, title: "How do I learn Express?", body: "I want to build a small full stack application."
  });
  assert.equal(res.status, 302);
  const questionUrl = res.headers.location;

  res = await agent.get(questionUrl);
  assert.equal(res.status, 200);
  assert.match(res.text, /How do I learn Express\?/);
  token = csrfFrom(res.text);
  res = await agent.post(questionUrl + "/answers").type("form").send({
    _csrf: token, body: "Start with routes and middleware."
  });
  assert.equal(res.status, 302);
  res = await agent.get(questionUrl);
  assert.match(res.text, /Start with routes and middleware/);

  res = await agent.get(questionUrl + "/edit");
  assert.equal(res.status, 200);
  token = csrfFrom(res.text);
  res = await agent.post(questionUrl + "/edit").type("form").send({
    _csrf: token, title: "How do I learn Express well?", body: "I want to build a small full stack application."
  });
  assert.equal(res.status, 302);
  res = await agent.get(questionUrl);
  assert.match(res.text, /How do I learn Express well\?/);

  token = csrfFrom(res.text);
  res = await agent.post(questionUrl + "/delete").type("form").send({ _csrf: token });
  assert.equal(res.status, 302);
  res = await agent.get(questionUrl);
  assert.equal(res.status, 404);

  res = await agent.get("/");
  token = csrfFrom(res.text);
  res = await agent.post("/logout").type("form").send({ _csrf: token });
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, "/");

  res = await agent.get("/login");
  token = csrfFrom(res.text);
  res = await agent.post("/login").type("form").send({
    _csrf: token, email: "test@example.com", password: "safe-password-123"
  });
  assert.equal(res.status, 302);
  res = await agent.get("/");
  assert.match(res.text, /Hi, Test User/);
});

test("POST without CSRF token is rejected", async () => {
  const res = await request(app).post("/login").type("form").send({
    email: "missing-token@example.com", password: "password"
  });
  assert.equal(res.status, 403);
});

test("unknown route returns a rendered 404", async () => {
  const res = await request(app).get("/does-not-exist");
  assert.equal(res.status, 404);
  assert.match(res.text, /Page not found/);
});

test("answer owners can edit and delete their answers; other users cannot", async () => {
  const owner = request.agent(app);
  let res = await owner.get("/register");
  let token = csrfFrom(res.text);
  res = await owner.post("/register").type("form").send({
    _csrf: token, username: "Answer Owner", email: "owner@example.com", password: "owner-password-123"
  });
  assert.equal(res.status, 302);
  res = await owner.get("/questions/seed-1");
  token = csrfFrom(res.text);
  res = await owner.post("/questions/seed-1/answers").type("form").send({ _csrf: token, body: "Original answer text." });
  assert.equal(res.status, 302);
  res = await owner.get("/questions/seed-1");
  const match = res.text.match(/answers\/([a-f0-9]+)\/edit/);
  assert.ok(match, "owner should see answer edit link");
  const answerId = match[1];

  const other = request.agent(app);
  res = await other.get("/register");
  token = csrfFrom(res.text);
  await other.post("/register").type("form").send({
    _csrf: token, username: "Other User", email: "other@example.com", password: "other-password-123"
  });
  res = await other.get("/questions/seed-1/answers/" + answerId + "/edit");
  assert.equal(res.status, 403);

  res = await owner.get("/questions/seed-1/answers/" + answerId + "/edit");
  assert.equal(res.status, 200);
  token = csrfFrom(res.text);
  res = await owner.post("/questions/seed-1/answers/" + answerId + "/edit").type("form").send({
    _csrf: token, body: "Updated answer text."
  });
  assert.equal(res.status, 302);
  res = await owner.get("/questions/seed-1");
  assert.match(res.text, /Updated answer text/);

  token = csrfFrom(res.text);
  res = await owner.post("/questions/seed-1/answers/" + answerId + "/delete").type("form").send({ _csrf: token });
  assert.equal(res.status, 302);
  res = await owner.get("/questions/seed-1");
  assert.doesNotMatch(res.text, /Updated answer text/);
});

test("invalid registration data is rejected without creating an account", async () => {
  const agent = request.agent(app);
  let res = await agent.get("/register");
  const token = csrfFrom(res.text);
  res = await agent.post("/register").type("form").send({
    _csrf: token, username: "x", email: "not-an-email", password: "short"
  });
  assert.equal(res.status, 400);
  assert.match(res.text, /valid email|letters/i);
});

test("users cannot edit or delete questions they do not own", async () => {
  const agent = request.agent(app);
  let res = await agent.get("/register");
  const token = csrfFrom(res.text);
  res = await agent.post("/register").type("form").send({
    _csrf: token, username: "Question Guest", email: "guest@example.com", password: "guest-password-123"
  });
  assert.equal(res.status, 302);
  res = await agent.get("/questions/seed-1/edit");
  assert.equal(res.status, 403);
  res = await agent.get("/questions/seed-1");
  const csrf = csrfFrom(res.text);
  res = await agent.post("/questions/seed-1/delete").type("form").send({ _csrf: csrf });
  assert.equal(res.status, 403);
  res = await agent.get("/questions/seed-1");
  assert.equal(res.status, 200);
});

test("invalid question and answer content is rejected", async () => {
  const agent = request.agent(app);
  let res = await agent.get("/register");
  let token = csrfFrom(res.text);
  res = await agent.post("/register").type("form").send({
    _csrf: token, username: "Validation User", email: "validation@example.com", password: "validation-password-123"
  });
  assert.equal(res.status, 302);

  res = await agent.get("/ask");
  token = csrfFrom(res.text);
  res = await agent.post("/questions").type("form").send({ _csrf: token, title: "short", body: "tiny" });
  assert.equal(res.status, 400);

  res = await agent.get("/questions/seed-1");
  token = csrfFrom(res.text);
  res = await agent.post("/questions/seed-1/answers").type("form").send({ _csrf: token, body: "x" });
  assert.equal(res.status, 400);
});
