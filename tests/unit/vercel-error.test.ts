import { describe, it, expect } from "vitest";
import { describeError } from "../../server/vercel";

describe("describeError", () => {
  it("uses name and message for Error instances", () => {
    expect(describeError(new TypeError("boom"))).toBe("TypeError: boom");
  });

  it("reads a message field off a plain object instead of [object Object]", () => {
    expect(describeError({ message: "connect ECONNREFUSED" })).toBe("connect ECONNREFUSED");
  });

  it("stringifies a plain object that has no message", () => {
    expect(describeError({ code: "57P01", severity: "FATAL" })).toBe(
      '{"code":"57P01","severity":"FATAL"}',
    );
  });

  it("falls back to String() for primitives", () => {
    expect(describeError("plain string")).toBe("plain string");
    expect(describeError(42)).toBe("42");
  });

  it("never returns the unhelpful [object Object] for object errors", () => {
    expect(describeError({ nested: { a: 1 } })).not.toBe("[object Object]");
  });
});
