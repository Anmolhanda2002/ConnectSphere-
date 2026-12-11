import nodemailer, { type Transporter } from "nodemailer";
import { getLogger } from "@/lib/logger";
import { getEnv } from "@/server/config/env";
import { globalSingleton } from "@/lib/global-singleton";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

const state = globalSingleton<{ transporter: Transporter | null; outbox: MailMessage[] }>("mail", () => ({
  transporter: null,
  outbox: [],
}));

function getTransporter(): Transporter | null {
  const env = getEnv();
  if (!env.SMTP_HOST) return null;
  state.transporter ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT ?? 587,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  });
  return state.transporter;
}

/**
 * Sends a transactional e-mail. Without SMTP configured (local development),
 * the message is written to the log instead so links can be followed, and
 * kept in an in-memory outbox that tests can inspect.
 */
export async function sendMail(message: MailMessage): Promise<void> {
  const env = getEnv();
  const transporter = getTransporter();
  if (!transporter) {
    if (env.isProduction) {
      getLogger().error({ to: message.to, subject: message.subject }, "SMTP is not configured; e-mail not sent");
    } else {
      getLogger().info({ to: message.to, subject: message.subject, text: message.text }, "E-mail (SMTP not configured)");
    }
    state.outbox.push(message);
    if (state.outbox.length > 50) state.outbox.shift();
    return;
  }
  await transporter.sendMail({ from: env.MAIL_FROM, ...message });
}

/** Test helper: messages "sent" while SMTP is not configured. */
export function getMailOutbox(): readonly MailMessage[] {
  return state.outbox;
}

function layout(title: string, body: string, action?: { label: string; url: string }): string {
  const button = action
    ? `<p style="margin:28px 0"><a href="${action.url}" style="background:#2563eb;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600">${action.label}</a></p><p style="color:#64748b;font-size:13px">Or paste this link into your browser:<br>${action.url}</p>`
    : "";
  return `<!doctype html><html><body style="font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;padding:32px;color:#0f172a"><div style="max-width:520px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:32px"><h1 style="font-size:20px;margin:0 0 16px">${title}</h1>${body}${button}<p style="color:#94a3b8;font-size:12px;margin-top:32px">ConnectSphere</p></div></body></html>`;
}

export function verificationEmail(to: string, name: string, url: string): MailMessage {
  return {
    to,
    subject: "Verify your ConnectSphere e-mail",
    text: `Hi ${name},\n\nConfirm your e-mail address by opening this link (valid for 24 hours):\n${url}\n\nIf you didn't create an account, ignore this e-mail.`,
    html: layout(
      "Confirm your e-mail",
      `<p>Hi ${escapeHtml(name)}, confirm your address to finish setting up your account. The link is valid for 24 hours.</p>`,
      { label: "Verify e-mail", url },
    ),
  };
}

export function passwordResetEmail(to: string, name: string, url: string): MailMessage {
  return {
    to,
    subject: "Reset your ConnectSphere password",
    text: `Hi ${name},\n\nReset your password with this link (valid for 1 hour):\n${url}\n\nIf you didn't ask for this, you can ignore this e-mail.`,
    html: layout(
      "Reset your password",
      `<p>Hi ${escapeHtml(name)}, someone asked to reset your password. The link is valid for 1 hour. If it wasn't you, ignore this e-mail.</p>`,
      { label: "Choose a new password", url },
    ),
  };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
