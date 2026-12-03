import { describe, it, expect } from "vitest";
import {
  insertUserSchema,
  insertClientSchema,
  insertProjectSchema,
  insertEmissionEntrySchema,
  insertOrganizationSchema,
  insertInvitationSchema,
  insertAuditLogSchema,
  insertDocumentSchema,
  insertReductionTargetSchema,
  insertEmissionFactorSchema,
  updateOrganizationBrandingSchema,
} from "../../shared/schema";

describe("insertUserSchema", () => {
  it("accepts a valid consultant user", () => {
    const result = insertUserSchema.safeParse({
      username: "alice",
      password: "secret123",
      userType: "consultant",
    });
    expect(result.success).toBe(true);
  });

  it("accepts a valid business user", () => {
    const result = insertUserSchema.safeParse({
      username: "bob",
      password: "pass",
      userType: "business",
      companyName: "Acme Corp",
    });
    expect(result.success).toBe(true);
  });

  it("rejects an invalid userType", () => {
    const result = insertUserSchema.safeParse({
      username: "alice",
      password: "secret",
      userType: "superadmin",
    });
    expect(result.success).toBe(false);
  });

  it("requires username", () => {
    const result = insertUserSchema.safeParse({
      password: "secret",
      userType: "consultant",
    });
    expect(result.success).toBe(false);
  });

  it("requires password", () => {
    const result = insertUserSchema.safeParse({
      username: "alice",
      userType: "consultant",
    });
    expect(result.success).toBe(false);
  });

  it("defaults userType to consultant", () => {
    const result = insertUserSchema.safeParse({
      username: "alice",
      password: "secret",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.userType).toBe("consultant");
    }
  });

  it("accepts valid role values", () => {
    for (const role of ["admin", "editor", "viewer"]) {
      const result = insertUserSchema.safeParse({ username: "alice", password: "x", role });
      expect(result.success).toBe(true);
    }
  });

  it("rejects invalid role values", () => {
    const result = insertUserSchema.safeParse({ username: "alice", password: "x", role: "superuser" });
    expect(result.success).toBe(false);
  });
});

describe("insertClientSchema", () => {
  it("accepts a minimal valid client", () => {
    const result = insertClientSchema.safeParse({
      name: "Acme Corp",
      organizationId: "org-1",
    });
    expect(result.success).toBe(true);
  });

  it("accepts a fully populated client", () => {
    const result = insertClientSchema.safeParse({
      name: "Acme Corp",
      organizationId: "org-1",
      industry: "Manufacturing",
      country: "US",
      contactEmail: "info@acme.com",
      contactName: "Jane Doe",
      notes: "A key client",
    });
    expect(result.success).toBe(true);
  });

  it("requires name", () => {
    const result = insertClientSchema.safeParse({ organizationId: "org-1" });
    expect(result.success).toBe(false);
  });

  it("allows optional fields to be omitted", () => {
    const result = insertClientSchema.safeParse({ name: "Acme" });
    expect(result.success).toBe(true);
  });
});

describe("insertProjectSchema", () => {
  it("accepts a valid project", () => {
    const result = insertProjectSchema.safeParse({
      organizationId: "org-1",
      clientId: "client-1",
      name: "Carbon Footprint 2024",
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
    });
    expect(result.success).toBe(true);
  });

  it("requires clientId", () => {
    const result = insertProjectSchema.safeParse({
      organizationId: "org-1",
      name: "Carbon Footprint 2024",
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
    });
    expect(result.success).toBe(false);
  });

  it("requires name", () => {
    const result = insertProjectSchema.safeParse({
      organizationId: "org-1",
      clientId: "client-1",
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
    });
    expect(result.success).toBe(false);
  });

  it("requires reportingPeriodStart", () => {
    const result = insertProjectSchema.safeParse({
      organizationId: "org-1",
      clientId: "client-1",
      name: "Project",
      reportingPeriodEnd: "2024-12-31",
    });
    expect(result.success).toBe(false);
  });

  it("requires reportingPeriodEnd", () => {
    const result = insertProjectSchema.safeParse({
      organizationId: "org-1",
      clientId: "client-1",
      name: "Project",
      reportingPeriodStart: "2024-01-01",
    });
    expect(result.success).toBe(false);
  });

  it("accepts optional fields", () => {
    const result = insertProjectSchema.safeParse({
      organizationId: "org-1",
      clientId: "client-1",
      name: "Project",
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
      baselineYear: "2022",
      methodology: "GHG Protocol",
      status: "active",
      notes: "Notes here",
    });
    expect(result.success).toBe(true);
  });
});

describe("insertEmissionEntrySchema", () => {
  const validEntry = {
    projectId: "proj-1",
    scope: 1,
    scopeCategory: "stationary_combustion",
    description: "Natural gas boiler",
    activityData: 1000,
    activityUnit: "kWh",
  };

  it("accepts a valid emission entry", () => {
    const result = insertEmissionEntrySchema.safeParse(validEntry);
    expect(result.success).toBe(true);
  });

  it("requires projectId", () => {
    const { projectId: _, ...rest } = validEntry;
    expect(insertEmissionEntrySchema.safeParse(rest).success).toBe(false);
  });

  it("requires scope", () => {
    const { scope: _, ...rest } = validEntry;
    expect(insertEmissionEntrySchema.safeParse(rest).success).toBe(false);
  });

  it("requires description", () => {
    const { description: _, ...rest } = validEntry;
    expect(insertEmissionEntrySchema.safeParse(rest).success).toBe(false);
  });

  it("requires activityData", () => {
    const { activityData: _, ...rest } = validEntry;
    expect(insertEmissionEntrySchema.safeParse(rest).success).toBe(false);
  });

  it("requires activityUnit", () => {
    const { activityUnit: _, ...rest } = validEntry;
    expect(insertEmissionEntrySchema.safeParse(rest).success).toBe(false);
  });

  it("accepts numeric activityData values", () => {
    const result = insertEmissionEntrySchema.safeParse({ ...validEntry, activityData: 0.001 });
    expect(result.success).toBe(true);
  });

  it("accepts all optional fields", () => {
    const result = insertEmissionEntrySchema.safeParse({
      ...validEntry,
      emissionFactorId: "ef-1",
      customEmissionFactor: 2.3,
      customFactorSource: "IPCC",
      co2Emissions: 100,
      ch4Emissions: 5,
      n2oEmissions: 2,
      totalCo2e: 107,
      percentageSplit: 50,
      splitNotes: "Shared with building B",
      cost: 1000,
      costCurrency: "USD",
      dataQuality: "measured",
      evidenceReference: "Invoice #123",
      notes: "Annual reading",
      calculationMethod: "Activity x EF",
      verificationStatus: "unverified",
      verifiedBy: "Jane",
      methodologyReference: "IPCC AR5",
      gwpSource: "AR5",
      uncertaintyPct: 5,
    });
    expect(result.success).toBe(true);
  });
});

describe("insertOrganizationSchema", () => {
  it("accepts a valid organization", () => {
    const result = insertOrganizationSchema.safeParse({ name: "Acme Corp" });
    expect(result.success).toBe(true);
  });

  it("requires name", () => {
    const result = insertOrganizationSchema.safeParse({});
    expect(result.success).toBe(false);
  });
});

describe("updateOrganizationBrandingSchema", () => {
  it("accepts a fully populated branding payload", () => {
    const result = updateOrganizationBrandingSchema.safeParse({
      firmName: "Eddy Out",
      reportPreparer: "Jane Doe",
      logoUrl: "https://example.com/logo.png",
      name: "Acme Corp",
    });
    expect(result.success).toBe(true);
  });

  it("accepts an empty object (all fields optional)", () => {
    const result = updateOrganizationBrandingSchema.safeParse({});
    expect(result.success).toBe(true);
  });

  it("accepts empty strings for the optional firmName / reportPreparer fields", () => {
    // The schema declares both fields as `z.string().optional()`, so the empty
    // string passes validation (it's still a string).
    const result = updateOrganizationBrandingSchema.safeParse({
      firmName: "",
      reportPreparer: "",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.firmName).toBe("");
      expect(result.data.reportPreparer).toBe("");
    }
  });

  it("rejects non-string values for firmName", () => {
    const result = updateOrganizationBrandingSchema.safeParse({ firmName: 123 });
    expect(result.success).toBe(false);
  });

  it("strips unknown keys (the schema does not declare logoUrl)", () => {
    const result = updateOrganizationBrandingSchema.safeParse({
      firmName: "Acme",
      logoUrl: "not a url",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.firmName).toBe("Acme");
      expect((result.data as Record<string, unknown>).logoUrl).toBeUndefined();
    }
  });
});

describe("insertInvitationSchema", () => {
  const valid = {
    organizationId: "org-1",
    email: "alice@example.com",
    role: "editor",
    token: "abc123",
    invitedBy: "user-1",
    expiresAt: new Date(),
  };

  it("accepts a valid invitation", () => {
    expect(insertInvitationSchema.safeParse(valid).success).toBe(true);
  });

  it("requires email", () => {
    const { email: _, ...rest } = valid;
    expect(insertInvitationSchema.safeParse(rest).success).toBe(false);
  });

  it("requires token", () => {
    const { token: _, ...rest } = valid;
    expect(insertInvitationSchema.safeParse(rest).success).toBe(false);
  });

  it("requires expiresAt", () => {
    const { expiresAt: _, ...rest } = valid;
    expect(insertInvitationSchema.safeParse(rest).success).toBe(false);
  });
});

describe("insertAuditLogSchema", () => {
  const valid = {
    organizationId: "org-1",
    action: "create_emission_entry",
    entityType: "emission_entry",
    entityId: "ent-1",
  };

  it("accepts the minimum required fields", () => {
    expect(insertAuditLogSchema.safeParse(valid).success).toBe(true);
  });

  it("accepts optional projectId / userId / notes / values", () => {
    const result = insertAuditLogSchema.safeParse({
      ...valid,
      projectId: "proj-1",
      userId: "user-1",
      ipAddress: "127.0.0.1",
      previousValue: { foo: "bar" },
      newValue: { foo: "baz" },
      notes: "test note",
    });
    expect(result.success).toBe(true);
  });

  it("requires action", () => {
    const { action: _, ...rest } = valid;
    expect(insertAuditLogSchema.safeParse(rest).success).toBe(false);
  });

  it("requires entityType", () => {
    const { entityType: _, ...rest } = valid;
    expect(insertAuditLogSchema.safeParse(rest).success).toBe(false);
  });
});

describe("insertDocumentSchema", () => {
  const valid = {
    projectId: "proj-1",
    name: "evidence.pdf",
    type: "application/pdf",
    url: "https://example.com/evidence.pdf",
    description: "Annual invoice",
  };

  it("accepts a valid document", () => {
    expect(insertDocumentSchema.safeParse(valid).success).toBe(true);
  });

  it("accepts a document tied to an entry instead of a project", () => {
    const result = insertDocumentSchema.safeParse({
      entryId: "entry-1",
      name: "receipt.pdf",
    });
    expect(result.success).toBe(true);
  });

  it("requires name", () => {
    const { name: _, ...rest } = valid;
    expect(insertDocumentSchema.safeParse(rest).success).toBe(false);
  });
});

describe("insertReductionTargetSchema", () => {
  const valid = {
    projectId: "proj-1",
    targetYear: "2030",
    baselineYear: "2022",
    baselineEmissions: 10000,
    targetReductionPct: 50,
  };

  it("accepts a valid target", () => {
    expect(insertReductionTargetSchema.safeParse(valid).success).toBe(true);
  });

  it("accepts optional fields", () => {
    expect(insertReductionTargetSchema.safeParse({
      ...valid,
      targetAbsoluteKg: 5000,
      scope: 1,
      methodology: "Absolute reduction",
      notes: "Test",
    }).success).toBe(true);
  });

  it("requires projectId", () => {
    const { projectId: _, ...rest } = valid;
    expect(insertReductionTargetSchema.safeParse(rest).success).toBe(false);
  });

  it("requires targetYear", () => {
    const { targetYear: _, ...rest } = valid;
    expect(insertReductionTargetSchema.safeParse(rest).success).toBe(false);
  });

  it("requires baselineYear", () => {
    const { baselineYear: _, ...rest } = valid;
    expect(insertReductionTargetSchema.safeParse(rest).success).toBe(false);
  });

  it("requires baselineEmissions", () => {
    const { baselineEmissions: _, ...rest } = valid;
    expect(insertReductionTargetSchema.safeParse(rest).success).toBe(false);
  });

  it("requires targetReductionPct", () => {
    const { targetReductionPct: _, ...rest } = valid;
    expect(insertReductionTargetSchema.safeParse(rest).success).toBe(false);
  });
});

describe("insertEmissionFactorSchema", () => {
  const valid = {
    category: "Electricity",
    scope: 2,
    activityType: "purchased_electricity",
    unit: "kWh",
    co2Factor: 0.4,
    co2eFactor: 0.41,
    region: "US",
    source: "EPA eGRID",
  };

  it("accepts a valid emission factor", () => {
    expect(insertEmissionFactorSchema.safeParse(valid).success).toBe(true);
  });

  it("requires category", () => {
    const { category: _, ...rest } = valid;
    expect(insertEmissionFactorSchema.safeParse(rest).success).toBe(false);
  });

  it("requires source", () => {
    const { source: _, ...rest } = valid;
    expect(insertEmissionFactorSchema.safeParse(rest).success).toBe(false);
  });

  it("requires region", () => {
    const { region: _, ...rest } = valid;
    expect(insertEmissionFactorSchema.safeParse(rest).success).toBe(false);
  });

  it("accepts ch4Factor and n2oFactor as optional numerics", () => {
    expect(insertEmissionFactorSchema.safeParse({
      ...valid,
      ch4Factor: 0.001,
      n2oFactor: 0.0005,
      gwpSource: "AR5",
      isLocationBased: true,
      isMarketBased: false,
      country: "US",
      sourceYear: "2023",
      methodology: "Annual average",
      notes: "test",
    }).success).toBe(true);
  });
});
