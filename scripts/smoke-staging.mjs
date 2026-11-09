#!/usr/bin/env node
/**
 * Smoke test for a DEPLOYED environment (staging). No dependencies, Node 18+.
 *
 *   API_URL=https://<api>.onrender.com/api \
 *   SITE_URL=https://<site>.vercel.app \
 *   STAGING_ADMIN_EMAIL=... STAGING_ADMIN_PASSWORD=... \
 *   [SUPABASE_URL=https://<ref>.supabase.co SUPABASE_PUBLISHABLE_KEY=sb_publishable_...] \
 *   [EXPECT_STORAGE=supabase|local] \
 *   node scripts/smoke-staging.mjs
 *
 * It proves the things local tests cannot: the database is reachable over the
 * real network, CORS lets the real site in (and nothing else), the site's
 * security headers survived the build, image storage really works on the real
 * project, row-level security really closes Supabase's public REST door, and the
 * login throttle bites.
 *
 * Use a THROWAWAY staging admin whose password you rotate afterwards. The password
 * is read from the environment, never printed, and sent only to API_URL.
 *
 * Side effects: uploads one 1x1 PNG and deletes it again; makes six failed login
 * attempts for a made-up address (this uses part of the per-IP login allowance
 * for ~15 minutes). Exits 1 if any check fails.
 */

const API_URL = (process.env.API_URL || "").replace(/\/+$/, "");
const SITE_URL = (process.env.SITE_URL || "").replace(/\/+$/, "");
const ADMIN_EMAIL = process.env.STAGING_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.STAGING_ADMIN_PASSWORD;
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const EXPECT_STORAGE = process.env.EXPECT_STORAGE || "";

if (!API_URL || !SITE_URL) {
  console.error("Set API_URL (ending in /api) and SITE_URL. See the header of this file.");
  process.exit(2);
}

const apiOrigin = new URL(API_URL).origin;
const results = [];
const record = (status, name, detail = "") => {
  results.push({ status, name, detail });
  const icon = status === "pass" ? "PASS" : status === "skip" ? "SKIP" : "FAIL";
  console.log(`${icon}  ${name}${detail ? `  -  ${detail}` : ""}`);
};

async function check(name, fn) {
  try {
    const detail = await fn();
    record("pass", name, detail || "");
  } catch (error) {
    record("fail", name, error.message);
  }
}
const skip = (name, why) => record("skip", name, why);
const must = (condition, message) => {
  if (!condition) throw new Error(message);
};

const timed = async (url, options = {}) => {
  const started = Date.now();
  const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(90_000), ...options });
  return { response, ms: Date.now() - started };
};
const json = async (response) => response.json().catch(() => ({}));

// A 1x1 PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

console.log(`API  ${API_URL}\nSITE ${SITE_URL}\n`);

// ---------------------------------------------------------------- 1. liveness
let coldStartMs = 0;
await check("API answers /health (first request also measures a cold start)", async () => {
  const { response, ms } = await timed(`${apiOrigin}/health`);
  coldStartMs = ms;
  must(response.status === 200, `status ${response.status}`);
  return `${ms} ms${ms > 15_000 ? " (the service was asleep and woke up; expected on Render's free plan)" : ""}`;
});

await check("Database is reachable (/health/ready is 200)", async () => {
  const { response } = await timed(`${apiOrigin}/health/ready`);
  must(response.status === 200, `status ${response.status}: the API cannot reach its database`);
});

await check("Every API response carries a request id", async () => {
  const { response } = await timed(`${apiOrigin}/health`);
  must(response.headers.get("x-request-id"), "no X-Request-Id header");
});

// ---------------------------------------------------------------------- 2. CORS
await check("CORS: the real site origin is allowed to call the API", async () => {
  const { response } = await timed(`${API_URL}/auth/login`, {
    method: "OPTIONS",
    headers: { Origin: SITE_URL, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type,authorization" }
  });
  const allowed = response.headers.get("access-control-allow-origin");
  must(allowed === SITE_URL, `Access-Control-Allow-Origin was "${allowed}", expected "${SITE_URL}" (check CLIENT_ORIGIN on the API: exact origin, no trailing slash)`);
});

await check("CORS: a foreign origin is NOT allowed", async () => {
  const { response } = await timed(`${API_URL}/auth/login`, {
    method: "OPTIONS",
    headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" }
  });
  const allowed = response.headers.get("access-control-allow-origin");
  must(allowed !== "https://evil.example" && allowed !== "*", `a foreign origin was allowed: "${allowed}"`);
});

await check("CORS: browsers may read X-Renewed-Token and X-Request-Id", async () => {
  const { response } = await timed(`${apiOrigin}/health`, { headers: { Origin: SITE_URL } });
  const exposed = (response.headers.get("access-control-expose-headers") || "").toLowerCase();
  must(exposed.includes("x-renewed-token"), `expose list is "${exposed}"`);
});

// ------------------------------------------------------------- 3. site headers
await check("Site sends its security headers and a CSP that names the API", async () => {
  const { response } = await timed(`${SITE_URL}/login`);
  must(response.status === 200, `site /login returned ${response.status}`);
  const h = response.headers;
  const csp = h.get("content-security-policy") || "";
  must(csp.includes("default-src 'self'"), "no Content-Security-Policy");
  must(csp.includes("frame-ancestors 'none'"), "CSP lacks frame-ancestors 'none'");
  must(csp.includes(apiOrigin), `CSP connect-src does not include ${apiOrigin}: NEXT_PUBLIC_API_URL was not set (or was different) when the site was built; set it and redeploy`);
  must(h.get("x-content-type-options") === "nosniff", "missing X-Content-Type-Options");
  must(h.get("x-frame-options") === "DENY", "missing X-Frame-Options");
  must(!h.get("x-powered-by"), "X-Powered-By is exposed");
});

// ------------------------------------------------- 4. admin login + image store
let token = "";
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  skip("Admin login", "set STAGING_ADMIN_EMAIL and STAGING_ADMIN_PASSWORD (a throwaway staging admin)");
  skip("Admin can read the audit log", "needs admin login");
  skip("Image upload, public fetch and delete", "needs admin login");
} else {
  await check("Admin can sign in", async () => {
    const { response } = await timed(`${API_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: SITE_URL },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD })
    });
    const body = await json(response);
    must(response.status === 200 && body.token, `login returned ${response.status}${body.message ? `: ${body.message}` : ""}`);
    token = body.token;
    must(body.user?.role === "admin", `account role is "${body.user?.role}", not admin`);
    return body.user?.emailVerified ? "email verified" : "WARNING: the admin's email is not verified yet (publishing and uploads will be refused until it is)";
  });

  if (token) {
    const auth = { Authorization: `Bearer ${token}` };

    await check("Admin can read the audit log", async () => {
      const { response } = await timed(`${API_URL}/admin/audit`, { headers: auth });
      must(response.status === 200, `status ${response.status}`);
    });

    await check("Image upload, public fetch and delete (proves the storage driver on the real project)", async () => {
      const form = new FormData();
      form.append("file", new Blob([PNG], { type: "image/png" }), "smoke.png");
      const up = await timed(`${API_URL}/uploads`, { method: "POST", headers: auth, body: form });
      const body = await json(up.response);
      must(
        up.response.status !== 403 || body.code !== "EMAIL_NOT_VERIFIED",
        "the admin's email is not verified yet. Sign in to the site, open Settings > Verification and enter the code (with no email sender, it is printed in the API's logs), then run again"
      );
      must(up.response.status === 201, `upload returned ${up.response.status}${body.message ? `: ${body.message}` : ""}`);
      const url = body.url;
      must(url, "no url in the upload response");
      if (EXPECT_STORAGE === "supabase") {
        must(SUPABASE_URL ? url.startsWith(SUPABASE_URL) : /supabase\.co/.test(url), `expected a Supabase URL, got ${url}`);
      }
      if (EXPECT_STORAGE === "local") must(!/supabase\.co/.test(url), `expected local storage, got ${url}`);

      const got = await timed(url);
      must(got.response.status === 200, `public fetch returned ${got.response.status} for ${url}`);
      must((got.response.headers.get("content-type") || "").startsWith("image/"), `content-type was ${got.response.headers.get("content-type")}`);

      const name = decodeURIComponent(new URL(url).pathname.split("/").pop());
      const del = await timed(`${API_URL}/uploads/${encodeURIComponent(name)}`, { method: "DELETE", headers: auth });
      must(del.response.status < 300, `delete returned ${del.response.status}`);

      const gone = await timed(url);
      must(gone.response.status !== 200, "the file is still publicly reachable after delete");
      return url.replace(/^(https?:\/\/[^/]+).*/, "$1");
    });
  }
}

// ----------------------------------------------------------------- 5. RLS door
if (!SUPABASE_URL || !SUPABASE_KEY) {
  skip("Supabase REST API exposes no rows (row-level security)", "set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY");
} else if (!token) {
  skip("Supabase REST API exposes no rows (row-level security)", "needs admin login, so that at least one row is known to exist and an empty answer is meaningful");
} else {
  await check("Supabase REST API exposes no rows (row-level security is on)", async () => {
    const notes = [];
    for (const table of ["users", "jobs", "ads", "payments", "otp_codes", "audit_logs"]) {
      const { response } = await timed(`${SUPABASE_URL}/rest/v1/${table}?select=*&limit=1`, {
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }
      });
      const text = await response.text();
      if (response.status === 200) {
        const rows = JSON.parse(text || "[]");
        must(Array.isArray(rows) && rows.length === 0, `${table}: the public key READ ${rows.length} row(s). Row-level security is NOT on (set DB_RLS=true and restart the API so the migration re-runs).`);
        notes.push(`${table}:empty`);
      } else {
        notes.push(`${table}:${response.status}`);
      }
    }
    return notes.join(" ");
  });
}

// -------------------------------------------------------------- 6. login throttle
{
  const name = "Login throttle: 6 wrong passwords for one address end in HTTP 429";
  const email = `smoke-${Date.now()}@example.invalid`;
  const seen = [];
  try {
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      const { response } = await timed(`${API_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: SITE_URL },
        body: JSON.stringify({ email, password: "definitely-wrong-1" })
      });
      seen.push(response.status);
      if (response.status === 429 && attempt < 6) break;
    }
    const early = seen.indexOf(429) !== -1 && seen.indexOf(429) < 5;
    if (early) {
      // The per-address limit allows 5 failures, so a 429 sooner means the
      // per-IP allowance was already spent (e.g. an earlier run in the last 15
      // minutes). That says nothing about the per-address limit.
      skip(name, `inconclusive: HTTP 429 after ${seen.length} attempt(s), so the per-IP allowance was already used; wait 15 minutes and run again`);
    } else if (seen.slice(0, 5).some((code) => code !== 401)) {
      record("fail", name, `attempts returned ${seen.join(", ")}; expected 401 five times`);
    } else if (seen[5] === 429) {
      record("pass", name, seen.join(", "));
    } else {
      record("fail", name, `the sixth attempt returned ${seen[5]}, expected 429 (the throttle is not working, or TRUST_PROXY is wrong so all clients share one bucket)`);
    }
  } catch (error) {
    record("fail", name, error.message);
  }
}

// ------------------------------------------------------------------- summary
const failed = results.filter((r) => r.status === "fail");
const skipped = results.filter((r) => r.status === "skip");
console.log(`\n${results.length - failed.length - skipped.length} passed, ${failed.length} failed, ${skipped.length} skipped${coldStartMs ? `; first request took ${coldStartMs} ms` : ""}`);
if (skipped.length) console.log("Skipped checks prove nothing: supply the inputs they name and run again.");
process.exit(failed.length ? 1 : 0);
