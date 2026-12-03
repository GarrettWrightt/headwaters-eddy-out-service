import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const sendMailMock = vi.fn(async () => ({ accepted: ["x@y.z"], rejected: [] }));
const createTransportMock = vi.fn(() => ({ sendMail: sendMailMock }));

describe("beta feedback email", () => {
  const feedback = {
    category: "bug" as const,
    message: "<script>untrusted text</script>",
    page: "/projects/example",
    tester: "Beta tester",
    email: "reply@example.com",
  };

  it("uses the configured recipient, reply address, and plain text with page context", async () => {
    process.env.SMTP_USER = "smtp@example.com";
    process.env.SMTP_PASS = "test-smtp-password";
    process.env.FEEDBACK_EMAIL = "feedback@example.com";
    const { sendBetaFeedbackEmail } = await import("../../server/email");
    await sendBetaFeedbackEmail(feedback);
    expect(sendMailMock).toHaveBeenCalledWith(expect.objectContaining({
      to: "feedback@example.com",
      replyTo: "reply@example.com",
      subject: "[Headwaters beta] Bug report",
      text: expect.stringContaining("Page: /projects/example"),
      disableFileAccess: true,
      disableUrlAccess: true,
    }));
    expect((sendMailMock.mock.calls[0] as unknown as [Record<string, unknown>])[0].html).toBeUndefined();
  });

  it("fails instead of claiming a console-only message was delivered", async () => {
    delete process.env.SENDGRID_API_KEY;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    const { sendBetaFeedbackEmail } = await import("../../server/email");
    await expect(sendBetaFeedbackEmail(feedback)).rejects.toThrow("not configured");
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it("fails when no feedback recipient is configured", async () => {
    process.env.SMTP_USER = "smtp@example.com";
    process.env.SMTP_PASS = "test-smtp-password";
    delete process.env.FEEDBACK_EMAIL;
    delete process.env.EMAIL_FROM;
    const { sendBetaFeedbackEmail } = await import("../../server/email");
    await expect(sendBetaFeedbackEmail(feedback)).rejects.toThrow("Set FEEDBACK_EMAIL");
    process.env.FEEDBACK_EMAIL = "feedback@example.com";
  });

  it("fails if the SMTP server rejects the recipient", async () => {
    process.env.SMTP_USER = "smtp@example.com";
    process.env.SMTP_PASS = "test-smtp-password";
    sendMailMock.mockResolvedValueOnce({ accepted: [], rejected: ["feedback@example.com"] });
    const { sendBetaFeedbackEmail } = await import("../../server/email");
    await expect(sendBetaFeedbackEmail(feedback)).rejects.toThrow("did not accept");
  });
});

vi.mock("nodemailer", () => ({
  default: { createTransport: (...args: unknown[]) => createTransportMock(...args) },
}));

let originalKey: string | undefined;
let originalFrom: string | undefined;
let originalSmtpUser: string | undefined;
let originalSmtpPass: string | undefined;
let logSpy: ReturnType<typeof vi.spyOn>;
let warnSpy: ReturnType<typeof vi.spyOn>;
let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  originalKey = process.env.SENDGRID_API_KEY;
  originalFrom = process.env.EMAIL_FROM;
  originalSmtpUser = process.env.SMTP_USER;
  originalSmtpPass = process.env.SMTP_PASS;
  sendMailMock.mockClear();
  createTransportMock.mockClear();
  logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  if (originalKey === undefined) delete process.env.SENDGRID_API_KEY;
  else process.env.SENDGRID_API_KEY = originalKey;
  if (originalFrom === undefined) delete process.env.EMAIL_FROM;
  else process.env.EMAIL_FROM = originalFrom;
  if (originalSmtpUser === undefined) delete process.env.SMTP_USER;
  else process.env.SMTP_USER = originalSmtpUser;
  if (originalSmtpPass === undefined) delete process.env.SMTP_PASS;
  else process.env.SMTP_PASS = originalSmtpPass;
  logSpy.mockRestore();
  warnSpy.mockRestore();
  errorSpy.mockRestore();
});

describe("email module — no SENDGRID_API_KEY", () => {
  beforeEach(() => {
    delete process.env.SENDGRID_API_KEY;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
  });

  it("fails explicitly without a production transport instead of logging verification links", async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const { sendVerificationEmail } = await import("../../server/email");
      await expect(sendVerificationEmail("tester@example.test", "private-token", "https://beta.example.test"))
        .rejects.toThrow("Email delivery is not configured");
      expect(logSpy).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previous;
    }
  });

  it("sendVerificationEmail logs and skips when no API key", async () => {
    const { sendVerificationEmail } = await import("../../server/email");
    await sendVerificationEmail("user@example.com", "tok-1", "https://example.com");
    expect(sendMailMock).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalledWith(
      expect.stringContaining("VERIFY EMAIL to user@example.com")
    );
  });

  it("sendVerificationStatusEmail logs and skips when no API key", async () => {
    const { sendVerificationStatusEmail } = await import("../../server/email");
    await sendVerificationStatusEmail("user@example.com", {
      entryDescription: "Building electricity Q1",
      previousStatus: "unverified",
      newStatus: "third_party_verified",
      projectName: "Project A",
      projectId: "proj-1",
      appUrl: "https://example.com",
    });
    expect(sendMailMock).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalledWith(
      expect.stringContaining("VERIFICATION STATUS CHANGE")
    );
  });

  it("sendInvitationEmail returns false and logs when no API key", async () => {
    const { sendInvitationEmail } = await import("../../server/email");
    const result = await sendInvitationEmail("user@example.com", "Acme", "https://example.com/i/1");
    expect(result).toBe(false);
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it("sendReportGeneratedEmail logs and skips when no API key", async () => {
    const { sendReportGeneratedEmail } = await import("../../server/email");
    await sendReportGeneratedEmail("user@example.com", {
      projectName: "Project A",
      projectId: "proj-1",
      appUrl: "https://example.com",
    });
    expect(sendMailMock).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining("REPORT GENERATED"));
  });

  it("sendPasswordResetEmail logs and skips when no API key", async () => {
    const { sendPasswordResetEmail } = await import("../../server/email");
    await sendPasswordResetEmail("user@example.com", "reset-tok", "https://example.com");
    expect(sendMailMock).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalledWith(
      expect.stringContaining("RESET PASSWORD to user@example.com")
    );
  });
});

describe("email module — with SENDGRID_API_KEY", () => {
  beforeEach(() => {
    process.env.SENDGRID_API_KEY = "SG.test-key";
    process.env.EMAIL_FROM = "noreply@test.app";
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
  });

  it("sendVerificationEmail dispatches via nodemailer", async () => {
    const { sendVerificationEmail } = await import("../../server/email");
    await sendVerificationEmail("u@e.com", "abc", "https://app.test");
    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({ host: "smtp.sendgrid.net", port: 587 })
    );
    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "noreply@test.app",
        to: "u@e.com",
        subject: expect.stringMatching(/verify/i),
        html: expect.stringContaining("https://app.test/verify-email?token=abc"),
      })
    );
  });

  it("sendVerificationStatusEmail dispatches and uses status labels", async () => {
    const { sendVerificationStatusEmail } = await import("../../server/email");
    await sendVerificationStatusEmail("u@e.com", {
      entryDescription: "desc",
      previousStatus: "unverified",
      newStatus: "assured",
      projectName: "Proj",
      projectId: "p1",
      appUrl: "https://app.test",
    });
    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "u@e.com",
        subject: expect.stringContaining("Proj"),
        html: expect.stringContaining("Assured (ISO 14064-3)"),
      })
    );
  });

  it("sendVerificationStatusEmail falls back to raw status when unknown", async () => {
    const { sendVerificationStatusEmail } = await import("../../server/email");
    await sendVerificationStatusEmail("u@e.com", {
      entryDescription: "desc",
      previousStatus: "weird_state",
      newStatus: "another_state",
      projectName: "Proj",
      projectId: "p1",
      appUrl: "https://app.test",
    });
    const html = sendMailMock.mock.calls[0]?.[0]?.html as string;
    expect(html).toContain("weird_state");
    expect(html).toContain("another_state");
  });

  it("sendInvitationEmail returns true on success", async () => {
    const { sendInvitationEmail } = await import("../../server/email");
    const result = await sendInvitationEmail("u@e.com", "Acme", "https://app.test/invite/x");
    expect(result).toBe(true);
    expect(sendMailMock).toHaveBeenCalled();
  });

  it("sendInvitationEmail returns false when transport throws", async () => {
    sendMailMock.mockRejectedValueOnce(new Error("smtp boom"));
    const { sendInvitationEmail } = await import("../../server/email");
    const result = await sendInvitationEmail("u@e.com", "Acme", "https://app.test/invite/x");
    expect(result).toBe(false);
    expect(errorSpy).toHaveBeenCalled();
  });

  it("sendReportGeneratedEmail dispatches via nodemailer", async () => {
    const { sendReportGeneratedEmail } = await import("../../server/email");
    await sendReportGeneratedEmail("u@e.com", {
      projectName: "Proj",
      projectId: "p1",
      appUrl: "https://app.test",
    });
    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: expect.stringContaining("Proj"),
        html: expect.stringContaining("https://app.test/projects/p1"),
      })
    );
  });

  it("sendPasswordResetEmail dispatches via nodemailer", async () => {
    const { sendPasswordResetEmail } = await import("../../server/email");
    await sendPasswordResetEmail("u@e.com", "rtok", "https://app.test");
    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        html: expect.stringContaining("https://app.test/reset-password?token=rtok"),
      })
    );
  });

  it("uses default EMAIL_FROM when not configured", async () => {
    delete process.env.EMAIL_FROM;
    delete process.env.SMTP_USER;
    const { sendVerificationEmail } = await import("../../server/email");
    await sendVerificationEmail("u@e.com", "tok", "https://app.test");
    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({ from: "noreply@headwaters.app" })
    );
  });
});
