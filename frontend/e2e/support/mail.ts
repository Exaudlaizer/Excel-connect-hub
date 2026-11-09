/**
 * Reads the emails the API "sent".
 *
 * With no SMTP configured the API prints each message to its console, and
 * start-api.mjs copies that output to a log file. Reading the code or link out of
 * it is exactly what a person does with an inbox; nothing in the application is
 * special-cased for tests.
 */
import fs from "node:fs";
import { API_LOG } from "./env";

export type Mail = { to: string; subject: string; text: string };

// The mailer frames each message between two rule lines made of box-drawing characters.
const BLOCK = /EMAIL \(console transport[^\n]*\n To:\s+(\S+)\n Subject:\s+([^\n]*)\n[─-]{10,}\n([\s\S]*?)\n[─-]{10,}\n/g;

export const logSize = () => (fs.existsSync(API_LOG) ? fs.statSync(API_LOG).size : 0);

function readFrom(offset: number): Mail[] {
  if (!fs.existsSync(API_LOG)) return [];
  const buffer = fs.readFileSync(API_LOG);
  const text = buffer.subarray(Math.min(offset, buffer.length)).toString("utf8");
  const mails: Mail[] = [];
  const pattern = new RegExp(BLOCK.source, "g");
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) mails.push({ to: match[1], subject: match[2].trim(), text: match[3] });
  return mails;
}

/** Waits for the newest email to `to` (optionally matching `subject`) written after `since`. */
export async function waitForMail(to: string, { since = 0, subject, timeout = 15_000 }: { since?: number; subject?: RegExp; timeout?: number } = {}): Promise<Mail> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const found = readFrom(since).filter((m) => m.to.toLowerCase() === to.toLowerCase() && (!subject || subject.test(m.subject)));
    if (found.length) return found[found.length - 1];
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`No email to ${to}${subject ? ` matching ${subject}` : ""} arrived within ${timeout} ms`);
}

export const codeIn = (mail: Mail) => {
  const code = mail.text.match(/\b(\d{6})\b/)?.[1];
  if (!code) throw new Error(`No 6-digit code in the email "${mail.subject}"`);
  return code;
};

export const resetLinkIn = (mail: Mail) => {
  const link = mail.text.match(/https?:\/\/\S+\/reset-password\?token=[0-9a-f]{64}/)?.[0];
  if (!link) throw new Error(`No reset link in the email "${mail.subject}"`);
  return link;
};
