import { test, expect } from "../support/fixtures";
import { adminToken, api, createVerifiedUser, signInQuickly, unique } from "../support/users";

test.describe("opportunities: post, approve, apply, shortlist", () => {
  test("a posting stays private until an admin approves it, then a student can apply and follow the decision", async ({ browser }) => {
    const company = await createVerifiedUser("company");
    const student = await createVerifiedUser("student");
    const admin = await adminToken();
    const title = unique("Junior Developer");

    const open = async (token: string) => {
      const context = await browser.newContext();
      const page = await context.newPage();
      await signInQuickly(page, token);
      return { context, page };
    };

    // 1. The company posts through the form; it is pending, not public.
    const co = await open(company.token);
    await co.page.goto("/opportunities");
    await co.page.locator('input[name="title"]').fill(title);
    await co.page.locator('input[name="location"]').fill("Dar es Salaam");
    await co.page.locator('textarea[name="description"]').fill("Build and ship small features with a friendly team.");
    await co.page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(co.page.getByText("Opportunity submitted for admin approval.")).toBeVisible();
    await expect(co.page.getByText(title)).toBeVisible();
    await expect(co.page.getByText("pending", { exact: false }).first()).toBeVisible();

    const st = await open(student.token);
    await st.page.goto("/opportunities");
    await expect(st.page.getByRole("heading", { name: "Opportunities" }).first()).toBeVisible();
    await expect(st.page.getByText(title)).toHaveCount(0);

    // 2. The admin approves it in the admin panel.
    const ad = await open(admin);
    await ad.page.goto("/admin");
    await ad.page.getByRole("tab", { name: "Opportunities" }).click();
    await ad.page.getByRole("button", { name: "pending", exact: true }).click();
    const row = ad.page.locator("div.card", { hasText: title });
    await row.getByRole("button", { name: "Approve" }).click();
    await expect(row).toHaveCount(0); // it left the pending queue

    // 3. The student now sees it and applies.
    await st.page.reload();
    const card = st.page.locator("article", { hasText: title });
    await expect(card).toBeVisible();
    await card.getByRole("button", { name: "Apply" }).click();
    await expect(st.page.getByText("Application submitted.")).toBeVisible();
    await expect(card.getByText("Application status:")).toBeVisible();

    // 4. The company shortlists the applicant.
    await co.page.goto("/applicants");
    const applicant = co.page.locator("article", { hasText: student.email });
    await expect(applicant).toBeVisible();
    await applicant.getByRole("button", { name: "shortlisted" }).click();
    await expect(applicant.getByText("shortlisted").first()).toBeVisible();

    // 5. The student sees the new status.
    await st.page.reload();
    await expect(st.page.locator("aside", { hasText: "My applications" }).getByText(/shortlisted/i)).toBeVisible();

    await Promise.all([co, st, ad].map((x) => x.context.close()));
  });

  test("editing an approved posting sends it back to review and takes it off the public list", async ({ page }) => {
    const company = await createVerifiedUser("company");
    const admin = await adminToken();
    const title = unique("Data Intern");

    const created = await api<{ job: { _id?: string; id?: string } }>("/jobs", {
      method: "POST",
      token: company.token,
      body: { title, type: "internship", location: "Arusha", workMode: "onsite", description: "Clean and chart survey data for a research team." }
    });
    expect(created.status).toBe(201);
    const id = created.data.job._id || created.data.job.id!;
    expect((await api(`/jobs/${id}/approval`, { method: "PATCH", token: admin, body: { status: "approved" } })).status).toBeLessThan(300);

    const student = await createVerifiedUser("student");
    await signInQuickly(page, student.token);
    await page.goto("/opportunities");
    await expect(page.getByText(title)).toBeVisible();

    const edit = await api(`/jobs/${id}`, { method: "PATCH", token: company.token, body: { description: "A completely different description after approval." } });
    expect(edit.status, "owner edit").toBeLessThan(300);

    await page.reload();
    await expect(page.getByRole("heading", { name: "Opportunities" }).first()).toBeVisible();
    await expect(page.getByText(title)).toHaveCount(0);
  });
});
