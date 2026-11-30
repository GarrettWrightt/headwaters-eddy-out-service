import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const messagesCreate = vi.fn();
const anthropicCtor = vi.fn();

vi.mock("@anthropic-ai/sdk", () => {
  class FakeAnthropic {
    messages = { create: messagesCreate };
    constructor(opts: unknown) {
      anthropicCtor(opts);
    }
  }
  return { default: FakeAnthropic };
});

let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.resetModules();
  messagesCreate.mockReset();
  anthropicCtor.mockClear();
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  errorSpy.mockRestore();
});

function textResponse(text: string) {
  return { content: [{ type: "text", text }] };
}

describe("pdf-analyzer", () => {
  it("analyzePDFBuffer parses a JSON entries response", async () => {
    messagesCreate.mockResolvedValue(
      textResponse(
        JSON.stringify({
          entries: [
            {
              description: "Office electricity",
              scope: 2,
              scopeCategory: "purchased_electricity",
              activityData: 1234.5,
              activityUnit: "kWh",
              dataQuality: "measured",
              confidence: "high",
              extractedFrom: "1,234 kWh",
              evidenceReference: "Invoice 42",
              notes: "Q1",
              totalCo2e: 500,
              customEmissionFactor: 0.4,
              customFactorSource: "EPA 2024",
            },
          ],
        })
      )
    );
    const { analyzePDFBuffer } = await import("../../server/pdf-analyzer");
    const out = await analyzePDFBuffer(Buffer.from("pdf"), "bill.pdf");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      description: "Office electricity",
      scope: 2,
      scopeCategory: "purchased_electricity",
      activityData: 1234.5,
      activityUnit: "kWh",
      totalCo2e: 500,
      customEmissionFactor: 0.4,
      customFactorSource: "EPA 2024",
      dataQuality: "measured",
      confidence: "high",
      evidenceReference: "Invoice 42",
      notes: "Q1",
    });
    expect(messagesCreate).toHaveBeenCalledWith(
      expect.objectContaining({ model: expect.stringContaining("claude") })
    );
  });

  it("analyzePDFBuffer strips markdown code fences before parsing", async () => {
    messagesCreate.mockResolvedValue(
      textResponse(
        "```json\n" +
          JSON.stringify({
            entries: [
              {
                description: "Gas",
                scope: 1,
                scopeCategory: "stationary_combustion",
                activityData: 500,
                activityUnit: "therms",
                dataQuality: "measured",
                confidence: "medium",
                extractedFrom: "500 therms",
              },
            ],
          }) +
          "\n```"
      )
    );
    const { analyzePDFBuffer } = await import("../../server/pdf-analyzer");
    const out = await analyzePDFBuffer(Buffer.from("pdf"), "bill.pdf");
    expect(out).toHaveLength(1);
    expect(out[0].activityUnit).toBe("therms");
  });

  it("analyzePDFBuffer returns [] for non-text content", async () => {
    messagesCreate.mockResolvedValue({ content: [{ type: "tool_use" }] });
    const { analyzePDFBuffer } = await import("../../server/pdf-analyzer");
    const out = await analyzePDFBuffer(Buffer.from("pdf"), "x.pdf");
    expect(out).toEqual([]);
  });

  it("analyzePDFBuffer returns [] when JSON is invalid (and logs error)", async () => {
    messagesCreate.mockResolvedValue(textResponse("not json at all"));
    const { analyzePDFBuffer } = await import("../../server/pdf-analyzer");
    const out = await analyzePDFBuffer(Buffer.from("pdf"), "x.pdf");
    expect(out).toEqual([]);
    expect(errorSpy).toHaveBeenCalled();
  });

  it("analyzePDFBuffer accepts a top-level array shape", async () => {
    messagesCreate.mockResolvedValue(
      textResponse(
        JSON.stringify([
          {
            description: "A",
            scope: 3,
            scopeCategory: "cat6_business_travel",
            activityData: 1000,
            activityUnit: "km",
            dataQuality: "estimated",
            confidence: "low",
            extractedFrom: "1000 km",
          },
        ])
      )
    );
    const { analyzePDFBuffer } = await import("../../server/pdf-analyzer");
    const out = await analyzePDFBuffer(Buffer.from("pdf"), "x.pdf");
    expect(out).toHaveLength(1);
    expect(out[0].scope).toBe(3);
  });

  it("analyzePDFBuffer applies safe defaults for malformed entries", async () => {
    messagesCreate.mockResolvedValue(
      textResponse(JSON.stringify({ entries: [{}] }))
    );
    const { analyzePDFBuffer } = await import("../../server/pdf-analyzer");
    const out = await analyzePDFBuffer(Buffer.from("pdf"), "x.pdf");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      description: "Unnamed activity",
      scope: 1,
      scopeCategory: "stationary_combustion",
      activityData: 0,
      activityUnit: "units",
      dataQuality: "measured",
      confidence: "medium",
      extractedFrom: "",
    });
    expect(out[0].totalCo2e).toBeUndefined();
    expect(out[0].customEmissionFactor).toBeUndefined();
    expect(out[0].customFactorSource).toBeUndefined();
    expect(out[0].evidenceReference).toBeUndefined();
    expect(out[0].notes).toBeUndefined();
  });

  it("analyzePDFBuffer falls back to data field when entries is missing", async () => {
    messagesCreate.mockResolvedValue(
      textResponse(
        JSON.stringify({
          data: [
            {
              description: "X",
              scope: "2",
              scopeCategory: "purchased_electricity",
              activityData: "750",
              activityUnit: "kWh",
              dataQuality: "weird",
              confidence: "extreme",
              extractedFrom: "750 kWh",
            },
          ],
        })
      )
    );
    const { analyzePDFBuffer } = await import("../../server/pdf-analyzer");
    const out = await analyzePDFBuffer(Buffer.from("pdf"), "x.pdf");
    expect(out).toHaveLength(1);
    expect(out[0].activityData).toBe(750);
    // Invalid enums should be normalized
    expect(out[0].dataQuality).toBe("measured");
    expect(out[0].confidence).toBe("medium");
  });

  it("analyzePDFText sends a text-only prompt and parses the response", async () => {
    messagesCreate.mockResolvedValue(
      textResponse(
        JSON.stringify({
          entries: [
            {
              description: "Diesel",
              scope: 1,
              scopeCategory: "mobile_combustion",
              activityData: 200,
              activityUnit: "L",
              dataQuality: "calculated",
              confidence: "high",
              extractedFrom: "200 L",
            },
          ],
        })
      )
    );
    const longText = "x".repeat(20000);
    const { analyzePDFText } = await import("../../server/pdf-analyzer");
    const out = await analyzePDFText(longText, "fleet.pdf");
    expect(out).toHaveLength(1);
    const callArgs = messagesCreate.mock.calls[0][0];
    const userMsg = callArgs.messages[0].content as string;
    // Prompt is truncated to 16k chars of input text
    expect(userMsg.length).toBeLessThan(longText.length + 1000);
    expect(userMsg).toContain("fleet.pdf");
  });

  it("getClient is constructed with env-provided base URL", async () => {
    process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY = "test-anthropic";
    process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL = "https://anthropic.test";
    messagesCreate.mockResolvedValue(textResponse("{}"));
    const { analyzePDFText } = await import("../../server/pdf-analyzer");
    await analyzePDFText("hi", "x.pdf");
    expect(anthropicCtor).toHaveBeenCalledWith(
      expect.objectContaining({
        apiKey: "test-anthropic",
        baseURL: "https://anthropic.test",
      })
    );
  });
});
