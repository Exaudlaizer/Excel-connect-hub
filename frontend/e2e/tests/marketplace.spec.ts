import { test, expect } from "../support/fixtures";
import { adminToken, api, createVerifiedUser, signInQuickly, unique } from "../support/users";

test("the Free plan allows one advertisement; once approved it appears in the marketplace", async ({ browser }) => {
  const company = await createVerifiedUser("company");
  const admin = await adminToken();
  const title = unique("Student Laptop Offer");

  const context = await browser.newContext();
  const page = await context.newPage();
  await signInQuickly(page, company.token);

  const submit = async (adTitle: string) => {
    await page.goto("/business-ads");
    await page.getByRole("button", { name: "Post an advertisement" }).first().click();
    await page.getByLabel("Title").fill(adTitle);
    await page.getByLabel(/Description/).fill("Affordable laptops for students, with a one-year warranty.");
    await page.getByLabel(/Contact/).fill("+255 700 000 000");
    await page.getByRole("button", { name: "Submit for review" }).click();
  };

  await submit(title);
  await expect(page.getByText("Submitted for review")).toBeVisible();

  // A second ad is refused with the plan message.
  await submit(unique("Second Offer"));
  await expect(page.getByText(/Your plan allows 1 active advertisement/)).toBeVisible();

  // Not public until approved.
  // The page is for signed-in users; a student looks at it through the old /marketplace address.
  const student = await createVerifiedUser("student");
  const anon = await browser.newContext();
  const visitor = await anon.newPage();
  await signInQuickly(visitor, student.token);
  await visitor.goto("/marketplace"); // the old address redirects to Business Ads
  await expect(visitor).toHaveURL(/\/business-ads/);
  await expect(visitor.getByText(title)).toHaveCount(0);

  const mine = await api<{ ads: Array<{ _id?: string; id?: string; title: string }> }>("/ads/mine", { token: company.token });
  const ad = mine.data.ads.find((a) => a.title === title)!;
  expect((await api(`/ads/${ad._id || ad.id}/approval`, { method: "PATCH", token: admin, body: { status: "approved" } })).status).toBeLessThan(300);

  await visitor.reload();
  await expect(visitor.getByText(title)).toBeVisible();

  await context.close();
  await anon.close();
});
