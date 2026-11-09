/**
 * Boots the real API for the end-to-end suite:
 *   1. wipe and rebuild a LOCAL throwaway database,
 *   2. run the real migration,
 *   3. create the admin with the real seed script,
 *   4. start server.js, copying its output to e2e/.tmp/api.log so the tests can
 *      read "emailed" verification codes the way a person reads an inbox.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const backend = path.resolve(here, "../../../backend");
const tmp = path.resolve(here, "../.tmp");

const API_PORT = process.env.E2E_API_PORT || "5100";
const SITE_PORT = process.env.E2E_SITE_PORT || "3100";
const DATABASE_URL = process.env.E2E_DATABASE_URL || "postgres://postgres@127.0.0.1:54329/ech_e2e";
const ADMIN = { email: "e2e-admin@example.com", password: "e2e-admin-pass-1", name: "E2E Admin" };

// This script destroys all data in the database it is pointed at.
const host = new URL(DATABASE_URL).hostname;
if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
  console.error(`Refusing to wipe a database on "${host}". The end-to-end suite only runs against a local database.`);
  process.exit(1);
}

fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(path.join(tmp, "uploads"), { recursive: true });

const base = {
  ...process.env,
  DATABASE_URL,
  JWT_SECRET: "e2e-only-secret-e2e-only-secret-0123456789",
  CLIENT_ORIGIN: `http://localhost:${SITE_PORT}`,
  UPLOAD_DIR: path.join(tmp, "uploads"),
  PORT: API_PORT,
  // Each test presents its own client address (X-Forwarded-For) so the per-IP
  // rate limits that protect real users do not couple unrelated tests.
  TRUST_PROXY: "1"
};
for (const name of ["PAYMENTS_ENABLED", "PAYMENT_PROVIDER", "STORAGE_DRIVER", "SMTP_HOST", "REDIS_URL", "SENTRY_DSN", "ALERT_EMAILS"]) delete base[name];

function step(label, script, args = []) {
  console.log(`[e2e] ${label}`);
  const result = spawnSync(process.execPath, [script, ...args], { cwd: backend, env: { ...base, NODE_ENV: "development" }, stdio: "inherit" });
  if (result.status !== 0) {
    console.error(`[e2e] step failed: ${label}`);
    process.exit(result.status || 1);
  }
}

step("reset database", "src/scripts/resetDatabase.js", ["--yes"]);
step("migrate", "src/scripts/migrate.js");
step("create admin", "src/scripts/createAdmin.js", [`--email=${ADMIN.email}`, `--password=${ADMIN.password}`, `--name=${ADMIN.name}`]);

console.log("[e2e] starting API");
const log = fs.createWriteStream(path.join(tmp, "api.log"), { flags: "a" });
// The server itself runs the way production does.
const server = spawn(process.execPath, ["server.js"], { cwd: backend, env: { ...base, NODE_ENV: "production" } });
for (const stream of [server.stdout, server.stderr]) {
  stream.on("data", (chunk) => {
    log.write(chunk);
    process.stdout.write(chunk);
  });
}
server.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
