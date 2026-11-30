import { describe, it, expect, vi, beforeEach } from "vitest";

const createMock = vi.fn();

class FakeAnthropic {
  messages = { create: createMock };
  constructor(_opts: unknown) {}
}

vi.mock("@anthropic-ai/sdk", () => ({ default: FakeAnthropic }));

const { getAssistantReply } = await import("../../server/assistant");

beforeEach(() => {
  createMock.mockReset();
});

describe("getAssistantReply", () => {
  it("returns the trimmed text content from a successful response", async () => {
    createMock.mockResolvedValue({
      content: [{ type: "text", text: "  Scope 1 is direct emissions.  " }],
    });
    const reply = await getAssistantReply([{ role: "user", content: "What is Scope 1?" }]);
    expect(reply).toBe("Scope 1 is direct emissions.");
  });

  it("passes the system prompt, model, and mapped messages to the SDK", async () => {
    createMock.mockResolvedValue({ content: [{ type: "text", text: "ok" }] });
    await getAssistantReply([
      { role: "user", content: "hi" },
      { role: "assistant", content: "hello" },
      { role: "user", content: "more" },
    ]);
    expect(createMock).toHaveBeenCalledTimes(1);
    const arg = createMock.mock.calls[0][0];
    expect(arg.model).toBe("claude-sonnet-4-5");
    expect(typeof arg.system).toBe("string");
    expect(arg.system.length).toBeGreaterThan(0);
    expect(arg.messages).toEqual([
      { role: "user", content: "hi" },
      { role: "assistant", content: "hello" },
      { role: "user", content: "more" },
    ]);
  });

  it("returns a fallback message when the response has no text block", async () => {
    createMock.mockResolvedValue({ content: [{ type: "tool_use" }] });
    const reply = await getAssistantReply([{ role: "user", content: "hi" }]);
    expect(reply).toMatch(/couldn't generate a response/i);
  });

  it("returns a fallback message when content is empty", async () => {
    createMock.mockResolvedValue({ content: [] });
    const reply = await getAssistantReply([{ role: "user", content: "hi" }]);
    expect(reply).toMatch(/couldn't generate a response/i);
  });

  it("propagates errors thrown by the SDK", async () => {
    createMock.mockRejectedValue(new Error("upstream down"));
    await expect(getAssistantReply([{ role: "user", content: "hi" }])).rejects.toThrow("upstream down");
  });
});
