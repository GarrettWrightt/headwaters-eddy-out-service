import { describe, it, expect } from "vitest";
import { categoryGuides, classifyIndustry, parseScreeningReason, screenCategories, screeningDecision, type Criterion } from "../../shared/scope3-screening";
import { scopeCategories } from "../../shared/schema";

describe("Scope 3 screening", () => {
  it("covers all 15 categories", () => {
    expect(categoryGuides.map((g) => g.key)).toEqual(scopeCategories[3].map((c) => c.key));
  });

  it("classifies free-text industries", () => {
    expect(classifyIndustry("Manufacturing")).toBe("manufacturing");
    expect(classifyIndustry("Hospitality")).toBe("hospitality");
    expect(classifyIndustry("Transportation & Logistics")).toBe("transport");
    expect(classifyIndustry("Boutique law firm")).toBe("professional_services");
    expect(classifyIndustry("Regional bank")).toBe("finance");
    expect(classifyIndustry(null)).toBe("other");
  });

  it("suggests likelihood by industry and marks recorded categories", () => {
    const fin = screenCategories("finance", { cat6_business_travel: 20 });
    expect(fin.find((c) => c.key === "cat15_investments")!.likelihood).toBe("likely");
    expect(fin.find((c) => c.key === "cat11_use_of_sold")!.likelihood).toBe("unlikely");
    expect(fin.find((c) => c.key === "cat6_business_travel")).toMatchObject({ likelihood: "likely", shareOfScope3: 1 });
    expect(screenCategories("manufacturing", {}).find((c) => c.key === "cat11_use_of_sold")!.likelihood).toBe("likely");
  });

  it("turns answers into boundary decisions with audit-ready reasons", () => {
    expect(screeningDecision([], null, "", false)).toMatchObject({ status: "not_relevant" });
    const yes = screeningDecision(["size", "influence"], "Spend-based", "Top 20 suppliers cover 80% of spend.", false);
    expect(yes.status).toBe("applicable");
    expect(yes.reason).toBe("Screened as relevant: size, influence. Planned method: Spend-based. Top 20 suppliers cover 80% of spend.");
    expect(screeningDecision(["risk"], null, "", true).status).toBe("excluded");
  });

  it("records a plain yes (applies, no criteria ticked) as applicable", () => {
    const yes = screeningDecision([], null, "", false, true);
    expect(yes.status).toBe("applicable");
    expect(yes.reason).toBe("Screened as relevant.");
    const yesMethod = screeningDecision([], "Spend-based", "We buy flour and packaging.", false, true);
    expect(yesMethod.status).toBe("applicable");
    expect(yesMethod.reason).toBe("Screened as relevant. Planned method: Spend-based. We buy flour and packaging.");
    // A plain yes can still be excluded.
    expect(screeningDecision([], null, "Immaterial this year.", true, true).status).toBe("excluded");
  });

  it("round-trips a plain yes with method and note", () => {
    const { reason } = screeningDecision([], "Spend-based", "We buy flour and packaging.", false, true);
    expect(parseScreeningReason(reason)).toEqual({ criteria: [], method: "Spend-based", note: "We buy flour and packaging.", excluded: false });
  });

  it("round-trips an excluded answer that has no ticked criteria", () => {
    const { reason } = screeningDecision([], null, "Leaving it out this year.", true, true);
    expect(parseScreeningReason(reason)).toEqual({ criteria: [], method: null, note: "Leaving it out this year.", excluded: true });
  });

  it("still reads the legacy not-relevant wording", () => {
    const legacy = "Screened: meets none of the GHG Protocol relevance criteria (size, influence, risk, stakeholders, outsourcing, sector guidance). We sell services only.";
    expect(parseScreeningReason(legacy)).toEqual({ criteria: [], method: null, note: "We sell services only.", excluded: false });
  });

  describe("parseScreeningReason (reopen a saved screening answer)", () => {
    const roundTrip = (criteria: Criterion[], method: string | null, note: string, excluded: boolean) => {
      const { reason } = screeningDecision(criteria, method, note, excluded);
      return parseScreeningReason(reason);
    };

    it("recovers criteria, method and note for a relevant answer", () => {
      expect(roundTrip(["size", "influence"], "Spend-based", "Top 20 suppliers cover 80% of spend.", false)).toEqual({
        criteria: ["size", "influence"], method: "Spend-based", note: "Top 20 suppliers cover 80% of spend.", excluded: false,
      });
    });

    it("recovers a relevant answer with no note", () => {
      expect(roundTrip(["risk"], "Supplier-specific", "", false)).toEqual({
        criteria: ["risk"], method: "Supplier-specific", note: "", excluded: false,
      });
    });

    it("does not re-tick a criterion whose label appears only inside the note", () => {
      // The note mentions "influence" but the user only ticked Size.
      const parsed = roundTrip(["size"], "Spend-based", "We may gain influence over suppliers later.", false);
      expect(parsed.criteria).toEqual(["size"]);
      expect(parsed.note).toBe("We may gain influence over suppliers later.");
      expect(parsed.method).toBe("Spend-based");
    });

    it("recovers an excluded answer and drops the auto-generated default note", () => {
      const parsed = roundTrip(["risk", "stakeholders"], "Spend-based", "", true);
      expect(parsed).toEqual({ criteria: ["risk", "stakeholders"], method: null, note: "", excluded: true });
    });

    it("recovers an excluded answer with a real note", () => {
      const parsed = roundTrip(["risk"], null, "Immaterial this year; include in 2026.", true);
      expect(parsed).toMatchObject({ excluded: true, criteria: ["risk"], note: "Immaterial this year; include in 2026." });
    });

    it("recovers a not-relevant answer with its note", () => {
      const parsed = roundTrip([], null, "We sell services only.", false);
      expect(parsed).toEqual({ criteria: [], method: null, note: "We sell services only.", excluded: false });
    });

    it("recovers every criterion label, including the multi-word one", () => {
      const all: Criterion[] = ["size", "influence", "risk", "stakeholders", "outsourcing", "sector"];
      expect(roundTrip(all, "Supplier-specific", "", false).criteria).toEqual(all);
    });

    it("returns empty inputs for unrecognised or empty text", () => {
      expect(parseScreeningReason(undefined)).toEqual({ criteria: [], method: null, note: "", excluded: false });
      expect(parseScreeningReason("Some free-form note a human typed.")).toEqual({ criteria: [], method: null, note: "", excluded: false });
    });
  });
});
