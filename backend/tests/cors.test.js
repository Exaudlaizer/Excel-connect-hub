// A request from an origin that is not on the allow-list must be refused the
// standard way (no CORS headers; the browser blocks it), NOT answered with a 500.
// A 500 here is reported as a server fault: it raises the operator alert and a
// Sentry event for every stray Origin header, and a mistyped CLIENT_ORIGIN on a
// new deployment would look like the API was broken instead of misconfigured.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./helpers");

const ALLOWED = "http://localhost:3000"; // helpers.js sets CLIENT_ORIGIN
const FOREIGN = "https://evil.example";

describe("CORS allow-list", () => {
  it("answers a preflight from a foreign origin without a 5xx and without allowing it", async () => {
    const { request, app } = load();
    const res = await request(app)
      .options("/api/auth/login")
      .set("Origin", FOREIGN)
      .set("Access-Control-Request-Method", "POST");
    assert.ok(res.status < 500, `preflight returned ${res.status}`);
    assert.equal(res.headers["access-control-allow-origin"], undefined);
  });

  it("answers an ordinary request from a foreign origin without a 5xx and without allowing it", async () => {
    const { request, app } = load();
    const res = await request(app).get("/health").set("Origin", FOREIGN);
    assert.equal(res.status, 200);
    assert.equal(res.headers["access-control-allow-origin"], undefined);
  });

  it("still allows the configured origin and exposes the renewal headers", async () => {
    const { request, app } = load();
    const res = await request(app).get("/health").set("Origin", ALLOWED);
    assert.equal(res.headers["access-control-allow-origin"], ALLOWED);
    assert.match(res.headers["access-control-expose-headers"] || "", /X-Renewed-Token/i);
  });
});
