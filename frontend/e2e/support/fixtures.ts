import { test as base, expect } from "@playwright/test";
import { API_ORIGIN } from "./env";
import { randomIp } from "./users";

/**
 * Every test gets:
 *  - its own client address (X-Forwarded-For, on API requests), so the per-IP rate limits that
 *    protect real users never couple unrelated tests together;
 *  - a guard that FAILS the test if any page it opened raised a
 *    Content-Security-Policy violation, threw an uncaught error, or failed to
 *    load a request. Those are exactly the problems a user would hit silently.
 */
export const test = base.extend<{ guard: void; ownAddress: void }>({
  // Adds the client address to requests to OUR API only. (Adding it to every
  // request would also hit third-party hosts such as the font CDN, where a custom
  // header forces a CORS preflight the host rejects; real users never send it.)
  ownAddress: [
    async ({ context }, use) => {
      const ip = randomIp();
      await context.route(`${API_ORIGIN}/**`, (route) => route.continue({ headers: { ...route.request().headers(), "x-forwarded-for": ip } }));
      await use();
    },
    { auto: true }
  ],

  guard: [
    async ({ context }, use, testInfo) => {
      const problems: string[] = [];
      const watch = (page: import("@playwright/test").Page) => {
        page.on("console", (message) => {
          if (message.type() === "error" && /Content Security Policy/i.test(message.text())) problems.push(`CSP: ${message.text().slice(0, 220)}`);
        });
        page.on("pageerror", (error) => problems.push(`page error: ${error.message.slice(0, 220)}`));
        page.on("requestfailed", (request) => {
          const reason = request.failure()?.errorText || "";
          if (!/ERR_ABORTED/.test(reason)) problems.push(`request failed: ${request.method()} ${request.url().slice(0, 140)} (${reason})`);
        });
      };
      context.pages().forEach(watch);
      context.on("page", watch);
      await use();
      expect(problems, `unexpected browser problems in "${testInfo.title}"`).toEqual([]);
    },
    { auto: true }
  ]
});

export { expect };
