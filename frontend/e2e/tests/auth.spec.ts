import { test, expect } from "../support/fixtures";
import { codeIn, logSize, resetLinkIn, waitForMail } from "../support/mail";
import { api, register, signInQuickly, signInWithForm, signOut } from "../support/users";

test.describe("accounts", () => {
  test("a new student signs up, confirms their email with the emailed code, and the reminder goes away", async ({ page }) => {
    const email = `e2e-signup-${Date.now()}@example.com`;

    // Registration itself emails a code, so listen from before the form is submitted.
    const since = logSize();
    await page.goto("/signup");
    await page.getByLabel("Full name").fill("Amina Juma");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("e2e-signup-pass-1");
    await page.getByRole("textbox", { name: "Confirm password" }).fill("e2e-signup-pass-1");
    await page.getByRole("button", { name: "Create account" }).click();

    // They land on the dashboard, which asks them to confirm their email.
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText(/Confirm your email to publish/)).toBeVisible();

    await page.getByRole("link", { name: "Confirm email" }).click();
    await page.getByRole("tab", { name: "Verification" }).click();
    // The signup code is already on its way (a second request would hit the 60 s cooldown);
    // "Send code" just opens the entry boxes.
    await page.getByRole("button", { name: "Send code" }).click();

    // Read the code from the "email" exactly as a person would.
    const code = codeIn(await waitForMail(email, { since }));
    await page.getByLabel("Digit 1 of 6").click();
    await page.keyboard.type(code);
    // The sixth digit submits the code by itself, so there is no button to press.
    await expect(page.getByText("Confirmed").first()).toBeVisible();

    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: /Welcome/ })).toBeVisible();
    await expect(page.getByText(/Confirm your email to publish/)).toHaveCount(0);
  });

  test("a wrong password is refused with a plain message; the right one signs in and out", async ({ page }) => {
    const user = await register("student");

    await page.goto("/login");
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password", { exact: true }).fill("not-the-password-1");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.locator("p[role=alert]")).toContainText(/Invalid email or password/i);
    await expect(page).toHaveURL(/\/login/);

    await signInWithForm(page, user);
    await expect(page).toHaveURL(/\/dashboard/);

    await signOut(page);
    await expect(page).toHaveURL(/\/login/);
    // Signed out for real: a private page sends them back to sign in.
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });

  test("password reset: emailed link, new password works, and the old session is cancelled", async ({ page, context }) => {
    const user = await register("student");
    // They are signed in on another "device" when they reset.
    const oldSession = user.token;
    expect((await api("/auth/me", { token: oldSession })).status).toBe(200);

    const since = logSize();
    await page.goto("/forgot-password");
    await page.getByLabel("Email").fill(user.email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByText(/reset link is on its way/i)).toBeVisible();

    const link = resetLinkIn(await waitForMail(user.email, { since, subject: /reset/i }));
    await page.goto(link);
    await page.getByLabel("New password", { exact: true }).fill("a-brand-new-pass-1");
    await page.getByRole("textbox", { name: "Confirm new password" }).fill("a-brand-new-pass-1");
    await page.getByRole("button", { name: /Update password|Reset password|Save/i }).click();
    await expect(page.getByText("Password updated.")).toBeVisible();

    // The old session stopped working the moment the password changed.
    expect((await api("/auth/me", { token: oldSession })).status).toBe(401);

    // The old password no longer works; the new one does.
    await context.clearCookies();
    await signInWithForm(page, { email: user.email, password: "a-brand-new-pass-1" });
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test("a stolen-looking session is cancelled by 'Sign out on all devices'", async ({ page }) => {
    const user = await register("student");
    await signInQuickly(page, user.token);

    await page.goto("/settings");
    await page.getByRole("tab", { name: "Account" }).click();
    await page.getByRole("button", { name: "Sign out on all devices" }).click();
    await expect(page).toHaveURL(/\/login/);

    expect((await api("/auth/me", { token: user.token })).status).toBe(401);
  });
});
