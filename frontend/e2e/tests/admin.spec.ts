import { test, expect } from "../support/fixtures";
import { adminToken, api, createVerifiedUser, signInQuickly } from "../support/users";

test("suspending an account signs that person out, and the Activity tab records it", async ({ browser }) => {
  const student = await createVerifiedUser("student");
  const admin = await adminToken();

  const studentContext = await browser.newContext();
  const studentPage = await studentContext.newPage();
  await signInQuickly(studentPage, student.token);
  await studentPage.goto("/dashboard");
  await expect(studentPage.getByRole("heading", { name: /Welcome/ })).toBeVisible();

  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  await signInQuickly(adminPage, admin);
  adminPage.on("dialog", (dialog) => dialog.accept());
  await adminPage.goto("/admin");
  await adminPage.getByRole("tab", { name: "Accounts" }).click();
  await adminPage.getByPlaceholder("Search name or email").fill(student.email);
  const row = adminPage.locator("tr", { hasText: student.email });
  await row.getByRole("button", { name: "Suspend" }).click();
  await expect(row.getByText("suspended")).toBeVisible();

  // Their existing login stops working straight away.
  expect((await api("/auth/me", { token: student.token })).status).toBe(401);
  await studentPage.goto("/settings");
  await expect(studentPage).toHaveURL(/\/login/);

  // And the admin can see it happened.
  await adminPage.getByRole("tab", { name: "Activity" }).click();
  await expect(adminPage.getByRole("list", { name: "Activity log" }).getByText(student.email).first()).toBeVisible();

  await Promise.all([studentContext, adminContext].map((c) => c.close()));
});
