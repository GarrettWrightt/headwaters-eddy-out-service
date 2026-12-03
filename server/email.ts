import nodemailer from "nodemailer";

function createTransport(timeoutMs?: number) {
  const timeouts = timeoutMs ? {
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs,
  } : {};
  // Option 1: SendGrid
  const sendgridKey = process.env.SENDGRID_API_KEY;
  if (sendgridKey) {
    return nodemailer.createTransport({
      ...timeouts,
      host: "smtp.sendgrid.net",
      port: 587,
      auth: { user: "apikey", pass: sendgridKey },
    });
  }

  // Option 2: Generic SMTP / Gmail
  // Set SMTP_USER (your email address) and SMTP_PASS (App Password for Gmail,
  // or your SMTP password for other providers). For Gmail you must first enable
  // 2-factor auth and generate an App Password at
  // https://myaccount.google.com/apppasswords
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  if (smtpUser && smtpPass) {
    const host = process.env.SMTP_HOST || "smtp.gmail.com";
    const port = parseInt(process.env.SMTP_PORT || "587", 10);
    return nodemailer.createTransport({
      ...timeouts,
      host,
      port,
      secure: port === 465,
      auth: { user: smtpUser, pass: smtpPass },
    });
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("Email delivery is not configured. Set SMTP_USER and SMTP_PASS or SENDGRID_API_KEY.");
  }
  console.warn("[Email] No email transport configured (set SENDGRID_API_KEY or SMTP_USER+SMTP_PASS) — emails will be logged to console only");
  return null;
}

function getFromAddress() {
  return process.env.EMAIL_FROM || process.env.SMTP_USER || "noreply@headwaters.app";
}

export async function sendBetaFeedbackEmail(params: {
  category: "bug" | "idea" | "general";
  message: string;
  page: string;
  email?: string;
  tester: string;
}): Promise<void> {
  const transport = createTransport(15000);
  // Unlike development notification previews, feedback must actually be sent.
  if (!transport) throw new Error("Feedback email delivery is not configured.");
  // Fixed server-side recipient from configuration: callers cannot turn this into an email relay.
  const recipient = process.env.FEEDBACK_EMAIL || process.env.EMAIL_FROM;
  if (!recipient) throw new Error("Feedback email delivery is not configured. Set FEEDBACK_EMAIL.");
  const categories = { bug: "Bug report", idea: "Idea", general: "General feedback" };
  const result = await transport.sendMail({
    from: getFromAddress(),
    to: recipient,
    ...(params.email ? { replyTo: params.email } : {}),
    subject: `[Headwaters beta] ${categories[params.category]}`,
    text: [
      "New Headwaters beta feedback",
      `Type: ${categories[params.category]}`,
      `Page: ${params.page}`,
      `Tester: ${params.tester}`,
      `Reply email: ${params.email || "Not provided"}`,
      `Submitted: ${new Date().toISOString()}`,
      "",
      params.message,
    ].join("\n"),
    // Feedback is plain text; never interpolate untrusted input as HTML.
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  if (!result.accepted?.length || result.rejected?.length) {
    throw new Error("The mail server did not accept the feedback email.");
  }
}

function getAppUrl(req?: { protocol: string; get(name: string): string | undefined }) {
  if (req) return `${req.protocol}://${req.get("host")}`;
  if (process.env.APP_URL) return process.env.APP_URL;
  return "https://headwaters.app";
}

export async function sendVerificationEmail(
  to: string,
  token: string,
  appUrl: string
): Promise<void> {
  const link = `${appUrl}/verify-email?token=${token}`;
  const html = `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">Verify your email address</h2>
      <p style="color: #444;">Thanks for signing up for Headwaters. Please confirm your email address by clicking the button below.</p>
      <a href="${link}" style="display: inline-block; margin: 16px 0; padding: 12px 24px; background: #166534; color: #fff; border-radius: 6px; text-decoration: none; font-weight: 600;">Verify email</a>
      <p style="color: #888; font-size: 13px;">If you didn't create a Headwaters account, you can safely ignore this email.</p>
      <p style="color: #aaa; font-size: 12px;">Or copy this URL: ${link}</p>
    </div>
  `;

  const transport = createTransport();
  if (!transport) {
    console.log(`[Email] VERIFY EMAIL to ${to}: ${link}`);
    return;
  }

  await transport.sendMail({
    from: getFromAddress(),
    to,
    subject: "Verify your Headwaters email",
    html,
  });
}

export async function sendVerificationStatusEmail(
  to: string,
  params: {
    entryDescription: string;
    previousStatus: string;
    newStatus: string;
    projectName: string;
    projectId: string;
    appUrl: string;
  }
): Promise<void> {
  const projectUrl = `${params.appUrl}/projects/${params.projectId}`;
  const statusLabels: Record<string, string> = {
    unverified: "Unverified",
    internal_review: "Internal Review",
    third_party_verified: "Third-Party Verified",
    assured: "Assured (ISO 14064-3)",
  };
  const prevLabel = statusLabels[params.previousStatus] || params.previousStatus;
  const newLabel = statusLabels[params.newStatus] || params.newStatus;

  const html = `
    <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; color: #1a1a1a;">
      <div style="background: #166534; padding: 24px 32px; border-radius: 8px 8px 0 0;">
        <h1 style="color: #fff; margin: 0; font-size: 20px; font-weight: 700;">Headwaters</h1>
        <p style="color: #bbf7d0; margin: 4px 0 0; font-size: 13px;">Carbon Accounting Platform</p>
      </div>
      <div style="background: #fff; padding: 32px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
        <h2 style="margin: 0 0 16px; font-size: 18px; font-weight: 600;">Verification Status Updated</h2>
        <p style="color: #444; margin: 0 0 20px;">An emission entry's verification status has changed in project <strong>${params.projectName}</strong>.</p>
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px;">
          <tr>
            <td style="padding: 10px 12px; background: #f9fafb; border: 1px solid #e5e7eb; font-size: 13px; color: #6b7280; font-weight: 500; width: 40%;">Entry</td>
            <td style="padding: 10px 12px; background: #f9fafb; border: 1px solid #e5e7eb; font-size: 13px;">${params.entryDescription}</td>
          </tr>
          <tr>
            <td style="padding: 10px 12px; border: 1px solid #e5e7eb; font-size: 13px; color: #6b7280; font-weight: 500;">Previous Status</td>
            <td style="padding: 10px 12px; border: 1px solid #e5e7eb; font-size: 13px;">${prevLabel}</td>
          </tr>
          <tr>
            <td style="padding: 10px 12px; background: #f9fafb; border: 1px solid #e5e7eb; font-size: 13px; color: #6b7280; font-weight: 500;">New Status</td>
            <td style="padding: 10px 12px; background: #f0fdf4; border: 1px solid #e5e7eb; font-size: 13px; font-weight: 600; color: #166534;">${newLabel}</td>
          </tr>
        </table>
        <a href="${projectUrl}" style="display: inline-block; padding: 12px 24px; background: #166534; color: #fff; border-radius: 6px; text-decoration: none; font-weight: 600; font-size: 14px;">View Project</a>
        <p style="color: #9ca3af; font-size: 12px; margin-top: 24px;">You received this because you have verification status change notifications enabled. <a href="${params.appUrl}/settings/notifications" style="color: #166534;">Manage preferences</a></p>
      </div>
    </div>
  `;

  const transport = createTransport();
  if (!transport) {
    console.log(`[Email] VERIFICATION STATUS CHANGE to ${to}: ${params.previousStatus} → ${params.newStatus} for "${params.entryDescription}"`);
    return;
  }

  await transport.sendMail({
    from: getFromAddress(),
    to,
    subject: `Verification status updated — ${params.projectName}`,
    html,
  });
}

export async function sendInvitationEmail(
  to: string,
  orgName: string,
  inviteUrl: string
): Promise<boolean> {
  const html = `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">You've been invited to join ${orgName}</h2>
      <p style="color: #444;">You've been invited to join <strong>${orgName}</strong> on Headwaters, a carbon accounting platform. Click the button below to create your account and get started.</p>
      <a href="${inviteUrl}" style="display: inline-block; margin: 16px 0; padding: 12px 24px; background: #166534; color: #fff; border-radius: 6px; text-decoration: none; font-weight: 600;">Accept invitation</a>
      <p style="color: #888; font-size: 13px;">This invitation expires in 7 days. If you weren't expecting this invitation, you can safely ignore this email.</p>
      <p style="color: #aaa; font-size: 12px;">Or copy this URL: ${inviteUrl}</p>
    </div>
  `;

  const transport = createTransport();
  if (!transport) {
    console.log(`[Email] INVITATION to ${to} for org "${orgName}": ${inviteUrl}`);
    return false;
  }

  try {
    await transport.sendMail({
      from: getFromAddress(),
      to,
      subject: `You've been invited to join ${orgName} on Headwaters`,
      html,
    });
    return true;
  } catch (err) {
    console.error(`[Email] Failed to send invitation to ${to}:`, err);
    return false;
  }
}

export async function sendReportGeneratedEmail(
  to: string,
  params: {
    projectName: string;
    projectId: string;
    appUrl: string;
  }
): Promise<void> {
  const reportUrl = `${params.appUrl}/projects/${params.projectId}`;
  const html = `
    <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; color: #1a1a1a;">
      <div style="background: #166534; padding: 24px 32px; border-radius: 8px 8px 0 0;">
        <h1 style="color: #fff; margin: 0; font-size: 20px; font-weight: 700;">Headwaters</h1>
        <p style="color: #bbf7d0; margin: 4px 0 0; font-size: 13px;">Carbon Accounting Platform</p>
      </div>
      <div style="background: #fff; padding: 32px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
        <h2 style="margin: 0 0 16px; font-size: 18px; font-weight: 600;">GHG Report Generated</h2>
        <p style="color: #444; margin: 0 0 20px;">Your GHG Inventory Report for project <strong>${params.projectName}</strong> has been successfully generated and downloaded.</p>
        <p style="color: #444; margin: 0 0 24px;">You can return to the project at any time to generate an updated report as your data evolves.</p>
        <a href="${reportUrl}" style="display: inline-block; padding: 12px 24px; background: #166534; color: #fff; border-radius: 6px; text-decoration: none; font-weight: 600; font-size: 14px;">View Project</a>
        <p style="color: #9ca3af; font-size: 12px; margin-top: 24px;">You received this because you have report generation notifications enabled. <a href="${params.appUrl}/settings/notifications" style="color: #166534;">Manage preferences</a></p>
      </div>
    </div>
  `;

  const transport = createTransport();
  if (!transport) {
    console.log(`[Email] REPORT GENERATED to ${to}: project "${params.projectName}" (${params.projectId})`);
    return;
  }

  await transport.sendMail({
    from: getFromAddress(),
    to,
    subject: `GHG Report generated — ${params.projectName}`,
    html,
  });
}

export async function sendPasswordResetEmail(
  to: string,
  token: string,
  appUrl: string
): Promise<void> {
  const link = `${appUrl}/reset-password?token=${token}`;
  const html = `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">Reset your password</h2>
      <p style="color: #444;">We received a request to reset the password for your Headwaters account. Click the button below to choose a new password.</p>
      <a href="${link}" style="display: inline-block; margin: 16px 0; padding: 12px 24px; background: #166534; color: #fff; border-radius: 6px; text-decoration: none; font-weight: 600;">Reset password</a>
      <p style="color: #888; font-size: 13px;">This link expires in 1 hour. If you didn't request a password reset, you can safely ignore this email.</p>
      <p style="color: #aaa; font-size: 12px;">Or copy this URL: ${link}</p>
    </div>
  `;

  const transport = createTransport();
  if (!transport) {
    console.log(`[Email] RESET PASSWORD to ${to}: ${link}`);
    return;
  }

  await transport.sendMail({
    from: getFromAddress(),
    to,
    subject: "Reset your Headwaters password",
    html,
  });
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

/** Supplier data request: a link the supplier opens without an account. */
export async function sendSupplierRequestEmail(params: {
  to: string; requester: string; supplierName: string; url: string; message?: string | null; dueDate?: Date | null;
}): Promise<boolean> {
  const { to, requester, supplierName, url, message, dueDate } = params;
  const due = dueDate ? ` by ${dueDate.toLocaleDateString("en-US", { dateStyle: "long" })}` : "";
  const html = `
    <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">${escapeHtml(requester)} has asked ${escapeHtml(supplierName)} for emissions data</h2>
      <p style="color: #444;">${escapeHtml(requester)} is preparing its greenhouse gas inventory and would like your company's emissions figures${escapeHtml(due)}. The form takes about five minutes and asks for the headline numbers in the EFRAG VSME basic module: Scope 1, Scope 2 and revenue, or the emissions you allocate to ${escapeHtml(requester)}.</p>
      ${message ? `<p style="color: #444; border-left: 3px solid #166534; padding-left: 12px;">${escapeHtml(message)}</p>` : ""}
      <a href="${url}" style="display: inline-block; margin: 16px 0; padding: 12px 24px; background: #166534; color: #fff; border-radius: 6px; text-decoration: none; font-weight: 600;">Share emissions data</a>
      <p style="color: #888; font-size: 13px;">No account needed. Only ${escapeHtml(requester)} sees your answer.</p>
      <p style="color: #aaa; font-size: 12px;">Or copy this URL: ${url}</p>
    </div>`;
  const transport = createTransport();
  if (!transport) {
    console.log(`[Email] SUPPLIER REQUEST to ${to}: ${url}`);
    return false;
  }
  try {
    await transport.sendMail({ from: getFromAddress(), to, subject: `${requester} requests your emissions data`, html });
    return true;
  } catch (err) {
    console.error(`[Email] Failed to send supplier request to ${to}:`, err);
    return false;
  }
}

/** Data collection task: first assignment or a scheduled reminder. */
export async function sendDataTaskEmail(params: {
  to: string; kind: "assigned" | "upcoming" | "due" | "overdue" | "nudge"; requester: string; assigneeName?: string | null;
  title: string; details?: string | null; projectName: string; url: string; dueDate?: Date | null;
}): Promise<boolean> {
  const { to, kind, requester, assigneeName, title, details, projectName, url, dueDate } = params;
  const due = dueDate ? dueDate.toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" }) : null;
  const lead = {
    assigned: `${requester} needs the following for the ${projectName} greenhouse gas inventory${due ? `, by ${due}` : ""}.`,
    upcoming: `A reminder that ${requester} needs this by ${due}.`,
    due: `This is due today for ${requester}'s ${projectName} inventory.`,
    overdue: `This was due ${due}. ${requester} still needs it to finish the ${projectName} inventory.`,
    nudge: `${requester} is still waiting on this for the ${projectName} inventory.`,
  }[kind];
  const subject = kind === "assigned" ? `Data request from ${requester}: ${title}` : kind === "overdue" ? `Overdue: ${title}` : `Reminder: ${title}`;
  const html = `
    <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto;">
      <p style="color: #444;">${assigneeName ? `Hi ${escapeHtml(assigneeName)},` : "Hello,"}</p>
      <p style="color: #444;">${escapeHtml(lead)}</p>
      <div style="border-left: 3px solid #166534; padding-left: 12px; margin: 16px 0;">
        <p style="color: #1a1a1a; font-weight: 600; margin: 0;">${escapeHtml(title)}</p>
        ${details ? `<p style="color: #444; margin: 6px 0 0;">${escapeHtml(details)}</p>` : ""}
      </div>
      <a href="${url}" style="display: inline-block; margin: 8px 0 16px; padding: 12px 24px; background: #166534; color: #fff; border-radius: 6px; text-decoration: none; font-weight: 600;">Send the information</a>
      <p style="color: #888; font-size: 13px;">No account needed. Answering through the link stops these reminders.</p>
      <p style="color: #aaa; font-size: 12px;">Or copy this URL: ${url}</p>
    </div>`;
  const transport = createTransport();
  if (!transport) {
    console.log(`[Email] DATA TASK (${kind}) to ${to}: ${url}`);
    return false;
  }
  try {
    await transport.sendMail({ from: getFromAddress(), to, subject, html });
    return true;
  } catch (err) {
    console.error(`[Email] Failed to send data task ${kind} to ${to}:`, err);
    return false;
  }
}

/** Client portal invitation: a client contact gets read access to their own inventories. */
export async function sendPortalInviteEmail(params: { to: string; firm: string; clientName: string; url: string }): Promise<boolean> {
  const { to, firm, clientName, url } = params;
  const html = `
    <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">${escapeHtml(firm)} invited you to the ${escapeHtml(clientName)} carbon portal</h2>
      <p style="color: #444;">See your greenhouse gas inventories by year, download disclosure reports, and answer the data requests ${escapeHtml(firm)} sends you, all in one place.</p>
      <a href="${url}" style="display: inline-block; margin: 16px 0; padding: 12px 24px; background: #166534; color: #fff; border-radius: 6px; text-decoration: none; font-weight: 600;">Create your login</a>
      <p style="color: #888; font-size: 13px;">This invitation expires in 14 days. You will see ${escapeHtml(clientName)}'s results only.</p>
      <p style="color: #aaa; font-size: 12px;">Or copy this URL: ${url}</p>
    </div>`;
  const transport = createTransport();
  if (!transport) { console.log(`[Email] PORTAL INVITE to ${to}: ${url}`); return false; }
  try {
    await transport.sendMail({ from: getFromAddress(), to, subject: `${firm} invited you to your carbon portal`, html });
    return true;
  } catch (err) {
    console.error(`[Email] Failed to send portal invite to ${to}:`, err);
    return false;
  }
}
