import { appBaseUrl, emailFrom, resendApiKey } from "./env.js";

type SendEmailInput = {
  to: string | null | undefined;
  subject: string;
  text: string;
  html: string;
};

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character] ?? character,
  );
}

function layout(heading: string, lines: string[], action?: { label: string; path: string }) {
  const body = lines
    .map(
      (line) =>
        `<p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#333A56">${escapeHtml(line)}</p>`,
    )
    .join("");

  const button = action
    ? `<p style="margin:22px 0 0"><a href="${action.path.startsWith("http") ? action.path : `${appBaseUrl()}${action.path}`}" style="display:inline-block;border-radius:12px;background:#2E3A8C;color:#ffffff;font-weight:700;font-size:14px;padding:12px 18px;text-decoration:none">${escapeHtml(action.label)}</a></p>`
    : "";

  return `<!doctype html>
<html>
  <body style="margin:0;background:#F6F6FA;padding:28px 16px;font-family:Manrope,Segoe UI,Arial,sans-serif">
    <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #E4E5EF;border-radius:18px;padding:26px">
      <div style="font-size:12px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#2E3A8C">Locum Sync</div>
      <h1 style="margin:8px 0 16px;font-size:20px;line-height:1.3;color:#101326">${escapeHtml(heading)}</h1>
      ${body}
      ${button}
      <p style="margin:24px 0 0;border-top:1px solid #E4E5EF;padding-top:14px;font-size:12px;line-height:1.5;color:#6B7086">
        This is an automated message from Locum Sync. If you were not expecting it, you can ignore it.
      </p>
    </div>
  </body>
</html>`;
}

export function emailConfigured(): boolean {
  return Boolean(resendApiKey() && emailFrom());
}

export async function sendEmail(input: SendEmailInput): Promise<void> {
  const key = resendApiKey();
  const from = emailFrom();
  const to = input.to?.trim();

  if (!key || !from) {
    console.info(`[email] skipped (not configured): ${input.subject}`);
    return;
  }
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    console.info(`[email] skipped (no recipient): ${input.subject}`);
    return;
  }
  if (/@(?:[^@]+\.)?(?:test|example|invalid|localhost)$/i.test(to)) {
    console.info(`[email] skipped (demo recipient): ${input.subject}`);
    return;
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: input.subject,
        text: input.text,
        html: input.html,
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error(
        `[email] Resend rejected ${input.subject} (${response.status}): ${detail.slice(0, 300)}`,
      );
    }
  } catch (err) {
    // Email is best-effort. Never let a delivery problem fail the request.
    console.error("[email] send failed", err);
  }
}

export async function emailAccessRequested(input: {
  to: string | null | undefined;
  staffName: string;
  rosterName: string;
}): Promise<void> {
  const heading = "New access request";
  const lines = [
    `${input.staffName} asked to join ${input.rosterName}.`,
    "Open the staff pool to review their profile and approve or decline the request.",
  ];
  await sendEmail({
    to: input.to,
    subject: `${input.staffName} requested access to ${input.rosterName}`,
    text: `${heading}\n\n${lines.join("\n\n")}\n\n${appBaseUrl()}/admin/staff`,
    html: layout(heading, lines, { label: "Review request", path: "/admin/staff" }),
  });
}

export async function emailAccessGranted(input: {
  to: string | null | undefined;
  staffName: string;
  rosterName: string;
}): Promise<void> {
  const heading = `You are approved for ${input.rosterName}`;
  const lines = [
    `Hi ${input.staffName}, your request to join ${input.rosterName} has been approved.`,
    "You can now see the roster, claim open shifts and sync attendance from the app.",
  ];
  await sendEmail({
    to: input.to,
    subject: `Access approved: ${input.rosterName}`,
    text: `${heading}\n\n${lines.join("\n\n")}\n\n${appBaseUrl()}/app`,
    html: layout(heading, lines, { label: "Open the roster", path: "/app" }),
  });
}

export async function emailShiftCancelled(input: {
  to: string | null | undefined;
  staffName: string;
  unitName: string;
  rosterName: string;
  whenLabel: string;
  reason: "staff_cancelled" | "released" | "admin_vacated";
}): Promise<void> {
  const heading = "Shift cancelled";
  const reasonLine =
    input.reason === "staff_cancelled"
      ? "Your cancellation has been recorded and the seat is open again."
      : input.reason === "admin_vacated"
        ? "A roster admin made this shift vacant, so it has reopened for claims."
        : "A roster admin removed you from this shift, so it has reopened for claims.";
  const lines = [
    `Hi ${input.staffName}, your shift on ${input.unitName} (${input.rosterName}) on ${input.whenLabel} has been cancelled.`,
    reasonLine,
  ];
  await sendEmail({
    to: input.to,
    subject: `Shift cancelled: ${input.unitName} on ${input.whenLabel}`,
    text: `${heading}\n\n${lines.join("\n\n")}\n\n${appBaseUrl()}/app/shifts`,
    html: layout(heading, lines, { label: "View your shifts", path: "/app/shifts" }),
  });
}

export async function emailSlotDropped(input: {
  to: string | null | undefined;
  staffName: string;
  unitName: string;
  rosterName: string;
  whenLabel: string;
}): Promise<void> {
  const heading = "A shift needs filling";
  const lines = [
    `${input.staffName} released their shift on ${input.unitName} (${input.rosterName}) on ${input.whenLabel}.`,
    "The seat is open again for other doctors. Assign a replacement or leave it to be claimed.",
  ];
  await sendEmail({
    to: input.to,
    subject: `Needs cover: ${input.unitName} on ${input.whenLabel} was released`,
    text: `${heading}\n\n${lines.join("\n\n")}\n\n${appBaseUrl()}/app`,
    html: layout(heading, lines, { label: "Open the board", path: "/app" }),
  });
}

export async function emailDoctorInvite(input: {
  to: string | null | undefined;
  doctorName: string;
  hospitalName: string;
  rosterName: string;
  shiftCount: number;
  link: string;
}): Promise<void> {
  const heading = `Confirm your profile for ${input.rosterName}`;
  const lines = [
    `Hi ${input.doctorName}, ${input.hospitalName} recorded you on the ${input.rosterName} roster in Locum Sync.`,
    input.shiftCount > 0
      ? `There ${input.shiftCount === 1 ? "is" : "are"} ${input.shiftCount} shift${input.shiftCount === 1 ? "" : "s"} already on the sheet. Check the details, create your account and the shifts will be linked to your profile.`
      : "Check the details and create your account to join the roster.",
    "If anything looks wrong, correct it on the page before you confirm.",
  ];
  await sendEmail({
    to: input.to,
    subject: `Confirm your Locum Sync profile for ${input.rosterName}`,
    text: `${heading}\n\n${lines.join("\n\n")}\n\n${input.link}`,
    html: layout(heading, lines, { label: "Confirm my details", path: input.link }),
  });
}
