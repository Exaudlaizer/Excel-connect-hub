const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID, createHash } = require("node:crypto");
const app = require("../app");
const { sequelize } = require("../src/config/db");
const { User, PasswordResetToken } = require("../src/models");

test("registration, image upload and password recovery", async (t) => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const email = `smoke-${randomUUID()}@example.com`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    try { await User.destroy({ where: { email } }); }
    finally { await sequelize.close(); }
  });
  const post = (path, body) => fetch(base + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
  });
  const signup = await post("/auth/register", { name: "Test student", email, password: randomUUID() });
  assert.equal(signup.status, 201);
  const { token, user } = await signup.json();
  const headers = { authorization: `Bearer ${token}` };
  assert.equal((await fetch(base + "/auth/me", { headers })).status, 200);
  const form = new FormData();
  form.append("file", new Blob(["plain text"], { type: "image/png" }), "picture.png");
  assert.equal((await fetch(base + "/uploads", { method: "POST", headers, body: form })).status, 400);
  const reset = randomUUID();
  await PasswordResetToken.create({ userId: user.id, tokenHash: createHash("sha256").update(reset).digest("hex"), expiresAt: new Date(Date.now() + 60000) });
  const password = randomUUID();
  assert.equal((await post("/auth/reset-password", { token: reset, password })).status, 200);
  assert.equal((await fetch(base + "/auth/me", { headers })).status, 401);
  assert.equal((await post("/auth/login", { email, password })).status, 200);
});
