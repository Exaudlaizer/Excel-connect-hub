/**
 * Test accounts, created through the real API (register, verify by emailed code,
 * fill in the profile). Setting accounts up through the API keeps most tests
 * focused on the one thing they check; the UI signup and verification journeys
 * have their own tests.
 */
import crypto from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { ADMIN, API_URL } from "./env";
import { codeIn, logSize, waitForMail } from "./mail";

export type Role = "student" | "company" | "mentor";
export type TestUser = { role: Role; name: string; email: string; password: string; token: string; id: string; signupMailSince?: number };

const rand = () => crypto.randomBytes(4).toString("hex");
export const randomIp = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`;
export const unique = (label: string) => `${label} ${rand()}`;

export async function api<T = any>(path: string, { method = "GET", token, body, ip }: { method?: string; token?: string; body?: unknown; ip?: string } = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": ip || randomIp(),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = (await response.json().catch(() => ({}))) as T;
  return { status: response.status, data };
}

export async function register(role: Role, overrides: Partial<{ name: string; email: string; password: string }> = {}): Promise<TestUser> {
  const id = rand();
  const since = logSize(); // registration emails a code straight away
  const user = { role, name: overrides.name || `E2E ${role} ${id}`, email: overrides.email || `e2e-${role}-${id}@example.com`, password: overrides.password || "e2e-user-pass-1" };
  const res = await api<{ token: string; user: { id: string } }>("/auth/register", { method: "POST", body: { ...user } });
  expect(res.status, `register ${role}`).toBe(201);
  return { ...user, token: res.data.token, id: res.data.user.id, signupMailSince: since };
}

/** Confirms the email the way a person does: ask for a code, read it from the email, enter it. */
export async function verifyEmail(user: { email: string; token: string; signupMailSince?: number }) {
  let since = user.signupMailSince;
  if (since === undefined) {
    // No signup email to read (the CLI-seeded admin): ask for a code.
    since = logSize();
    const sent = await api("/auth/verification/request", { method: "POST", token: user.token, body: {} });
    expect(sent.status, "request verification code").toBe(200);
  }
  const code = codeIn(await waitForMail(user.email, { since }));
  const confirmed = await api("/auth/verification/confirm", { method: "POST", token: user.token, body: { code } });
  expect(confirmed.status, "confirm verification code").toBe(200);
}

const PROFILES: Record<Role, (name: string) => Record<string, unknown>> = {
  student: () => ({ studentProfile: { university: "University of Dar es Salaam", program: "Computer Science" } }),
  company: (name) => ({ companyProfile: { companyName: `${name} Ltd`, industry: "Technology" } }),
  mentor: () => ({ mentorProfile: { expertise: "Web development", organization: "Independent" } })
};

export async function createVerifiedUser(role: Role): Promise<TestUser> {
  const user = await register(role);
  await verifyEmail(user);
  const profile = await api("/users/me", { method: "PATCH", token: user.token, body: PROFILES[role](user.name) });
  expect(profile.status, "save profile").toBe(200);
  return user;
}

let adminCache: { token: string } | undefined;
export async function adminToken() {
  if (adminCache) return adminCache.token;
  const res = await api<{ token: string }>("/auth/login", { method: "POST", body: { email: ADMIN.email, password: ADMIN.password } });
  expect(res.status, "admin login").toBe(200);
  adminCache = { token: res.data.token };
  return adminCache.token;
}

/** Signs in through the real login form. */
export async function signInWithForm(page: Page, user: { email: string; password: string }) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

/** Starts the browser already signed in (the same keys the app itself stores). */
export async function signInQuickly(page: Page, token: string) {
  await page.addInitScript((value) => localStorage.setItem("excel_connect_token", value), token);
}

/** Opens the account menu and signs out. */
export async function signOut(page: Page) {
  await page.locator('button[aria-haspopup="menu"]').click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
}
