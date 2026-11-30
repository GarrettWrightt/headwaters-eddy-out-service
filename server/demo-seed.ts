import { db } from "./db";
import { users, clients, projects, emissionEntries, reductionTargets, auditLogs, organizations, emissionFactors } from "@shared/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import { hashPassword } from "./auth";
import { PLAN_TIERS } from "@shared/plan-tiers";
import { isProduction } from "./beta";

// Demo entries reference library factors. IDs differ per database, so look them up
// by activity type and value after the factor library is seeded.
const EF_LOOKUP = {
  naturalGas: ["Natural Gas", 0.18456],               // kgCO2e/kWh - IPCC 2006
  dieselStationary: ["Diesel/Gas Oil (stationary)", 2.5359], // kgCO2e/litre - IPCC 2006
  dieselVehicle: ["Diesel (vehicle)", 2.5349],         // kgCO2e/litre - IPCC 2006
  petrolVehicle: ["Petrol/Gasoline (vehicle)", 2.1755], // kgCO2e/litre - IPCC 2006
  usElectricity: ["Grid Electricity (US Average)", 0.3857], // kgCO2e/kWh - EPA eGRID
  shortHaulFlight: ["Short-haul flight (economy)", 0.15031], // kgCO2e/pass-km - DEFRA
  longHaulFlight: ["Long-haul flight (economy)", 0.1466],    // kgCO2e/pass-km - DEFRA
  wasteToLandfill: ["Aggregates - Landfill", 1.26338],  // kgCO2e/tonne - DEFRA
  hotelStay: ["Hotel Stay - UK", 10.4],                 // kgCO2e/room-night - DEFRA
} as const;

type EfKey = keyof typeof EF_LOOKUP;
const EF = {} as Record<EfKey, string>;

async function resolveFactorIds(): Promise<void> {
  for (const [key, [activityType, value]] of Object.entries(EF_LOOKUP) as [EfKey, readonly [string, number]][]) {
    const [row] = await db
      .select({ id: emissionFactors.id })
      .from(emissionFactors)
      .where(and(
        eq(emissionFactors.activityType, activityType),
        sql`abs(${emissionFactors.co2eFactor} - ${value}) < 0.00001`,
        isNull(emissionFactors.organizationId),
      ))
      .limit(1);
    if (!row) throw new Error(`Demo seed needs library factor "${activityType}" (${value}); seed the factor library first.`);
    EF[key] = row.id;
  }
}


export async function seedDemoData() {
  if (isProduction()) return;
  try {
    const existing = await db.select().from(users).where(eq(users.username, "demo"));
    if (existing.length > 0) return;

    console.log("[demo-seed] Seeding demo account and data...");
    await resolveFactorIds();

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
      country: "United States",
      contactName: "Sarah Chen",
      contactEmail: "s.chen@alpinemanufacturing.com",
      notes: "Mid-size steel component manufacturer based in Colorado. Committed to 30% reduction by 2030.",
    }).returning();

    const [cascade] = await db.insert(clients).values({
      organizationId: demoOrg.id,
      name: "Cascade Hotels Group",
      industry: "Hospitality",
      country: "United States",
      contactName: "Marcus Rivera",
      contactEmail: "m.rivera@cascadehotels.com",
      notes: "Regional hotel group with 12 properties across the Pacific Northwest. Targeting net zero by 2040.",
    }).returning();

    const [pacific] = await db.insert(clients).values({
      organizationId: demoOrg.id,
      name: "Pacific Logistics Ltd.",
      industry: "Transportation & Logistics",
      country: "United States",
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
        emissionFactorId: EF.naturalGas,
        totalCo2e: 4200000 * 0.18456,
        dataQuality: "measured", verificationStatus: "third_party_verified",
        evidenceReference: "Utility invoice NG-2024-001 to NG-2024-012",
      },
      {
        projectId: alpineProject.id,
        scope: 1, scopeCategory: "mobile_combustion",
        description: "Diesel — company fleet (12 vehicles, forklifts)",
        activityData: 48500, activityUnit: "litres",
        emissionFactorId: EF.dieselVehicle,
        totalCo2e: 48500 * 2.5349,
        dataQuality: "measured", verificationStatus: "internal_review",
        evidenceReference: "Fuel card records Q1–Q4 2024",
      },
      {
        projectId: alpineProject.id,
        scope: 1, scopeCategory: "fugitive_emissions",
        description: "Refrigerant losses — R-410A (HVAC systems)",
        activityData: 18, activityUnit: "kg",
        emissionFactorId: null, customEmissionFactor: 2088, customFactorSource: "IPCC AR5 — R-410A GWP 2088",
        totalCo2e: 18 * 2088,
        dataQuality: "calculated", verificationStatus: "internal_review",
        evidenceReference: "Refrigerant service log 2024",
      },
      {
        projectId: alpineProject.id,
        scope: 2, scopeCategory: "purchased_electricity",
        description: "Grid electricity — all facilities (location-based)",
        activityData: 7200000, activityUnit: "kWh",
        emissionFactorId: EF.usElectricity,
        totalCo2e: 7200000 * 0.3857,
        dataQuality: "measured", verificationStatus: "third_party_verified",
        evidenceReference: "Xcel Energy bills Jan–Dec 2024",
      },
      {
        projectId: alpineProject.id,
        scope: 3, scopeCategory: "cat6_business_travel",
        description: "Employee air travel — domestic & international conferences",
        activityData: 380000, activityUnit: "passenger-km",
        emissionFactorId: EF.longHaulFlight,
        totalCo2e: 380000 * 0.1466,
        dataQuality: "calculated", verificationStatus: "internal_review",
        evidenceReference: "Concur expense report export 2024",
      },
      {
        projectId: alpineProject.id,
        scope: 3, scopeCategory: "cat5_waste",
        description: "Solid waste — manufacturing scrap to landfill",
        activityData: 340, activityUnit: "tonnes",
        emissionFactorId: EF.wasteToLandfill,
        totalCo2e: 340 * 1.26338,
        dataQuality: "calculated", verificationStatus: "unverified",
        evidenceReference: "Waste hauler manifests 2024",
      },
      {
        projectId: alpineProject.id,
        scope: 3, scopeCategory: "cat4_upstream_transport",
        description: "Upstream freight — inbound raw materials (estimated)",
        activityData: 2800, activityUnit: "tonne-km (thousands)",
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
        emissionFactorId: EF.naturalGas,
        totalCo2e: 6800000 * 0.18456,
        dataQuality: "measured", verificationStatus: "third_party_verified",
        evidenceReference: "Gas utility bills — all properties 2024",
      },
      {
        projectId: cascadeProject.id,
        scope: 1, scopeCategory: "stationary_combustion",
        description: "Diesel — backup generators (emergency power)",
        activityData: 12000, activityUnit: "litres",
        emissionFactorId: EF.dieselStationary,
        totalCo2e: 12000 * 2.5359,
        dataQuality: "measured", verificationStatus: "internal_review",
        evidenceReference: "Generator fuel logs 2024",
      },
      {
        projectId: cascadeProject.id,
        scope: 2, scopeCategory: "purchased_electricity",
        description: "Grid electricity — all 12 hotel properties (location-based)",
        activityData: 18500000, activityUnit: "kWh",
        emissionFactorId: EF.usElectricity,
        totalCo2e: 18500000 * 0.3857,
        dataQuality: "measured", verificationStatus: "third_party_verified",
        evidenceReference: "Consolidated utility data — ENERGY STAR Portfolio Manager",
      },
      {
        projectId: cascadeProject.id,
        scope: 3, scopeCategory: "cat1_purchased_goods",
        description: "Hotel guest stays — visitor accommodation emissions",
        activityData: 42000, activityUnit: "room-nights",
        emissionFactorId: EF.hotelStay,
        totalCo2e: 42000 * 10.4,
        dataQuality: "calculated", verificationStatus: "internal_review",
        evidenceReference: "PMS occupancy report FY2024",
      },
      {
        projectId: cascadeProject.id,
        scope: 3, scopeCategory: "cat6_business_travel",
        description: "Employee air travel — regional management meetings",
        activityData: 95000, activityUnit: "passenger-km",
        emissionFactorId: EF.shortHaulFlight,
        totalCo2e: 95000 * 0.15031,
        dataQuality: "calculated", verificationStatus: "unverified",
        evidenceReference: "Expense reports — travel category 2024",
      },
      {
        projectId: cascadeProject.id,
        scope: 3, scopeCategory: "cat5_waste",
        description: "Hotel operational waste — mixed waste to landfill",
        activityData: 520, activityUnit: "tonnes",
        emissionFactorId: EF.wasteToLandfill,
        totalCo2e: 520 * 1.26338,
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
        emissionFactorId: EF.dieselVehicle,
        totalCo2e: 185000 * 2.5349,
        dataQuality: "measured", verificationStatus: "third_party_verified",
        evidenceReference: "Fleet telematics fuel consumption data 2024",
      },
      {
        projectId: pacificProject.id,
        scope: 1, scopeCategory: "mobile_combustion",
        description: "Petrol — company cars & light vans (20 vehicles)",
        activityData: 28000, activityUnit: "litres",
        emissionFactorId: EF.petrolVehicle,
        totalCo2e: 28000 * 2.1755,
        dataQuality: "measured", verificationStatus: "internal_review",
        evidenceReference: "Fuel card data — light fleet 2024",
      },
      {
        projectId: pacificProject.id,
        scope: 2, scopeCategory: "purchased_electricity",
        description: "Grid electricity — depot & office facilities",
        activityData: 620000, activityUnit: "kWh",
        emissionFactorId: EF.usElectricity,
        totalCo2e: 620000 * 0.3857,
        dataQuality: "measured", verificationStatus: "internal_review",
        evidenceReference: "PG&E utility bills 2024",
      },
      {
        projectId: pacificProject.id,
        scope: 3, scopeCategory: "cat4_upstream_transport",
        description: "Contracted haulage — subcontracted freight movements",
        activityData: 1200, activityUnit: "tonne-km (thousands)",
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
        emissionFactorId: EF.shortHaulFlight,
        totalCo2e: 68000 * 0.15031,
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
    await resolveFactorIds();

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
      country: "United States",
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
        emissionFactorId: EF.naturalGas,
        totalCo2e: 145000 * 0.18456,
        dataQuality: "measured", verificationStatus: "internal_review",
        evidenceReference: "Puget Sound Energy bills Jan–Dec 2024",
        gwpSource: "AR5",
      },
      {
        projectId: project.id,
        scope: 1, scopeCategory: "mobile_combustion",
        description: "Diesel — delivery vans (2 vehicles, daily wholesale route)",
        activityData: 6800, activityUnit: "litres",
        emissionFactorId: EF.dieselVehicle,
        totalCo2e: 6800 * 2.5349,
        dataQuality: "measured", verificationStatus: "internal_review",
        evidenceReference: "Fleet fuel receipts Q1–Q4 2024",
        gwpSource: "AR5",
      },
      // Scope 2
      {
        projectId: project.id,
        scope: 2, scopeCategory: "purchased_electricity",
        description: "Grid electricity — all 3 bakery locations (location-based)",
        activityData: 210000, activityUnit: "kWh",
        emissionFactorId: EF.usElectricity,
        totalCo2e: 210000 * 0.3857,
        dataQuality: "measured", verificationStatus: "internal_review",
        evidenceReference: "Utility bills — all locations 2024",
        gwpSource: "AR5",
      },
      // Scope 3
      {
        projectId: project.id,
        scope: 3, scopeCategory: "cat5_waste",
        description: "Food waste & packaging — mixed waste to landfill",
        activityData: 22, activityUnit: "tonnes",
        emissionFactorId: EF.wasteToLandfill,
        totalCo2e: 22 * 1.26338,
        dataQuality: "calculated", verificationStatus: "unverified",
        evidenceReference: "Waste hauler pickup logs 2024",
        gwpSource: "AR5",
      },
      {
        projectId: project.id,
        scope: 3, scopeCategory: "cat6_business_travel",
        description: "Business travel — owner & manager flights to trade shows",
        activityData: 18000, activityUnit: "passenger-km",
        emissionFactorId: EF.shortHaulFlight,
        totalCo2e: 18000 * 0.15031,
        dataQuality: "calculated", verificationStatus: "unverified",
        evidenceReference: "Expense reports — air travel 2024",
        gwpSource: "AR5",
      },
      {
        projectId: project.id,
        scope: 3, scopeCategory: "cat4_upstream_transport",
        description: "Ingredients & supplies — estimated upstream freight",
        activityData: 85, activityUnit: "tonne-km (thousands)",
        emissionFactorId: null, customEmissionFactor: 0.096, customFactorSource: "DEFRA — HGV average laden",
        totalCo2e: 85000 * 0.096,
        dataQuality: "estimated", verificationStatus: "unverified",
        notes: "Estimated from supplier invoices. Primary supplier is 200km away.",
        gwpSource: "AR5",
      },
      {
        projectId: project.id,
        scope: 3, scopeCategory: "cat7_employee_commuting",
        description: "Employee commuting — 28 staff across 3 locations (estimated)",
        activityData: 420000, activityUnit: "passenger-km",
        emissionFactorId: null, customEmissionFactor: 0.17174, customFactorSource: "DEFRA 2025 — Average car (kgCO2e/km)",
        totalCo2e: 420000 * 0.17174,
        dataQuality: "estimated", verificationStatus: "unverified",
        notes: "Based on staff survey. Average 15km commute, 5 days/week, ~260 working days.",
        gwpSource: "AR5",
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
