import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActivityInputGuidance, ActivityConversion } from "../../client/src/components/activity-input-guidance";
import { SCOPE_STEPS } from "../../client/src/lib/guided-questions";
import { questionForCountry } from "../../client/src/lib/activity-guidance";

describe("US input explanations", () => {
  it("explains source, destination, calculation use and correction for every guided input", () => {
    for (const scope of SCOPE_STEPS) {
      for (const q of scope.questions) {
        const html = renderToStaticMarkup(createElement(ActivityInputGuidance, { question: questionForCountry(q, "US"), scope: scope.scope }));
        for (const phrase of ["Where to find it", "Where it goes", "How it is used", "Review or correct", `Scope ${scope.scope}`, "estimates", "reports"]) expect(html).toContain(phrase);
      }
    }
  });
  it("shows the conversion without renaming the published factor", () => {
    const html = renderToStaticMarkup(createElement(ActivityConversion, { quantity: 10, unit: "US gallons", factorUnit: "kgCO2e/litre" }));
    expect(html).toContain("37.854");
    expect(html).toContain("published factor is unchanged");
  });
  it("shows an actionable warning for incompatible dimensions", () => {
    const html = renderToStaticMarkup(createElement(ActivityConversion, { quantity: 10, unit: "miles", factorUnit: "kgCO2e/litre" }));
    expect(html).toContain('role="alert"');
    expect(html).toContain("Cannot convert");
  });
});
