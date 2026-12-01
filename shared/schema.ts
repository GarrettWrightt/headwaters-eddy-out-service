import { sql } from "drizzle-orm";
import { pgTable, text, varchar, integer, real, timestamp, boolean, jsonb, json, index, uniqueIndex, customType } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { PLAN_TIERS } from "./plan-tiers";
import type { FactorSnapshot } from "./factor-snapshot";
import type { InventoryBoundary } from "./inventory-boundary";
import type { InventorySnapshot } from "./recalculation";

export const sessions = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: json("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => ({
    expireIdx: index("IDX_session_expire").on(table.expire),
  }),
);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

// Private binary objects (organization logos). Served only through
// authenticated routes; replaces the Replit App Storage bucket.
export const storedObjects = pgTable("stored_objects", {
  key: text("key").primaryKey(),
  data: bytea("data").notNull(),
  size: integer("size").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Server-generated secrets kept in the database when no environment variable
// supplies them (e.g. the session signing secret on a fresh Vercel + Neon deploy).
export const appSecrets = pgTable("app_secrets", {
  name: text("name").primaryKey(),
  value: text("value").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const organizations = pgTable("organizations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  // Authenticated organization-logo route, or a legacy /uploads/logos reference.
  // Never a public bucket URL, signed URL, or arbitrary filesystem path.
  logoUrl: text("logo_url"),
  firmName: text("firm_name"),
  reportPreparer: text("report_preparer"),
  // White-label: report accent colour (hex) and whether reports omit the Headwaters name.
  brandColor: text("brand_color"),
  whiteLabel: boolean("white_label").notNull().default(false),
  // Contribute anonymized intensity to the cross-industry benchmark pool.
  contributeBenchmarks: boolean("contribute_benchmarks").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  planTier: text("plan_tier").default(PLAN_TIERS.FREE),
  subscriptionStatus: text("subscription_status").default("inactive"),
  clientsCreatedTotal: integer("clients_created_total").default(0),
});

export const insertOrganizationSchema = createInsertSchema(organizations).omit({ id: true, createdAt: true });
export type InsertOrganization = z.infer<typeof insertOrganizationSchema>;
export type Organization = typeof organizations.$inferSelect;

export const updateOrganizationBrandingSchema = z.object({
  firmName: z.string().optional(),
  reportPreparer: z.string().optional(),
  brandColor: z.string().regex(/^#?[0-9a-fA-F]{6}$/, "Brand colour must be a 6-digit hex value such as #0D9488").nullable().optional()
    .or(z.literal("")).transform((v) => (v ? (v.startsWith("#") ? v : `#${v}`).toUpperCase() : v === "" ? null : v)),
  whiteLabel: z.boolean().optional(),
  contributeBenchmarks: z.boolean().optional(),
});

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
  email: text("email"),
  userType: text("user_type").notNull().default("consultant"),
  companyName: text("company_name"),
  companyClientId: varchar("company_client_id"),
  organizationId: varchar("organization_id").references(() => organizations.id),
  role: text("role").notNull().default("admin"),
  emailVerified: boolean("email_verified").notNull().default(false),
  verificationToken: text("verification_token").unique(),
  notificationPreferences: jsonb("notification_preferences").$type<NotificationPreferences>(),
  onboardingReportDoneAt: timestamp("onboarding_report_done_at"),
  onboardingDismissedAt: timestamp("onboarding_dismissed_at"),
  hasSeenWelcome: boolean("has_seen_welcome").notNull().default(false),
  termsAcceptedAt: timestamp("terms_accepted_at"),
  termsVersion: text("terms_version"),
  // Client portal users (role "client") see only this client's inventories.
  portalClientId: varchar("portal_client_id"),
});

export type NotificationPreferences = {
  verificationStatusChange: boolean;
  reportGenerated: boolean;
};

export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export type PasswordResetToken = typeof passwordResetTokens.$inferSelect;

export const CURRENT_TERMS_VERSION = "2026-11-beta";

export const insertUserSchema = createInsertSchema(users).pick({
  username: true,
  password: true,
}).extend({
  email: z.string().email("Please enter a valid email address").optional(),
  userType: z.enum(["consultant", "business"]).default("consultant"),
  companyName: z.string().optional(),
  role: z.enum(["admin", "editor", "viewer"]).default("admin"),
});
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;

export const invitations = pgTable("invitations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull().references(() => organizations.id),
  email: text("email").notNull(),
  role: text("role").notNull().default("editor"),
  // Set for client portal invitations (role "client").
  clientId: varchar("client_id"),
  token: text("token").notNull().unique(),
  invitedBy: varchar("invited_by").references(() => users.id),
  acceptedAt: timestamp("accepted_at"),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertInvitationSchema = createInsertSchema(invitations).omit({ id: true, createdAt: true, acceptedAt: true });
export type InsertInvitation = z.infer<typeof insertInvitationSchema>;
export type Invitation = typeof invitations.$inferSelect;

export const clients = pgTable("clients", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").references(() => organizations.id),
  name: text("name").notNull(),
  industry: text("industry"),
  country: text("country"),
  contactEmail: text("contact_email"),
  contactName: text("contact_name"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertClientSchema = createInsertSchema(clients).omit({ id: true, createdAt: true });
export type InsertClient = z.infer<typeof insertClientSchema>;
export type Client = typeof clients.$inferSelect;

export const projects = pgTable("projects", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").references(() => organizations.id),
  clientId: varchar("client_id").notNull().references(() => clients.id),
  name: text("name").notNull(),
  reportingPeriodStart: text("reporting_period_start").notNull(),
  reportingPeriodEnd: text("reporting_period_end").notNull(),
  baselineYear: text("baseline_year"),
  methodology: text("methodology").default("GHG Protocol Corporate Standard"),
  status: text("status").default("active"),
  notes: text("notes"),
  projectType: text("project_type"),
  reportTitle: text("report_title"),
  preparerName: text("preparer_name"),
  country: text("country"),
  // ISO 3166-2 subdivision without the country prefix: US state ("MT") or Canadian province ("BC")
  stateProvince: text("state_province"),
  // US only: eGRID subregion acronym ("NWPP"). Defaults from the state; confirm by ZIP when a state spans several.
  gridSubregion: text("grid_subregion"),
  // Denominators for intensity metrics (ESRS E1, VSME, CDP) and the organisational boundary.
  revenue: real("revenue"),
  revenueCurrency: text("revenue_currency").default("USD"),
  employeeCount: integer("employee_count"),
  floorArea: real("floor_area"),
  floorAreaUnit: text("floor_area_unit").default("m2"),
  consolidationApproach: text("consolidation_approach"),
  // Sign-off: a preparer submits, a different admin approves, which locks the inventory.
  submittedAt: timestamp("submitted_at"),
  submittedBy: varchar("submitted_by"),
  lockedAt: timestamp("locked_at"),
  lockedBy: varchar("locked_by"),
  signoffNote: text("signoff_note"),
  // Totals at the latest approval, compared against later edits (base-year recalculation check).
  signoffSnapshot: jsonb("signoff_snapshot").$type<InventorySnapshot>(),
  // Change that counts as significant under the recalculation policy, in percent.
  recalcThresholdPct: real("recalc_threshold_pct").notNull().default(5),
  // Discount rate for annualizing reduction-action capex on the MAC curve, in percent.
  planDiscountRatePct: real("plan_discount_rate_pct").notNull().default(8),
  inventoryBoundary: jsonb("inventory_boundary").$type<InventoryBoundary>().notNull().default({}),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertProjectSchema = createInsertSchema(projects, {
  consolidationApproach: z.enum(["operational_control", "financial_control", "equity_share"]).nullable().optional(),
  floorAreaUnit: z.enum(["m2", "ft2"]).nullable().optional(),
  revenue: z.coerce.number().nonnegative().nullable().optional(),
  employeeCount: z.coerce.number().int().nonnegative().nullable().optional(),
  floorArea: z.coerce.number().nonnegative().nullable().optional(),
  recalcThresholdPct: z.coerce.number().min(0.5).max(50).optional(),
  planDiscountRatePct: z.coerce.number().min(0).max(30).optional(),
}).omit({
  id: true, createdAt: true, inventoryBoundary: true,
  // Sign-off fields change only through the sign-off endpoints.
  submittedAt: true, submittedBy: true, lockedAt: true, lockedBy: true, signoffNote: true, signoffSnapshot: true,
});
export type InsertProject = z.infer<typeof insertProjectSchema>;
export type Project = typeof projects.$inferSelect;

export const emissionFactors = pgTable("emission_factors", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  category: text("category").notNull(),
  subcategory: text("subcategory"),
  scope: integer("scope").notNull(),
  scopeCategory: text("scope_category"),
  activityType: text("activity_type").notNull(),
  unit: text("unit").notNull(),
  co2Factor: real("co2_factor").notNull(),
  ch4Factor: real("ch4_factor").default(0),
  n2oFactor: real("n2o_factor").default(0),
  co2eFactor: real("co2e_factor").notNull(),
  region: text("region").notNull(),
  country: text("country"),
  source: text("source").notNull(),
  sourceYear: text("source_year"),
  methodology: text("methodology"),
  isMarketBased: boolean("is_market_based").default(false),
  isLocationBased: boolean("is_location_based").default(true),
  gwpSource: text("gwp_source").default("AR5"),
  notes: text("notes"),
  organizationId: varchar("organization_id"),
  isCustom: boolean("is_custom").default(false),
  // Traceability for library factors (null for custom and pre-2026.11 factors).
  libraryId: text("library_id"),
  libraryVersion: text("library_version"),
  // "all" (CO2+CH4+N2O), "co2", "ch4_n2o", or "co2e" (published total only)
  gasCoverage: text("gas_coverage"),
  // Most specific location: ISO 3166 alpha-2 country, "US-eGRID-NWPP", "CA-BC"
  regionCode: text("region_code"),
  sourceLicense: text("source_license"),
  sourceUrl: text("source_url"),
  sourceFile: text("source_file"),
  sourceFileSha256: text("source_file_sha256"),
  sourceLocation: text("source_location"),
  dataYear: text("data_year"),
  // Retired library factors stay for entries that reference them but are hidden from pickers.
  isActive: boolean("is_active").notNull().default(true),
}, (table) => ({
  libraryVersionIdx: index("idx_emission_factors_library_version").on(table.libraryVersion),
}));

export const insertEmissionFactorSchema = createInsertSchema(emissionFactors).omit({ id: true });
export type InsertEmissionFactor = z.infer<typeof insertEmissionFactorSchema>;
export type EmissionFactor = typeof emissionFactors.$inferSelect;

// Body schema for user-created custom emission factors (org-scoped).
export const createCustomEmissionFactorSchema = z.object({
  category: z.string().min(1, "Category is required"),
  subcategory: z.string().optional(),
  scope: z.coerce.number().int().min(1).max(3),
  scopeCategory: z.string().optional(),
  activityType: z.string().min(1, "Activity type is required"),
  unit: z.string().min(1, "Unit is required"),
  co2eFactor: z.coerce.number().positive("Emission factor must be greater than 0"),
  region: z.string().min(1).default("Custom"),
  country: z.string().optional(),
  source: z.string().min(1, "Source is required"),
  sourceYear: z.string().optional(),
  methodology: z.string().optional(),
  notes: z.string().optional(),
});
export type CreateCustomEmissionFactor = z.infer<typeof createCustomEmissionFactorSchema>;

export const emissionEntries = pgTable("emission_entries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  projectId: varchar("project_id").notNull().references(() => projects.id),
  scope: integer("scope").notNull(),
  scopeCategory: text("scope_category").notNull(),
  description: text("description").notNull(),
  activityData: real("activity_data").notNull(),
  activityUnit: text("activity_unit").notNull(),
  emissionFactorId: varchar("emission_factor_id").references(() => emissionFactors.id),
  customEmissionFactor: real("custom_emission_factor"),
  customFactorSource: text("custom_factor_source"),
  co2Emissions: real("co2_emissions"),
  ch4Emissions: real("ch4_emissions"),
  n2oEmissions: real("n2o_emissions"),
  totalCo2e: real("total_co2e"),
  percentageSplit: real("percentage_split"),
  splitNotes: text("split_notes"),
  cost: real("cost"),
  costCurrency: text("cost_currency").default("USD"),
  dataQuality: text("data_quality").default("measured"),
  evidenceReference: text("evidence_reference"),
  notes: text("notes"),
  calculationMethod: text("calculation_method"),
  factorSnapshot: jsonb("factor_snapshot").$type<FactorSnapshot>(),
  verificationStatus: text("verification_status").default("unverified"),
  verifiedBy: text("verified_by"),
  verifiedAt: timestamp("verified_at"),
  methodologyReference: text("methodology_reference"),
  gwpSource: text("gwp_source").default("AR5"),
  uncertaintyPct: real("uncertainty_pct"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertEmissionEntrySchema = createInsertSchema(emissionEntries).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertEmissionEntry = z.infer<typeof insertEmissionEntrySchema>;
export type EmissionEntry = typeof emissionEntries.$inferSelect;

export const auditLogs = pgTable("audit_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id"),
  projectId: varchar("project_id").references(() => projects.id),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: varchar("entity_id"),
  previousValue: jsonb("previous_value"),
  newValue: jsonb("new_value"),
  userId: varchar("user_id"),
  ipAddress: text("ip_address"),
  timestamp: timestamp("timestamp").defaultNow(),
  notes: text("notes"),
});

export const insertAuditLogSchema = createInsertSchema(auditLogs).omit({ id: true, timestamp: true });
export type InsertAuditLog = z.infer<typeof insertAuditLogSchema>;
export type AuditLog = typeof auditLogs.$inferSelect;

export const documents = pgTable("documents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  projectId: varchar("project_id").references(() => projects.id),
  entryId: varchar("entry_id").references(() => emissionEntries.id),
  name: text("name").notNull(),
  type: text("type"),
  url: text("url"),
  description: text("description"),
  // Also added by startup migrations; declared here so the schema sync keeps them.
  fileType: text("file_type"),
  fileSize: integer("file_size"),
  uploadedAt: timestamp("uploaded_at").defaultNow(),
});

export const insertDocumentSchema = createInsertSchema(documents).omit({ id: true, uploadedAt: true });
export type InsertDocument = z.infer<typeof insertDocumentSchema>;
export type Document = typeof documents.$inferSelect;

/**
 * Scope 2 contractual instruments (market-based method): certificates, power
 * purchase agreements, green tariffs and supplier-specific rates. Only
 * instruments passing every quality criterion reduce market-based Scope 2.
 */
export const scope2InstrumentTypes = {
  unbundled_certificate: "Energy attribute certificate bought separately (REC, GO, I-REC)",
  bundled_certificate: "Certificate bundled with the electricity (on-site or direct line)",
  ppa: "Power purchase agreement (physical or virtual)",
  green_tariff: "Utility green tariff or renewable product",
  supplier_specific: "Supplier-specific emission rate (from the utility)",
} as const;
export const instrumentQualityCriteria = {
  conveysAttributes: "Conveys the emission rate of the generation it represents",
  uniqueClaim: "Is the only claim on that generation (tracked, not double counted)",
  retiredForReporter: "Is retired or cancelled on behalf of this organisation",
  vintageMatches: "Comes from generation close in time to the reporting period",
  sameMarket: "Comes from the same market as the electricity consumed",
} as const;
export type InstrumentQuality = Partial<Record<keyof typeof instrumentQualityCriteria, boolean>>;

export const scope2Instruments = pgTable("scope2_instruments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  projectId: varchar("project_id").notNull().references(() => projects.id),
  type: text("type").notNull(),
  description: text("description").notNull(),
  mwh: real("mwh").notNull(),
  // kgCO2e per kWh conveyed by the instrument: 0 for renewable certificates and PPAs.
  emissionFactor: real("emission_factor").notNull().default(0),
  market: text("market"),
  vintage: text("vintage"),
  certificateReference: text("certificate_reference"),
  quality: jsonb("quality").$type<InstrumentQuality>().notNull().default({}),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertScope2InstrumentSchema = createInsertSchema(scope2Instruments, {
  type: z.enum(Object.keys(scope2InstrumentTypes) as [string, ...string[]]),
  description: z.string().trim().min(1).max(500),
  mwh: z.coerce.number().positive("MWh must be greater than 0").max(1e9),
  emissionFactor: z.coerce.number().min(0).max(5),
  quality: z.record(z.boolean()).optional(),
}).omit({ id: true, createdAt: true });
export type InsertScope2Instrument = z.infer<typeof insertScope2InstrumentSchema>;
export type Scope2Instrument = typeof scope2Instruments.$inferSelect;

// Supplier data requests: a tokenized link a supplier opens without an account
// to report its emissions (VSME B3 figures, or an allocation to this customer).
export const supplierRequests = pgTable("supplier_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull().references(() => organizations.id),
  projectId: varchar("project_id").notNull().references(() => projects.id),
  supplierName: text("supplier_name").notNull(),
  supplierEmail: text("supplier_email"),
  // Annual spend with the supplier, used for revenue-share allocation.
  spend: real("spend"),
  spendCurrency: text("spend_currency").notNull().default("USD"),
  scopeCategory: text("scope_category").notNull().default("cat1_purchased_goods"),
  // Spend-based entry the supplier's answer replaces when applied.
  replacesEntryId: varchar("replaces_entry_id"),
  message: text("message"),
  dueDate: timestamp("due_date"),
  token: varchar("token", { length: 64 }).notNull().unique(),
  status: text("status").notNull().default("sent"),
  response: jsonb("response").$type<Record<string, unknown>>(),
  respondedAt: timestamp("responded_at"),
  appliedEntryId: varchar("applied_entry_id"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
}, (t) => [index("supplier_requests_project_idx").on(t.projectId)]);

// Supplier emissions network: a supplier's answer saved once and reusable on any
// of this organization's projects. Keyed by normalized supplier name per org.
export const supplierProfiles = pgTable("supplier_profiles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull().references(() => organizations.id),
  name: text("name").notNull(),
  normalizedName: text("normalized_name").notNull(),
  reportingYear: integer("reporting_year"),
  response: jsonb("response").$type<Record<string, unknown>>().notNull(),
  thirdPartyVerified: boolean("third_party_verified").notNull().default(false),
  sourceRequestId: varchar("source_request_id"),
  timesApplied: integer("times_applied").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (t) => [index("supplier_profiles_org_idx").on(t.organizationId), uniqueIndex("supplier_profiles_org_name_idx").on(t.organizationId, t.normalizedName)]);
export type SupplierProfile = typeof supplierProfiles.$inferSelect;
export type InsertSupplierProfile = typeof supplierProfiles.$inferInsert;

// Compliance obligations: a regulation assigned to a project with a confirmed due date.
// Anonymous benchmark samples: one per project, refreshed at sign-off. No client
// name is stored; the pool powers cross-industry percentile ranking.
export const benchmarkSamples = pgTable("benchmark_samples", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  projectId: varchar("project_id").notNull().unique(),
  organizationId: varchar("organization_id").notNull(),
  industry: text("industry").notNull(),
  periodEndYear: integer("period_end_year"),
  revenueCurrency: text("revenue_currency"),
  perRevenueM: real("per_revenue_m"),
  perEmployee: real("per_employee"),
  totalMarketT: real("total_market_t").notNull(),
  scope1Share: real("scope1_share"),
  scope2Share: real("scope2_share"),
  scope3Share: real("scope3_share"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (t) => [index("benchmark_samples_industry_idx").on(t.industry)]);
export type BenchmarkSample = typeof benchmarkSamples.$inferSelect;
export type InsertBenchmarkSample = typeof benchmarkSamples.$inferInsert;

// Ingestion sources: a token that lets an external system push activity rows to a project.
export const ingestionSources = pgTable("ingestion_sources", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull().references(() => organizations.id),
  projectId: varchar("project_id").notNull().references(() => projects.id),
  name: text("name").notNull(),
  kind: text("kind").notNull().default("api"),
  token: varchar("token", { length: 64 }).notNull().unique(),
  active: boolean("active").notNull().default(true),
  lastReceivedAt: timestamp("last_received_at"),
  recordCount: integer("record_count").notNull().default(0),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
}, (t) => [index("ingestion_sources_project_idx").on(t.projectId)]);
export type IngestionSource = typeof ingestionSources.$inferSelect;
export type InsertIngestionSource = typeof ingestionSources.$inferInsert;

export const complianceObligations = pgTable("compliance_obligations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull().references(() => organizations.id),
  projectId: varchar("project_id").notNull().references(() => projects.id),
  regulationId: text("regulation_id").notNull(),
  reportingYear: integer("reporting_year").notNull(),
  dueDate: timestamp("due_date"),
  status: text("status").notNull().default("tracking"),
  filedAt: timestamp("filed_at"),
  notes: text("notes"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
}, (t) => [index("compliance_obligations_org_idx").on(t.organizationId), index("compliance_obligations_project_idx").on(t.projectId)]);
export type ComplianceObligation = typeof complianceObligations.$inferSelect;
export type InsertComplianceObligation = typeof complianceObligations.$inferInsert;

// The two-sided supplier network: a supplier's own figures, shared with consent
// across every organization that buys from them. Global, not org-scoped.
export const networkSuppliers = pgTable("network_suppliers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  normalizedName: text("normalized_name").notNull(),
  displayName: text("display_name").notNull(),
  domain: text("domain"),
  response: jsonb("response").$type<Record<string, unknown>>().notNull(),
  reportingYear: integer("reporting_year"),
  thirdPartyVerified: boolean("third_party_verified").notNull().default(false),
  shareToken: varchar("share_token", { length: 64 }).notNull().unique(),
  consentedAt: timestamp("consented_at").defaultNow(),
  revokedAt: timestamp("revoked_at"),
  contributedByOrg: varchar("contributed_by_org"),
  timesApplied: integer("times_applied").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (t) => [index("network_suppliers_name_idx").on(t.normalizedName), index("network_suppliers_domain_idx").on(t.domain)]);
export type NetworkSupplier = typeof networkSuppliers.$inferSelect;
export type InsertNetworkSupplier = typeof networkSuppliers.$inferInsert;

export const insertSupplierRequestSchema = z.object({
  supplierName: z.string().trim().min(1).max(200),
  supplierEmail: z.string().trim().email().max(320).optional().or(z.literal("")).transform((v) => v || undefined),
  spend: z.coerce.number().positive().max(1e12).optional().or(z.literal("")).transform((v) => (v === "" ? undefined : v)),
  spendCurrency: z.string().trim().length(3).toUpperCase().default("USD"),
  scopeCategory: z.string().regex(/^cat\d{1,2}_[a-z_]+$/).default("cat1_purchased_goods"),
  replacesEntryId: z.string().max(64).optional().or(z.literal("")).transform((v) => v || undefined),
  message: z.string().trim().max(2000).optional(),
  dueDate: z.coerce.date().optional().or(z.literal("")).transform((v) => (v === "" ? undefined : v)),
});
export type SupplierRequest = typeof supplierRequests.$inferSelect;
export type InsertSupplierRequest = typeof supplierRequests.$inferInsert;

// Read-only client share links for one inventory. The token is the only credential.
export const projectShares = pgTable("project_shares", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull().references(() => organizations.id),
  projectId: varchar("project_id").notNull().references(() => projects.id),
  token: varchar("token", { length: 64 }).notNull().unique(),
  label: text("label"),
  expiresAt: timestamp("expires_at"),
  revokedAt: timestamp("revoked_at"),
  viewCount: integer("view_count").notNull().default(0),
  lastViewedAt: timestamp("last_viewed_at"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
}, (t) => [index("project_shares_project_idx").on(t.projectId)]);

export const insertProjectShareSchema = z.object({
  label: z.string().trim().max(120).optional(),
  expiresInDays: z.coerce.number().int().min(1).max(365).optional().or(z.literal("")).transform((v) => (v === "" ? undefined : v)),
});
export type ProjectShare = typeof projectShares.$inferSelect;
export type InsertProjectShare = typeof projectShares.$inferInsert;

// Reduction plan: actions with abatement and cost, for the MAC curve and gap-to-target.
export const reductionActions = pgTable("reduction_actions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  projectId: varchar("project_id").notNull().references(() => projects.id),
  name: text("name").notNull(),
  category: text("category").notNull().default("other"),
  scope: integer("scope").notNull(),
  abatementT: real("abatement_t").notNull(),
  capex: real("capex"),
  annualSavings: real("annual_savings"),
  lifetimeYears: integer("lifetime_years"),
  startYear: integer("start_year"),
  status: text("status").notNull().default("idea"),
  owner: text("owner"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
}, (t) => [index("reduction_actions_project_idx").on(t.projectId)]);

const optionalNumber = (schema: z.ZodNumber) => z.union([schema, z.literal(""), z.null()]).optional().transform((v) => (v === "" || v == null ? null : v));
export const insertReductionActionSchema = z.object({
  name: z.string().trim().min(1).max(200),
  category: z.enum(["efficiency", "renewable_electricity", "electrification", "fuel_switch", "refrigerants", "travel", "supply_chain", "waste", "other"]).default("other"),
  scope: z.coerce.number().int().min(1).max(3),
  abatementT: z.coerce.number().min(0).max(1e9),
  capex: optionalNumber(z.coerce.number().min(0).max(1e12)),
  annualSavings: optionalNumber(z.coerce.number().min(-1e12).max(1e12)),
  lifetimeYears: optionalNumber(z.coerce.number().int().min(1).max(60)),
  startYear: optionalNumber(z.coerce.number().int().min(2000).max(2100)),
  status: z.enum(["idea", "planned", "in_progress", "done"]).default("idea"),
  owner: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
});
export type ReductionAction = typeof reductionActions.$inferSelect;
export type InsertReductionAction = typeof reductionActions.$inferInsert;

// Data collection tasks: a data item assigned to a person (often at the client),
// who answers through a tokenized link and gets automatic reminders.
export const dataTasks = pgTable("data_tasks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull().references(() => organizations.id),
  projectId: varchar("project_id").notNull().references(() => projects.id),
  title: text("title").notNull(),
  details: text("details"),
  scopeCategory: text("scope_category"),
  assigneeName: text("assignee_name"),
  assigneeEmail: text("assignee_email"),
  dueDate: timestamp("due_date"),
  status: text("status").notNull().default("open"),
  token: varchar("token", { length: 64 }).notNull().unique(),
  response: jsonb("response").$type<{ note?: string; value?: number | null; unit?: string; link?: string; name?: string; submittedAt?: string }>(),
  reminderCount: integer("reminder_count").notNull().default(0),
  lastRemindedAt: timestamp("last_reminded_at"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
  completedAt: timestamp("completed_at"),
}, (t) => [index("data_tasks_project_idx").on(t.projectId), index("data_tasks_status_idx").on(t.status)]);

export const insertDataTaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  details: z.string().trim().max(2000).optional(),
  scopeCategory: z.string().max(64).optional().or(z.literal("")).transform((v) => v || undefined),
  assigneeName: z.string().trim().max(120).optional(),
  assigneeEmail: z.string().trim().email().max(320).optional().or(z.literal("")).transform((v) => v || undefined),
  dueDate: z.coerce.date().optional().or(z.literal("")).transform((v) => (v === "" ? undefined : v)),
});
export const dataTaskResponseSchema = z.object({
  note: z.string().trim().min(1, "Add a short answer or note").max(4000),
  value: z.union([z.coerce.number().finite(), z.literal(""), z.null()]).optional().transform((v) => (v === "" || v == null ? null : v)),
  unit: z.string().trim().max(40).optional(),
  link: z.string().trim().url("Enter a full link starting with https://").max(1000).optional().or(z.literal("")).transform((v) => v || undefined),
  name: z.string().trim().max(120).optional(),
});
export type DataTask = typeof dataTasks.$inferSelect;
export type InsertDataTask = typeof dataTasks.$inferInsert;

// Saved inventory setups a consultant reuses across similar clients.
export const projectTemplates = pgTable("project_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull().references(() => organizations.id),
  name: text("name").notNull(),
  description: text("description"),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
}, (t) => [index("project_templates_org_idx").on(t.organizationId)]);
export type ProjectTemplate = typeof projectTemplates.$inferSelect;
export type InsertProjectTemplate = typeof projectTemplates.$inferInsert;

export const reductionTargets = pgTable("reduction_targets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  projectId: varchar("project_id").notNull().references(() => projects.id),
  targetYear: text("target_year").notNull(),
  baselineYear: text("baseline_year").notNull(),
  baselineEmissions: real("baseline_emissions").notNull(),
  targetReductionPct: real("target_reduction_pct").notNull(),
  targetAbsoluteKg: real("target_absolute_kg"),
  scope: integer("scope"),
  methodology: text("methodology").default("Absolute reduction"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertReductionTargetSchema = createInsertSchema(reductionTargets).omit({ id: true, createdAt: true });
export type InsertReductionTarget = z.infer<typeof insertReductionTargetSchema>;
export type ReductionTarget = typeof reductionTargets.$inferSelect;

export const scopeCategories = {
  1: [
    { key: "stationary_combustion", label: "Stationary Combustion", description: "Boilers, furnaces, generators" },
    { key: "mobile_combustion", label: "Mobile Combustion", description: "Company-owned vehicles" },
    { key: "fugitive_emissions", label: "Fugitive Emissions", description: "Refrigerants, AC, fire suppression" },
    { key: "process_emissions", label: "Process Emissions", description: "Industrial processes" },
  ],
  2: [
    { key: "purchased_electricity", label: "Purchased Electricity", description: "Grid electricity consumption" },
    { key: "purchased_heat_steam", label: "Purchased Heat/Steam", description: "District heating, steam" },
    { key: "purchased_cooling", label: "Purchased Cooling", description: "District cooling" },
    { key: "renewable_onsite", label: "Onsite Renewable Generation", description: "Self-generated solar, wind, etc." },
    { key: "renewable_ppa", label: "Power Purchase Agreement (PPA)", description: "Contracted renewable electricity" },
    { key: "renewable_rec", label: "RECs / GOs / EACs", description: "Renewable energy certificates" },
    { key: "green_tariff", label: "Green Tariff / Utility Program", description: "Utility green energy program" },
  ],
  3: [
    { key: "cat1_purchased_goods", label: "Cat 1: Purchased Goods & Services", description: "Upstream goods and services" },
    { key: "cat2_capital_goods", label: "Cat 2: Capital Goods", description: "Capital equipment" },
    { key: "cat3_fuel_energy", label: "Cat 3: Fuel & Energy Activities", description: "Not in Scope 1/2" },
    { key: "cat4_upstream_transport", label: "Cat 4: Upstream Transport", description: "Inbound logistics" },
    { key: "cat5_waste", label: "Cat 5: Waste in Operations", description: "Waste disposal" },
    { key: "cat6_business_travel", label: "Cat 6: Business Travel", description: "Employee travel" },
    { key: "cat7_commuting", label: "Cat 7: Employee Commuting", description: "Employee commuting" },
    { key: "cat8_upstream_leased", label: "Cat 8: Upstream Leased Assets", description: "Leased assets" },
    { key: "cat9_downstream_transport", label: "Cat 9: Downstream Transport", description: "Outbound logistics" },
    { key: "cat10_processing", label: "Cat 10: Processing of Sold Products", description: "Downstream processing" },
    { key: "cat11_use_of_sold", label: "Cat 11: Use of Sold Products", description: "Product use phase" },
    { key: "cat12_end_of_life", label: "Cat 12: End-of-Life Treatment", description: "Product disposal" },
    { key: "cat13_downstream_leased", label: "Cat 13: Downstream Leased Assets", description: "Leased to others" },
    { key: "cat14_franchises", label: "Cat 14: Franchises", description: "Franchise operations" },
    { key: "cat15_investments", label: "Cat 15: Investments", description: "Investment emissions" },
  ],
} as const;

export const dataQualityOptions = [
  { value: "measured", label: "Measured / Primary", description: "Direct metering or invoices" },
  { value: "calculated", label: "Calculated / Secondary", description: "Derived from models or estimates" },
  { value: "estimated", label: "Estimated / Tertiary", description: "Industry averages or proxies" },
  { value: "extrapolated", label: "Extrapolated", description: "Scaled from partial data" },
] as const;

export const verificationStatusOptions = [
  { value: "unverified", label: "Unverified", description: "Not yet reviewed" },
  { value: "internal_review", label: "Internal Review", description: "Reviewed by internal team" },
  { value: "third_party_verified", label: "Third-Party Verified", description: "Verified by accredited body" },
  { value: "assured", label: "Assured (ISO 14064-3)", description: "Independent assurance obtained" },
] as const;

// Tracks the latest known reading for a telemetry sensor (e.g. a cumulative
// fuel meter or engine-hours counter from an IoT feed) so subsequent imports
// can compute a delta ("usage since last import") instead of re-importing the
// raw cumulative total. `purpose` separates emission-relevant meters ("fuel")
// from meters kept only for utilization/maintenance tracking ("utilization").
export const telemetryMeterReadings = pgTable(
  "telemetry_meter_readings",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull().references(() => organizations.id),
    projectId: varchar("project_id").notNull().references(() => projects.id),
    sensorId: text("sensor_id").notNull(),
    deviceId: text("device_id"),
    deviceName: text("device_name"),
    sensorName: text("sensor_name"),
    channel: text("channel"),
    sensorType: text("sensor_type"),
    unit: text("unit"),
    purpose: text("purpose").notNull(), // "fuel" | "utilization"
    lastValue: real("last_value").notNull(),
    lastTimestamp: timestamp("last_timestamp").notNull(),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => ({
    orgSensorIdx: index("IDX_telemetry_org_sensor").on(table.organizationId, table.sensorId),
  }),
);

export const insertTelemetryMeterReadingSchema = createInsertSchema(telemetryMeterReadings).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertTelemetryMeterReading = z.infer<typeof insertTelemetryMeterReadingSchema>;
export type TelemetryMeterReading = typeof telemetryMeterReadings.$inferSelect;

export const gwpSourceOptions = [
  { value: "AR4", label: "IPCC AR4 (2007)", description: "Fourth Assessment Report GWP values" },
  { value: "AR5", label: "IPCC AR5 (2014)", description: "Fifth Assessment Report GWP values (recommended)" },
  { value: "AR6", label: "IPCC AR6 (2021)", description: "Sixth Assessment Report GWP values" },
] as const;
