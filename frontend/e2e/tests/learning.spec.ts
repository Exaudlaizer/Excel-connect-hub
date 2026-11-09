import { test, expect } from "../support/fixtures";
import { adminToken, api, createVerifiedUser, signInQuickly, unique } from "../support/users";

test("a mentor's course goes live after approval, a student enrols, and no roster is exposed", async ({ browser }) => {
  const mentor = await createVerifiedUser("mentor");
  const student = await createVerifiedUser("student");
  const admin = await adminToken();
  const title = unique("Intro to Git");

  const open = async (token: string) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await signInQuickly(page, token);
    return { context, page };
  };

  const m = await open(mentor.token);
  await m.page.goto("/learning");
  await m.page.locator('input[name="title"]').fill(title);
  await m.page.locator('input[name="category"]').fill("Software");
  await m.page.locator('textarea[name="description"]').fill("A hands-on introduction to version control for beginners.");
  await m.page.getByRole("button", { name: "Submit for approval" }).click();
  await expect(m.page.getByText(/Course submitted/)).toBeVisible();

  const s = await open(student.token);
  await s.page.goto("/learning");
  await expect(s.page.getByRole("heading", { name: "Learning" }).first()).toBeVisible();
  await expect(s.page.getByText(title)).toHaveCount(0);

  const mine = await api<{ courses: Array<{ _id?: string; id?: string; title: string }> }>("/courses?status=pending", { token: mentor.token });
  const course = mine.data.courses.find((c) => c.title === title)!;
  const id = course._id || course.id!;
  expect((await api(`/courses/${id}/approval`, { method: "PATCH", token: admin, body: { status: "approved" } })).status).toBeLessThan(300);

  await s.page.reload();
  const card = s.page.locator("article", { hasText: title });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Enroll" }).click();
  await expect(s.page.getByText("Enrollment recorded.")).toBeVisible();

  // The public list reveals a count, never who is enrolled.
  const publicList = await api<{ courses: Array<Record<string, unknown>> }>("/courses");
  const listed = publicList.data.courses.find((c) => c.title === title)!;
  expect(JSON.stringify(listed)).not.toContain(student.id);
  expect(listed).not.toHaveProperty("enrolledStudents");

  await Promise.all([m, s].map((x) => x.context.close()));
});
