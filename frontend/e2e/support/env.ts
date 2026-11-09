/**
 * Shared settings for the end-to-end suite. Everything runs locally: a throwaway
 * database, the real API, and a production build of the site.
 */
import path from "node:path";

export const API_PORT = 5100;
export const SITE_PORT = 3100;
export const API_URL = `http://localhost:${API_PORT}/api`;
export const API_ORIGIN = `http://localhost:${API_PORT}`;
export const SITE_URL = `http://localhost:${SITE_PORT}`;

// The suite WIPES this database on every run. start-api.mjs refuses anything
// that is not on this machine.
export const DATABASE_URL = process.env.E2E_DATABASE_URL || "postgres://postgres@127.0.0.1:54329/ech_e2e";

export const JWT_SECRET = "e2e-only-secret-e2e-only-secret-0123456789";

export const TMP_DIR = path.resolve(__dirname, "..", ".tmp");
export const API_LOG = path.join(TMP_DIR, "api.log");

// A real admin account, created by the same script an operator would use and then
// verified through the real email flow in global-setup.
export const ADMIN = { email: "e2e-admin@example.com", password: "e2e-admin-pass-1", name: "E2E Admin" };
