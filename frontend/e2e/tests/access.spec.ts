import { test, expect } from "../support/fixtures";
import { adminToken, api, createVerifiedUser, signInQuickly } from "../support/users";
import { API_URL, SITE_URL } from "../support/env";

test.describe("access control and headers", () => {
  test("a student cannot open the admin area or call admin actions", async ({ page }) => {
    const student = await createVerifiedUser("student");
    await signInQuickly(page, student.token);
    await page.goto("/admin");
    await expect(page.getByText("This area is not available to your account")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Accounts" })).toHaveCount(0);

    expect((await api("/users", { token: student.token })).status).toBe(403);
    expect((await api("/admin/audit", { token: student.token })).status).toBe(403);
    expect((await api("/users", {})).status).toBe(401);
  });

  test("private pages send a signed-out visitor to sign in", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });

  test("pages and the API send their security headers", async ({ request }) => {
    const site = await request.get(SITE_URL + "/login");
    const h = site.headers();
    expect(h["content-security-policy"]).toContain("default-src 'self'");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["content-security-policy"]).toContain(new URL(API_URL).origin);
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["referrer-policy"]).toBeTruthy();
    expect(h["x-powered-by"]).toBeUndefined();

    const api = await request.get(API_URL.replace(/\/api$/, "") + "/health/ready");
    expect(api.status()).toBe(200);
    expect(api.headers()["x-request-id"]).toBeTruthy();
  });

  test("uploads accept a real image and refuse a script dressed up as one", async () => {
    const user = await createVerifiedUser("company");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    const send = async (bytes: Buffer, type: string, name: string) => {
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(bytes)], { type }), name);
      return fetch(`${API_URL}/uploads`, { method: "POST", headers: { Authorization: `Bearer ${user.token}`, "X-Forwarded-For": `10.9.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}` }, body: form });
    };
    const ok = await send(png, "image/png", "logo.png");
    expect(ok.status).toBe(201);
    const body = (await ok.json()) as { url: string };
    expect(body.url).not.toContain("logo");

    const script = await send(Buffer.from("<script>alert(1)</script>"), "image/png", "evil.png");
    expect(script.status).toBe(400);

    const admin = await adminToken();
    const name = body.url.split("/").pop();
    expect((await api(`/uploads/${name}`, { method: "DELETE", token: user.token })).status).toBe(403);
    expect((await api(`/uploads/${name}`, { method: "DELETE", token: admin })).status).toBeLessThan(300);
  });

  test("with payments off, paid plans are listed and checkout says coming soon", async ({ page }) => {
    const company = await createVerifiedUser("company");
    await signInQuickly(page, company.token);
    await page.goto("/settings");
    await page.getByRole("tab", { name: "Plans & billing" }).click();
    await expect(page.getByText("Coming soon").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Upgrade to/ })).toHaveCount(0);
  });
});
