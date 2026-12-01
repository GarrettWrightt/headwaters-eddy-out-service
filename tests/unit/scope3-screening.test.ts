import { describe, it, expect } from "vitest";
import { categoryGuides, classifyIndustry, screenCategories, screeningDecision } from "../../shared/scope3-screening";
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
});
