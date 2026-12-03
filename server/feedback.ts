import type { Express } from "express";
import { z } from "zod";
import { createRateLimiter, protectBrowserWrites } from "./request-protection";
import { sendBetaFeedbackEmail } from "./email";

const feedbackSchema = z.object({
  category: z.enum(["bug", "idea", "general"]),
  message: z.string().trim().min(1, "Please enter your feedback.").max(5000),
  // Never email query strings or fragments: login/reset links can contain tokens.
  page: z.string().max(512).regex(/^\/(?!\/)[^\r\n?#]*$/, "Send only the page path."),
  email: z.string().trim().max(254).email().optional(),
}).strict();

export function registerFeedbackRoutes(app: Express) {
  // Available before login and email verification so testers can report access
  // problems too. Always throttle, including tests; this endpoint sends email.
  app.post("/api/feedback", protectBrowserWrites, createRateLimiter(5, 15 * 60 * 1000), async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const parsed = feedbackSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0].message });
    const user = req.isAuthenticated?.() ? req.user as Express.User & {
      username?: string; email?: string; emailVerified?: boolean;
    } : undefined;
    const verifiedEmail = user?.emailVerified ? z.string().email().safeParse(user.email || user.username) : undefined;
    try {
      await sendBetaFeedbackEmail({
        ...parsed.data,
        email: parsed.data.email || (verifiedEmail?.success ? verifiedEmail.data : undefined),
        tester: user?.username || "Anonymous visitor",
      });
      res.json({ message: "Feedback sent. Thank you!" });
    } catch {
      // Do not log message bodies, email credentials, or provider responses.
      console.error("[Feedback] Email delivery failed.");
      res.status(503).json({ message: "Your feedback could not be sent. Please try again shortly; your draft is still here." });
    }
  });
}
