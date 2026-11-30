import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { mockAuthMiddleware, type TestUser } from "./test-helpers";
const send = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("../../server/email", () => ({ sendBetaFeedbackEmail: send }));
const { registerFeedbackRoutes } = await import("../../server/feedback");
function appFor(user: TestUser | null = null) {
  const app = express();
  app.use(express.json());
  app.use(mockAuthMiddleware(user));
  registerFeedbackRoutes(app);
  return app;
}
const feedback = { category: "bug", message: "The save button is confusing.", page: "/projects/example" };
beforeEach(() => send.mockReset().mockResolvedValue(undefined));

describe("beta feedback", () => {
  it("sends visitor feedback from public pages", async () => {
    const result = await request(appFor()).post("/api/feedback").send(feedback);
    expect(result.status).toBe(200);
    expect(send).toHaveBeenCalledWith({ ...feedback, tester: "Anonymous visitor", email: undefined });
  });

  it.each(["admin", "editor", "viewer"])("accepts %s feedback with verified account identity", async (role) => {
    const user = { id: "tester", username: "tester@example.com", emailVerified: true, role } as TestUser;
    const result = await request(appFor(user)).post("/api/feedback").send(feedback);
    expect(result.status).toBe(200);
    expect(send.mock.calls[0][0]).toMatchObject({ tester: user.username, email: user.username });
  });

  it("allows unverified testers to report problems without treating their email as verified", async () => {
    const user = { id: "tester", username: "tester@example.com", emailVerified: false } as TestUser;
    expect((await request(appFor(user)).post("/api/feedback").send(feedback)).status).toBe(200);
    expect(send.mock.calls[0][0].email).toBeUndefined();
  });

  it("accepts an optional reply email and trims the feedback", async () => {
    expect((await request(appFor()).post("/api/feedback").send({
      ...feedback, message: "  My suggestion  ", email: "reply@example.com",
    })).status).toBe(200);
    expect(send.mock.calls[0][0]).toMatchObject({ message: "My suggestion", email: "reply@example.com" });
  });

  it.each([
    { message: "" }, { message: "    " }, { message: "a".repeat(5001) },
    { category: "unknown" }, { email: "not-email" },
    { page: "/reset-password?token=secret" }, { page: "/page#secret" },
    { page: "https://another.example" }, { page: "//another.example" },
    { page: "/path\ninjection" }, { to: "attacker@example.com" },
  ])("rejects invalid input and private URL details %j", async (patch) => {
    expect((await request(appFor()).post("/api/feedback").send({ ...feedback, ...patch })).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });

  it("does not claim success when delivery fails", async () => {
    send.mockRejectedValueOnce(new Error("smtp failed"));
    const response = await request(appFor()).post("/api/feedback").send(feedback);
    expect(response.status).toBe(503);
    expect(response.body.message).toContain("could not be sent");
  });

  it("throttles repeated submissions", async () => {
    const app = appFor();
    for (let i = 0; i < 5; i++) expect((await request(app).post("/api/feedback").send(feedback)).status).toBe(200);
    const result = await request(app).post("/api/feedback").send(feedback);
    expect(result.status).toBe(429);
    expect(result.headers["retry-after"]).toBeDefined();
    expect(send).toHaveBeenCalledTimes(5);
  });

  it("blocks cross-site submissions", async () => {
    expect((await request(appFor()).post("/api/feedback").set("Sec-Fetch-Site", "cross-site").send(feedback)).status).toBe(403);
    expect(send).not.toHaveBeenCalled();
  });
});
