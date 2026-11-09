import { test, expect } from "../support/fixtures";
import { adminToken, createVerifiedUser, signInQuickly, unique } from "../support/users";

test("a member posts, an admin pins it, and it shows as pinned to everyone", async ({ browser }) => {
  const author = await createVerifiedUser("student");
  const reader = await createVerifiedUser("student");
  const admin = await adminToken();
  const title = unique("Study group for algorithms");

  const open = async (token: string) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await signInQuickly(page, token);
    return { context, page };
  };

  const a = await open(author.token);
  await a.page.goto("/community");
  await a.page.getByRole("button", { name: "New post" }).first().click();
  await a.page.locator("#title").fill(title);
  await a.page.locator("#body").fill("Meeting on Saturdays in the library. Everyone is welcome.");
  await a.page.getByRole("button", { name: "Publish post" }).click();
  await expect(a.page.getByText(title)).toBeVisible();

  const ad = await open(admin);
  await ad.page.goto("/admin");
  await ad.page.getByRole("tab", { name: "Community" }).click();
  const row = ad.page.locator("div.card", { hasText: title }).first();
  await row.getByRole("button", { name: "Pin" }).click();
  await expect(row.getByRole("button", { name: "Unpin" })).toBeVisible();

  const r = await open(reader.token);
  await r.page.goto("/community");
  const post = r.page.locator("a", { hasText: title });
  await expect(post).toBeVisible();
  await expect(post.getByText("Pinned")).toBeVisible();

  await Promise.all([a, ad, r].map((x) => x.context.close()));
});
