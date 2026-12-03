import { db } from "./db";
import { users, clients, projects, emissionEntries, reductionTargets, auditLogs, organizations, complianceObligations, benchmarkSamples, supplierProfiles, type EmissionFactor } from "@shared/schema";
import { suggestDueDate, regulationById } from "@shared/compliance";
import { eq } from "drizzle-orm";
import { libraryFactorsById } from "./seed";
import { calculateWithEmissionFactor } from "./calculations";
import { hashPassword } from "./auth";
import { PLAN_TIERS } from "@shared/plan-tiers";
import { isProduction } from "./beta";

// Demo entries use library factors by their stable library id (row ids in the
// publisher files), and are calculated exactly like user entries so each one
// carries a factor snapshot. Factor table ids differ per database.
const LIB = {
  naturalGas: "efhub2026.stationary.r104+efhub2026.stationary.r105+efhub2026.stationary.r106",
  distillateStationary: "efhub2026.stationary.r185+efhub2026.stationary.r186+efhub2026.stationary.r187",
  dieselVehicle: "efhub2026.mobile-co2.r5",
  gasolineVehicle: "efhub2026.mobile-co2.r10",
  gridRMPA: "efhub2026.electricity.r116+efhub2026.electricity.r117+efhub2026.electricity.r118",
  gridNWPP: "efhub2026.electricity.r68+efhub2026.electricity.r69+efhub2026.electricity.r70",
  gridCAMX: "efhub2026.electricity.r20+efhub2026.electricity.r21+efhub2026.electricity.r22",
  shortHaulFlight: "efhub2026.s3-travel.r29+efhub2026.s3-travel.r30+efhub2026.s3-travel.r31#cat6_business_travel",
  longHaulFlight: "efhub2026.s3-travel.r35+efhub2026.s3-travel.r36+efhub2026.s3-travel.r37#cat6_business_travel",
  landfillMixedMsw: "efhub2026.s3-waste.r139",
  hotelUS: "desnz2026.29_600_4053_13_1",
  commuteCar: "efhub2026.s3-travel.r2+efhub2026.s3-travel.r3+efhub2026.s3-travel.r4#cat7_commuting",
  refrigerantR410A: "desnz2026.3_201_2156_3_1",
} as const;
type LibKey = keyof typeof LIB;
const F = {} as Record<LibKey, EmissionFactor>;

async function resolveFactors(): Promise<void> {
  const rows = await libraryFactorsById(Object.values(LIB));
  for (const [key, libraryId] of Object.entries(LIB) as [LibKey, string][]) {
    const row = rows.find((r) => r.libraryId === libraryId && r.isActive !== false);
    if (!row) throw new Error(`Demo seed needs library factor ${libraryId}; load the factor library first.`);
    F[key] = row;
  }
}

/** Entry fields for a library-factor calculation, as the entries API stores them. */
function fromLibrary(key: LibKey, activityData: number, activityUnit: string) {
  const ef = F[key];
  const calc = calculateWithEmissionFactor(activityData, activityUnit, ef as any);
  return {
    emissionFactorId: ef.id,
    co2Emissions: calc.co2_kg, ch4Emissions: calc.ch4_kg, n2oEmissions: calc.n2o_kg,
    totalCo2e: calc.co2e_kg,
    calculationMethod: calc.calcMethod,
    factorSnapshot: calc.factorSnapshot,
    methodologyReference: calc.methodologyRef,
    gwpSource: calc.gwpUsed,
  };
}

export async function seedDemoData() {
  if (isProduction()) return;
  try {
    const existing = await db.select().from(users).where(eq(users.username, "demo"));
    if (existing.length > 0) return;

    console.log("[demo-seed] Seeding demo account and data...");
    await resolveFactors();

    const hashed = await hashPassword("headwaters2026");

    // Create demo organization (with active subscription for demo purposes)
    const [demoOrg] = await db.insert(organizations).values({
      name: "Eddy Out Sustainability Consulting",
      planTier: PLAN_TIERS.MAINSTREAM,
      subscriptionStatus: "active",
    }).returning();

    const [demoUser] = await db.insert(users).values({
      username: "demo",
      password: hashed,
      userType: "consultant",
      organizationId: demoOrg.id,
      role: "admin",
      hasSeenWelcome: true,
    }).returning();

    // --- Clients ---
    const [alpine] = await db.insert(clients).values({
      organizationId: demoOrg.id,
      name: "Alpine Manufacturing Co.",
      industry: "Manufacturing",
      country: "US",
      contactName: "Sarah Chen",
      contactEmail: "s.chen@alpinemanufacturing.com",
      notes: "Mid-size steel component manufacturer based in Colorado. Committed to 30% reduction by 2030.",
    }).returning();

    const [cascade] = await db.insert(clients).values({
      organizationId: demoOrg.id,
      name: "Cascade Hotels Group",
      industry: "Hospitality",
      country: "US",
      contactName: "Marcus Rivera",
      contactEmail: "m.rivera@cascadehotels.com",
      notes: "Regional hotel group with 12 properties across the Pacific Northwest. Targeting net zero by 2040.",
    }).returning();

    const [pacific] = await db.insert(clients).values({
      organizationId: demoOrg.id,
      name: "Pacific Logistics Ltd.",
      industry: "Transportation & Logistics",
      country: "US",
      contactName: "Priya Sharma",
      contactEmail: "p.sharma@pacificlogistics.com",
      notes: "Regional freight and last-mile delivery company with a fleet of 85 vehicles.",
    }).returning();

    // --- Projects (one per client, named as the type of report) ---
    const [alpineProject] = await db.insert(projects).values({
      organizationId: demoOrg.id,
      clientId: alpine.id,
      name: "Corporate GHG Emissions Report",
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
      baselineYear: "2022",
      methodology: "GHG Protocol Corporate Standard",
      country: "US", stateProvince: "CO",
      revenue: 48_000_000, employeeCount: 210, consolidationApproach: "operational_control",
      status: "active",
      notes: "First year of mandatory disclosure under California SB 253. Boundary: operational control.",
    }).returning();

    const [cascadeProject] = await db.insert(projects).values({
      organizationId: demoOrg.id,
      clientId: cascade.id,
      name: "Hotel Portfolio Carbon Footprint",
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
      baselineYear: "2023",
      methodology: "GHG Protocol Corporate Standard",
      country: "US", stateProvince: "WA",
      revenue: 62_000_000, employeeCount: 540, floorArea: 41_000, consolidationApproach: "operational_control",
      status: "active",
      notes: "Preparing for GRESB Real Estate Assessment submission. Includes all 12 properties.",
    }).returning();

    const [pacificProject] = await db.insert(projects).values({
      organizationId: demoOrg.id,
      clientId: pacific.id,
      name: "Fleet & Transport Emissions Report",
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
      baselineYear: "2023",
      methodology: "GHG Protocol Corporate Standard",
      country: "US", stateProvince: "CA",
      revenue: 35_000_000, employeeCount: 160, consolidationApproach: "operational_control",
      status: "active",
      notes: "Fleet electrification feasibility study supporting this assessment.",
    }).returning();

    // --- Alpine Manufacturing Entries ---
    const alpineEntries = [
      {
        projectId: alpineProject.id,
        scope: 1, scopeCategory: "stationary_combustion",
        description: "Natural gas — heating & process steam (boilers)",
        activityData: 4200000, activityUnit: "kWh",
        ...fromLibrary("naturalGas", 4200000, "kWh"),
        dataQuality: "measured", verificationStatus: "third_party_verified",
        evidenceReference: "Utility invoice NG-2024-001 to NG-2024-012",
      },
      {
        projectId: alpineProject.id,
        scope: 1, scopeCategory: "mobile_combustion",
        description: "Diesel — company fleet (12 vehicles, forklifts)",
        activityData: 48500, activityUnit: "litres",
        ...fromLibrary("dieselVehicle", 48500, "litres"),
        dataQuality: "measured", verificationStatus: "internal_review",
        evidenceReference: "Fuel card records Q1–Q4 2024",
      },
      {
        projectId: alpineProject.id,
        scope: 1, scopeCategory: "fugitive_emissions",
        description: "Refrigerant losses — R-410A (HVAC systems)",
        activityData: 18, activityUnit: "kg",
        ...fromLibrary("refrigerantR410A", 18, "kg"),
        dataQuality: "calculated", verificationStatus: "internal_review",
        evidenceReference: "Refrigerant service log 2024",
      },
      {
        projectId: alpineProject.id,
        scope: 2, scopeCategory: "purchased_electricity",
        description: "Grid electricity — all facilities (location-based)",
        activityData: 7200000, activityUnit: "kWh",
        ...fromLibrary("gridRMPA", 7200000, "kWh"),
        dataQuality: "measured", verificationStatus: "third_party_verified",
        evidenceReference: "Xcel Energy bills Jan–Dec 2024",
      },
      {
        projectId: alpineProject.id,
        scope: 3, scopeCategory: "cat6_business_travel",
        description: "Employee air travel — domestic & international conferences",
        activityData: 380000, activityUnit: "passenger-km",
        ...fromLibrary("longHaulFlight", 380000, "passenger-km"),
        dataQuality: "calculated", verificationStatus: "internal_review",
        evidenceReference: "Concur expense report export 2024",
      },
      {
        projectId: alpineProject.id,
        scope: 3, scopeCategory: "cat5_waste",
        description: "Solid waste — manufacturing scrap to landfill",
        activityData: 340, activityUnit: "tonnes",
        ...fromLibrary("landfillMixedMsw", 340, "tonnes"),
        dataQuality: "calculated", verificationStatus: "unverified",
        evidenceReference: "Waste hauler manifests 2024",
      },
      {
        projectId: alpineProject.id,
        scope: 3, scopeCategory: "cat4_upstream_transport",
        description: "Upstream freight — inbound raw materials (estimated)",
        activityData: 2800000, activityUnit: "tonne-km",
        emissionFactorId: null, customEmissionFactor: 0.096, customFactorSource: "DEFRA — HGV average laden",
        totalCo2e: 2800000 * 0.096,
        dataQuality: "estimated", verificationStatus: "unverified",
        notes: "Estimated from supplier data requests. To be refined in FY2025.",
      },
    ];

    // --- Cascade Hotels Entries ---
    const cascadeEntries = [
      {
        projectId: cascadeProject.id,
        scope: 1, scopeCategory: "stationary_combustion",
        description: "Natural gas — space heating & hot water (all 12 properties)",
        activityData: 6800000, activityUnit: "kWh",
        ...fromLibrary("naturalGas", 6800000, "kWh"),
        dataQuality: "measured", verificationStatus: "third_party_verified",
        evidenceReference: "Gas utility bills — all properties 2024",
      },
      {
        projectId: cascadeProject.id,
        scope: 1, scopeCategory: "stationary_combustion",
        description: "Diesel — backup generators (emergency power)",
        activityData: 12000, activityUnit: "litres",
        ...fromLibrary("distillateStationary", 12000, "litres"),
        dataQuality: "measured", verificationStatus: "internal_review",
        evidenceReference: "Generator fuel logs 2024",
      },
      {
        projectId: cascadeProject.id,
        scope: 2, scopeCategory: "purchased_electricity",
        description: "Grid electricity — all 12 hotel properties (location-based)",
        activityData: 18500000, activityUnit: "kWh",
        ...fromLibrary("gridNWPP", 18500000, "kWh"),
        dataQuality: "measured", verificationStatus: "third_party_verified",
        evidenceReference: "Consolidated utility data — ENERGY STAR Portfolio Manager",
      },
      {
        projectId: cascadeProject.id,
        scope: 3, scopeCategory: "cat1_purchased_goods",
        description: "Hotel guest stays — visitor accommodation emissions",
        activityData: 42000, activityUnit: "room-nights",
        ...fromLibrary("hotelUS", 42000, "room-nights"),
        dataQuality: "calculated", verificationStatus: "internal_review",
        evidenceReference: "PMS occupancy report FY2024",
      },
      {
        projectId: cascadeProject.id,
        scope: 3, scopeCategory: "cat6_business_travel",
        description: "Employee air travel — regional management meetings",
        activityData: 95000, activityUnit: "passenger-km",
        ...fromLibrary("shortHaulFlight", 95000, "passenger-km"),
        dataQuality: "calculated", verificationStatus: "unverified",
        evidenceReference: "Expense reports — travel category 2024",
      },
      {
        projectId: cascadeProject.id,
        scope: 3, scopeCategory: "cat5_waste",
        description: "Hotel operational waste — mixed waste to landfill",
        activityData: 520, activityUnit: "tonnes",
        ...fromLibrary("landfillMixedMsw", 520, "tonnes"),
        dataQuality: "calculated", verificationStatus: "unverified",
        evidenceReference: "Waste contractor reports 2024",
      },
    ];

    // --- Pacific Logistics Entries ---
    const pacificEntries = [
      {
        projectId: pacificProject.id,
        scope: 1, scopeCategory: "mobile_combustion",
        description: "Diesel — HGV fleet (65 heavy goods vehicles)",
        activityData: 185000, activityUnit: "litres",
        ...fromLibrary("dieselVehicle", 185000, "litres"),
        dataQuality: "measured", verificationStatus: "third_party_verified",
        evidenceReference: "Fleet telematics fuel consumption data 2024",
      },
      {
        projectId: pacificProject.id,
        scope: 1, scopeCategory: "mobile_combustion",
        description: "Petrol — company cars & light vans (20 vehicles)",
        activityData: 28000, activityUnit: "litres",
        ...fromLibrary("gasolineVehicle", 28000, "litres"),
        dataQuality: "measured", verificationStatus: "internal_review",
        evidenceReference: "Fuel card data — light fleet 2024",
      },
      {
        projectId: pacificProject.id,
        scope: 2, scopeCategory: "purchased_electricity",
        description: "Grid electricity — depot & office facilities",
        activityData: 620000, activityUnit: "kWh",
        ...fromLibrary("gridCAMX", 620000, "kWh"),
        dataQuality: "measured", verificationStatus: "internal_review",
        evidenceReference: "PG&E utility bills 2024",
      },
      {
        projectId: pacificProject.id,
        scope: 3, scopeCategory: "cat4_upstream_transport",
        description: "Contracted haulage — subcontracted freight movements",
        activityData: 1200000, activityUnit: "tonne-km",
        emissionFactorId: null, customEmissionFactor: 0.096, customFactorSource: "DEFRA — HGV average laden",
        totalCo2e: 1200000 * 0.096,
        dataQuality: "estimated", verificationStatus: "unverified",
        notes: "Subcontractor data being requested for FY2025 improvement.",
      },
      {
        projectId: pacificProject.id,
        scope: 3, scopeCategory: "cat6_business_travel",
        description: "Employee air travel — sales & ops regional offices",
        activityData: 68000, activityUnit: "passenger-km",
        ...fromLibrary("shortHaulFlight", 68000, "passenger-km"),
        dataQuality: "calculated", verificationStatus: "unverified",
        evidenceReference: "Expense system extract 2024",
      },
    ];

    // Insert all entries
    const allEntries = [...alpineEntries, ...cascadeEntries, ...pacificEntries];
    const insertedEntries = [];
    for (const entry of allEntries) {
      const [inserted] = await db.insert(emissionEntries).values(entry as any).returning();
      insertedEntries.push(inserted);
    }

    // --- Prior-year inventory for Alpine, so year-over-year comparison has data ---
    const [alpinePrior] = await db.insert(projects).values({
      organizationId: demoOrg.id,
      clientId: alpine.id,
      name: "Corporate GHG Emissions Report 2023",
      reportingPeriodStart: "2023-01-01",
      reportingPeriodEnd: "2023-12-31",
      baselineYear: "2022",
      methodology: "GHG Protocol Corporate Standard",
      country: "US", stateProvince: "CO",
      revenue: 44_000_000, employeeCount: 195, consolidationApproach: "operational_control",
      status: "completed",
      notes: "Prior-year inventory, before the boiler upgrade and the new logistics contract.",
    }).returning();
    // Activity in 2023 relative to 2024: more gas before the boiler upgrade, less production electricity.
    const priorScale: Record<string, number> = { stationary_combustion: 1.18, mobile_combustion: 0.96, fugitive_emissions: 1.5, purchased_electricity: 0.91, cat6_business_travel: 0.8, cat1_purchased_goods: 0.93 };
    for (const entry of alpineEntries) {
      const k = priorScale[entry.scopeCategory];
      const gases = entry as { co2Emissions?: number; ch4Emissions?: number; n2oEmissions?: number; evidenceReference?: string };
      if (!k) continue; // sources added in 2024 (e.g. contracted freight) have no 2023 counterpart
      await db.insert(emissionEntries).values({
        ...entry,
        projectId: alpinePrior.id,
        activityData: entry.activityData * k,
        co2Emissions: (gases.co2Emissions ?? 0) * k, ch4Emissions: (gases.ch4Emissions ?? 0) * k, n2oEmissions: (gases.n2oEmissions ?? 0) * k,
        totalCo2e: entry.totalCo2e * k,
        evidenceReference: gases.evidenceReference?.replace(/2024/g, "2023"),
      } as any);
    }

    // --- Reduction Targets ---
    const alpineTotal = alpineEntries.reduce((s, e) => s + e.totalCo2e, 0);
    const cascadeTotal = cascadeEntries.reduce((s, e) => s + e.totalCo2e, 0);
    const pacificTotal = pacificEntries.reduce((s, e) => s + e.totalCo2e, 0);

    await db.insert(reductionTargets).values([
      { projectId: alpineProject.id, targetYear: "2030", baselineYear: "2022", baselineEmissions: alpineTotal * 1.05, targetReductionPct: 30, scope: null, methodology: "Absolute reduction", notes: "Aligned with Science Based Targets initiative (SBTi) 1.5°C pathway" },
      { projectId: alpineProject.id, targetYear: "2027", baselineYear: "2022", baselineEmissions: alpineTotal * 0.9, targetReductionPct: 100, scope: 2, methodology: "Absolute reduction", notes: "100% renewable electricity via PPA by 2027" },
      { projectId: cascadeProject.id, targetYear: "2030", baselineYear: "2023", baselineEmissions: cascadeTotal * 1.1, targetReductionPct: 35, scope: null, methodology: "Absolute reduction", notes: "GRESB 5-star target alignment. Includes LED retrofit and heat pump program." },
      { projectId: cascadeProject.id, targetYear: "2026", baselineYear: "2023", baselineEmissions: cascadeTotal * 0.35, targetReductionPct: 50, scope: 2, methodology: "Absolute reduction", notes: "Green electricity tariff rollout across all properties" },
      { projectId: pacificProject.id, targetYear: "2030", baselineYear: "2023", baselineEmissions: pacificTotal * 1.02, targetReductionPct: 40, scope: null, methodology: "Absolute reduction", notes: "Fleet electrification program: 25 EVs by 2026, full EV fleet by 2030" },
    ]);

    // --- Audit log entries ---
    await db.insert(auditLogs).values([
      { projectId: alpineProject.id, action: "create_project", entityType: "project", entityId: alpineProject.id, newValue: { name: "Corporate GHG Emissions Report" }, notes: "Project created for Alpine Manufacturing Co." },
      { projectId: cascadeProject.id, action: "create_project", entityType: "project", entityId: cascadeProject.id, newValue: { name: "Hotel Portfolio Carbon Footprint" }, notes: "Project created for Cascade Hotels Group" },
      { projectId: pacificProject.id, action: "create_project", entityType: "project", entityId: pacificProject.id, newValue: { name: "Fleet & Transport Emissions Report" }, notes: "Project created for Pacific Logistics Ltd." },
    ]);

    // --- Differentiators demo data ---
    // Compliance deadlines for two clients.
    await db.insert(complianceObligations).values([
      { organizationId: demoOrg.id, projectId: alpineProject.id, regulationId: "sb253", reportingYear: 2024, dueDate: suggestDueDate(regulationById("sb253")!, 2024), status: "in_progress" },
      { organizationId: demoOrg.id, projectId: cascadeProject.id, regulationId: "cdp", reportingYear: 2024, dueDate: suggestDueDate(regulationById("cdp")!, 2024), status: "tracking" },
      { organizationId: demoOrg.id, projectId: pacificProject.id, regulationId: "secr", reportingYear: 2024, dueDate: suggestDueDate(regulationById("secr")!, 2024), status: "tracking" },
    ]);
    // Anonymous benchmark peers so the industry ranking card has a pool for manufacturing and hospitality.
    const peer = (industry: string, perRevenueM: number, perEmployee: number | null) => ({ projectId: `demo-peer-${industry}-${perRevenueM}`, organizationId: `benchmark-seed`, industry, periodEndYear: 2024, revenueCurrency: "USD", perRevenueM, perEmployee, totalMarketT: perRevenueM * 40, scope1Share: 0.3, scope2Share: 0.4, scope3Share: 0.3 });
    await db.insert(benchmarkSamples).values([
      peer("manufacturing", 60, 14), peer("manufacturing", 95, 21), peer("manufacturing", 130, 30), peer("manufacturing", 175, 44), peer("manufacturing", 240, 60),
      peer("hospitality", 90, 7), peer("hospitality", 130, 10), peer("hospitality", 180, 14), peer("hospitality", 240, 19),
      peer("transport", 150, 40), peer("transport", 220, 58), peer("transport", 300, 80), peer("transport", 420, 110),
    ]).onConflictDoNothing();
    // A supplier already in the network, reusable across clients.
    await db.insert(supplierProfiles).values({
      organizationId: demoOrg.id, name: "Rocky Mountain Steel Co.", normalizedName: "rocky mountain steel",
      reportingYear: 2024, thirdPartyVerified: true,
      response: { companyName: "Rocky Mountain Steel Co.", reportingYear: 2024, scope1Tco2e: 12000, scope2MarketTco2e: 3000, scope3Tco2e: 8000, revenue: 40000000, revenueCurrency: "USD", methodology: "ghg_protocol", thirdPartyVerified: true },
    }).onConflictDoNothing();

    console.log(`[demo-seed] ✓ Demo account ready — username: demo, password: headwaters2026`);
    console.log(`[demo-seed] ✓ ${allEntries.length} emission entries across 3 clients`);
    console.log(`[demo-seed] ✓ Alpine: ${Math.round(alpineTotal / 1000)} tCO2e | Cascade: ${Math.round(cascadeTotal / 1000)} tCO2e | Pacific: ${Math.round(pacificTotal / 1000)} tCO2e`);
  } catch (err) {
    console.error("[demo-seed] Failed:", err);
  }
}

export async function seedSMBDemoData() {
  if (isProduction()) return;
  try {
    const existing = await db.select().from(users).where(eq(users.username, "demo-smb"));
    if (existing.length > 0) return;

    console.log("[demo-seed] Seeding SMB demo account (Greenfield Bakeries)...");
    await resolveFactors();

    const hashed = await hashPassword("headwaters2026");

    // Create SMB organization (with active subscription for demo purposes)
    const [smbOrg] = await db.insert(organizations).values({
      name: "Greenfield Bakeries",
      planTier: PLAN_TIERS.CONFLUENCE,
      subscriptionStatus: "active",
    }).returning();

    // Create the company client first
    const [greenfieldClient] = await db.insert(clients).values({
      organizationId: smbOrg.id,
      name: "Greenfield Bakeries",
      industry: "Food & Beverage",
      country: "US",
      contactName: "Jordan Lee",
      contactEmail: "jordan@greenfieldbakeries.com",
      notes: "Three-location artisan bakery in the Pacific Northwest. Working toward 40% reduction by 2030.",
    }).returning();

    // Create the business user linked to that client
    const [smbUser] = await db.insert(users).values({
      username: "demo-smb",
      password: hashed,
      userType: "business",
      companyName: "Greenfield Bakeries",
      companyClientId: greenfieldClient.id,
      organizationId: smbOrg.id,
      role: "admin",
      hasSeenWelcome: true,
    }).returning();

    // Project
    const [project] = await db.insert(projects).values({
      organizationId: smbOrg.id,
      clientId: greenfieldClient.id,
      name: "FY2024 Carbon Footprint",
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
      baselineYear: "2023",
      methodology: "GHG Protocol Corporate Standard",
      country: "US", stateProvince: "MT", gridSubregion: "NWPP",
      status: "active",
      notes: "First full GHG inventory across all three locations. Driven by customer RFP requirements and local grant eligibility.",
    }).returning();

    const smbEntries = [
      // Scope 1
      {
        projectId: project.id,
        scope: 1, scopeCategory: "stationary_combustion",
        description: "Natural gas — bakery ovens & space heating (3 locations)",
        activityData: 145000, activityUnit: "kWh",
        ...fromLibrary("naturalGas", 145000, "kWh"),
        dataQuality: "measured", verificationStatus: "internal_review",
        evidenceReference: "Puget Sound Energy bills Jan–Dec 2024",
      },
      {
        projectId: project.id,
        scope: 1, scopeCategory: "mobile_combustion",
        description: "Diesel — delivery vans (2 vehicles, daily wholesale route)",
        activityData: 6800, activityUnit: "litres",
        ...fromLibrary("dieselVehicle", 6800, "litres"),
        dataQuality: "measured", verificationStatus: "internal_review",
        evidenceReference: "Fleet fuel receipts Q1–Q4 2024",
      },
      // Scope 2
      {
        projectId: project.id,
        scope: 2, scopeCategory: "purchased_electricity",
        description: "Grid electricity — all 3 bakery locations (location-based)",
        activityData: 210000, activityUnit: "kWh",
        ...fromLibrary("gridNWPP", 210000, "kWh"),
        dataQuality: "measured", verificationStatus: "internal_review",
        evidenceReference: "Utility bills — all locations 2024",
      },
      // Scope 3
      {
        projectId: project.id,
        scope: 3, scopeCategory: "cat5_waste",
        description: "Food waste & packaging — mixed waste to landfill",
        activityData: 22, activityUnit: "tonnes",
        ...fromLibrary("landfillMixedMsw", 22, "tonnes"),
        dataQuality: "calculated", verificationStatus: "unverified",
        evidenceReference: "Waste hauler pickup logs 2024",
      },
      {
        projectId: project.id,
        scope: 3, scopeCategory: "cat6_business_travel",
        description: "Business travel — owner & manager flights to trade shows",
        activityData: 18000, activityUnit: "passenger-km",
        ...fromLibrary("shortHaulFlight", 18000, "passenger-km"),
        dataQuality: "calculated", verificationStatus: "unverified",
        evidenceReference: "Expense reports — air travel 2024",
      },
      {
        projectId: project.id,
        scope: 3, scopeCategory: "cat4_upstream_transport",
        description: "Ingredients & supplies — estimated upstream freight",
        activityData: 85000, activityUnit: "tonne-km",
        emissionFactorId: null, customEmissionFactor: 0.096, customFactorSource: "DEFRA — HGV average laden",
        totalCo2e: 85000 * 0.096,
        dataQuality: "estimated", verificationStatus: "unverified",
        notes: "Estimated from supplier invoices. Primary supplier is 200km away.",
        gwpSource: "AR5",
      },
      {
        projectId: project.id,
        scope: 3, scopeCategory: "cat7_commuting",
        description: "Employee commuting — 28 staff across 3 locations (estimated)",
        activityData: 420000, activityUnit: "km",
        ...fromLibrary("commuteCar", 420000, "km"),
        dataQuality: "estimated", verificationStatus: "unverified",
        notes: "Based on staff survey. Average 15km commute, 5 days/week, ~260 working days.",
      },
    ];

    const insertedEntries = [];
    for (const entry of smbEntries) {
      const [inserted] = await db.insert(emissionEntries).values(entry as any).returning();
      insertedEntries.push(inserted);
    }

    const totalCo2e = smbEntries.reduce((s, e) => s + e.totalCo2e, 0);

    await db.insert(reductionTargets).values([
      {
        projectId: project.id,
        targetYear: "2030",
        baselineYear: "2023",
        baselineEmissions: totalCo2e * 1.03,
        targetReductionPct: 40,
        scope: null,
        methodology: "Absolute reduction",
        notes: "Aligned with SME Climate Hub commitment. Prioritising renewable energy switch and waste reduction.",
      },
      {
        projectId: project.id,
        targetYear: "2026",
        baselineYear: "2023",
        baselineEmissions: totalCo2e * 0.55,
        targetReductionPct: 100,
        scope: 2,
        methodology: "Absolute reduction",
        notes: "Switch to Green-e certified renewable electricity tariff by end of 2026.",
      },
    ]);

    await db.insert(auditLogs).values([
      {
        projectId: project.id,
        action: "create_project",
        entityType: "project",
        entityId: project.id,
        newValue: { name: "FY2024 Carbon Footprint" },
        notes: "Initial GHG inventory created for Greenfield Bakeries",
      },
    ]);

    console.log(`[demo-seed] ✓ SMB demo ready — username: demo-smb, password: headwaters2026`);
    console.log(`[demo-seed] ✓ Greenfield Bakeries: ${Math.round(totalCo2e / 1000)} tCO2e across ${smbEntries.length} entries`);
  } catch (err) {
    console.error("[demo-seed] SMB seed failed:", err);
  }
}
