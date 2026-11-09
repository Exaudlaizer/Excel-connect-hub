import { expect } from "@playwright/test";
import { ADMIN } from "./env";
import { api, verifyEmail } from "./users";

/**
 * Runs once after both servers are up. The admin account already exists (created
 * by the real seed script); like every account it must confirm its email before
 * it can publish, so do that through the real flow.
 */
export default async function globalSetup() {
  const login = await api<{ token: string }>("/auth/login", { method: "POST", body: { email: ADMIN.email, password: ADMIN.password } });
  expect(login.status, "the seeded admin can sign in").toBe(200);
  await verifyEmail({ email: ADMIN.email, token: login.data.token });
}
