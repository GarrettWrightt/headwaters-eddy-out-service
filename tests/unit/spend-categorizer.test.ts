import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { suggestForAccount, parseAmount, detectColumns, groupLedger, findSpendFactor } from "../../shared/spend-categorizer";

const library = JSON.parse(readFileSync(join(process.cwd(), "data", "emission_factors.json"), "utf-8")).factors as any[];

describe("account suggestions", () => {
  it.each([
    ["Software & Subscriptions", "spend", "Software Publishers", "cat1_purchased_goods"],
    ["Travel - Airfare", "spend", "Scheduled Passenger Air Transportation", "cat6_business_travel"],
    ["Shipping & Postage", "spend", "Postal Service", "cat4_upstream_transport"],
    ["Rent Expense", "spend", "Lessors of Nonresidential Buildings", "cat8_upstream_leased"],
    ["Utilities:Electricity", "activity", undefined, "purchased_electricity"],
    ["Payroll Expenses:Wages", "exclude", undefined, "cat1_purchased_goods"],
    ["Depreciation Expense", "exclude", undefined, "cat1_purchased_goods"],
    ["Computer Equipment", "spend", "Electronic Computer Manufacturing", "cat2_capital_goods"],
  ])("%s → %s", (account, action, prefix, category) => {
    const s = suggestForAccount(account);
    expect(s.action).toBe(action);
    expect(s.factorPrefix).toBe(prefix);
    expect(s.scopeCategory).toBe(category);
    expect(s.reason).toContain(account);
  });

  it("falls back to descriptions and vendors for vague accounts", () => {
    const s = suggestForAccount("Miscellaneous Expense", ["Monthly Slack plan", "Zoom subscription"], ["Slack"]);
    expect(s.factorPrefix).toBe("Software Publishers");
    expect(s.reason).toMatch(/line descriptions/);
    expect(suggestForAccount("Sundry").action).toBe("review");
  });

  it("every rule's factor exists in the library", async () => {
    const mod = await import("../../shared/spend-categorizer");
    const accounts = ["software", "hosting", "phone", "internet", "computers", "furniture", "office supplies", "printing", "marketing", "legal", "accounting", "consulting", "staffing", "training", "insurance", "bank fees", "auto repair", "repairs", "cleaning", "security", "water", "equipment rental", "meals", "packaging", "uniforms", "airfare", "hotel", "car rental", "taxi", "travel", "postage", "fedex", "freight", "waste", "rent"];
    for (const a of accounts) {
      const s = mod.suggestForAccount(a);
      expect(s.factorPrefix, a).toBeTruthy();
      expect(findSpendFactor(library, s.factorPrefix), `${a} → ${s.factorPrefix}`).toBeTruthy();
    }
  });
});

describe("ledger parsing", () => {
  it("parses common amount formats", () => {
    expect(parseAmount("$1,234.56")).toBe(1234.56);
    expect(parseAmount("(250.00)")).toBe(-250);
    expect(parseAmount("-12")).toBe(-12);
    expect(parseAmount("1.234,50")).toBe(1234.5);
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
  });

  it("detects QuickBooks and Xero style columns", () => {
    expect(detectColumns(["Date", "Transaction Type", "Name", "Memo/Description", "Account", "Amount"])).toEqual({ date: "Date", vendor: "Name", description: "Memo/Description", account: "Account", amount: "Amount" });
    expect(detectColumns(["Date", "Contact", "Description", "Account", "Debit", "Credit"])).toMatchObject({ vendor: "Contact", debit: "Debit", credit: "Credit" });
  });

  it("nets debits and credits per account and sorts by size", () => {
    const rows = [
      { Account: "Software", Debit: "100", Credit: "", Description: "Slack", Date: "2026-01-05" },
      { Account: "Software", Debit: "250", Credit: "", Description: "Adobe", Date: "2026-03-01" },
      { Account: "Software", Debit: "", Credit: "50", Description: "Refund", Date: "2026-02-01" },
      { Account: "Rent", Debit: "2,000.00", Credit: "", Description: "March rent", Date: "2026-03-01" },
      { Account: "", Debit: "10", Credit: "" },
    ];
    const { groups, skippedRows } = groupLedger(rows, detectColumns(Object.keys(rows[0])));
    expect(skippedRows).toBe(1);
    expect(groups.map((g) => [g.account, g.total, g.lines])).toEqual([["Rent", 2000, 1], ["Software", 300, 3]]);
    expect(groups[1].firstDate).toBe("2026-01-05");
    expect(groups[1].suggestion.factorPrefix).toBe("Software Publishers");
  });
});
