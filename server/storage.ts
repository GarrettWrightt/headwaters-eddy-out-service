import { db } from "./db";
import { eq, sql, and, or } from "drizzle-orm";
import type { BoundaryDecision } from "@shared/inventory-boundary";
import {
  users, clients, projects, emissionFactors, emissionEntries, auditLogs, documents, reductionTargets,
  organizations, invitations, passwordResetTokens, telemetryMeterReadings,
  type NotificationPreferences,
  type User, type InsertUser,
  type Client, type InsertClient,
  type Project, type InsertProject,
  type EmissionFactor, type InsertEmissionFactor,
  type EmissionEntry, type InsertEmissionEntry,
  type AuditLog, type InsertAuditLog,
  type Document, type InsertDocument,
  type ReductionTarget, type InsertReductionTarget,
  type Scope2Instrument, type InsertScope2Instrument, scope2Instruments,
  type SupplierRequest, type InsertSupplierRequest, supplierRequests,
  type SupplierProfile, type InsertSupplierProfile, supplierProfiles,
  type NetworkSupplier, type InsertNetworkSupplier, networkSuppliers,
  type ComplianceObligation, type InsertComplianceObligation, complianceObligations,
  type BenchmarkSample, type InsertBenchmarkSample, benchmarkSamples,
  type IngestionSource, type InsertIngestionSource, ingestionSources,
  type ProjectShare, type InsertProjectShare, projectShares,
  type ReductionAction, type InsertReductionAction, reductionActions,
  type DataTask, type InsertDataTask, dataTasks,
  type ProjectTemplate, type InsertProjectTemplate, projectTemplates,
  type Organization, type InsertOrganization,
  type Invitation, type InsertInvitation,
  type PasswordResetToken,
  type TelemetryMeterReading, type InsertTelemetryMeterReading,
} from "@shared/schema";

export interface IStorage {
  getOrganization(id: string): Promise<Organization | undefined>;
  createOrganization(org: InsertOrganization): Promise<Organization>;
  updateOrganizationStripe(id: string, data: Partial<Pick<Organization, "stripeCustomerId" | "stripeSubscriptionId" | "planTier" | "subscriptionStatus">>): Promise<Organization>;
  getOrganizationByStripeCustomerId(customerId: string): Promise<Organization | undefined>;
  updateOrganization(id: string, data: Partial<Pick<Organization, "firmName" | "reportPreparer" | "logoUrl" | "brandColor" | "whiteLabel" | "contributeBenchmarks">>): Promise<Organization>;
  compareAndSetOrganizationLogo(id: string, previous: string | null, next: string | null): Promise<boolean>;

  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  getUserByVerificationToken(token: string): Promise<User | undefined>;
  createUser(user: InsertUser & { organizationId?: string; role?: string; verificationToken?: string; termsAcceptedAt?: Date; termsVersion?: string }): Promise<User>;
  updateUser(id: string, data: Partial<Pick<User, "companyClientId" | "companyName" | "userType" | "organizationId" | "role" | "emailVerified" | "notificationPreferences" | "onboardingReportDoneAt" | "onboardingDismissedAt" | "hasSeenWelcome" | "termsVersion" | "termsAcceptedAt">> & { verificationToken?: string | null }): Promise<User>;
  getPortalUsers(organizationId: string, clientId: string): Promise<User[]>;
  getOrgMembers(organizationId: string): Promise<User[]>;
  removeOrgMember(userId: string, organizationId: string): Promise<void>;
  updateOrgMemberRole(orgId: string, userId: string, role: string): Promise<User>;
  getCustomEmissionFactorCount(organizationId: string): Promise<number>;

  updateUserPassword(id: string, hashedPassword: string): Promise<void>;

  createPasswordResetToken(userId: string, token: string, expiresAt: Date): Promise<PasswordResetToken>;
  getPasswordResetToken(token: string): Promise<PasswordResetToken | undefined>;
  deletePasswordResetToken(token: string): Promise<void>;
  deletePasswordResetTokensByUser(userId: string): Promise<void>;

  createInvitation(inv: InsertInvitation): Promise<Invitation>;
  getInvitationByToken(token: string): Promise<Invitation | undefined>;
  getOrgInvitations(organizationId: string): Promise<Invitation[]>;
  acceptInvitation(token: string, userId: string): Promise<void>;
  deleteInvitation(id: string): Promise<void>;

  incrementClientsCreatedTotal(organizationId: string): Promise<void>;
  getClients(organizationId: string): Promise<Client[]>;
  getClient(id: string, organizationId: string): Promise<Client | undefined>;
  createClient(client: InsertClient): Promise<Client>;
  updateClient(id: string, client: Partial<InsertClient>, organizationId: string): Promise<Client | undefined>;
  deleteClient(id: string, organizationId: string): Promise<void>;

  getProjects(organizationId: string): Promise<Project[]>;
  getProject(id: string, organizationId: string): Promise<Project | undefined>;
  getProjectsByClient(clientId: string, organizationId: string): Promise<Project[]>;
  createProject(project: InsertProject): Promise<Project>;
  updateProject(id: string, project: Partial<InsertProject>, organizationId: string): Promise<Project | undefined>;
  setBoundaryDecision(id: string, organizationId: string, target: string, decision: BoundaryDecision, ipAddress?: string): Promise<Project | undefined>;
  deleteProject(id: string, organizationId: string): Promise<void>;

  getEmissionFactors(organizationId?: string): Promise<EmissionFactor[]>;
  getEmissionFactor(id: string): Promise<EmissionFactor | undefined>;
  createEmissionFactor(ef: InsertEmissionFactor): Promise<EmissionFactor>;
  deleteEmissionFactor(id: string, organizationId: string): Promise<boolean>;
  bulkCreateEmissionFactors(efs: InsertEmissionFactor[]): Promise<number>;
  getEmissionFactorCount(): Promise<number>;

  getEmissionEntries(organizationId: string): Promise<EmissionEntry[]>;
  getEmissionEntriesByProject(projectId: string, organizationId: string): Promise<EmissionEntry[]>;
  getEmissionEntry(id: string, organizationId: string): Promise<EmissionEntry | undefined>;
  createEmissionEntry(entry: InsertEmissionEntry): Promise<EmissionEntry>;
  updateEmissionEntry(id: string, entry: Partial<InsertEmissionEntry>): Promise<EmissionEntry | undefined>;
  deleteEmissionEntry(id: string): Promise<void>;

  getAuditLogs(organizationId: string): Promise<AuditLog[]>;
  getAuditLogsByProject(projectId: string, organizationId?: string): Promise<AuditLog[]>;
  createAuditLog(log: InsertAuditLog): Promise<AuditLog>;

  getDocuments(organizationId: string): Promise<Document[]>;
  getDocumentsByProject(projectId: string): Promise<Document[]>;
  getDocument(id: string): Promise<Document | undefined>;
  createDocument(doc: InsertDocument): Promise<Document>;
  deleteDocument(id: string): Promise<void>;

  getReductionTargets(organizationId: string): Promise<ReductionTarget[]>;
  getReductionTargetsByProject(projectId: string): Promise<ReductionTarget[]>;
  getReductionTarget(id: string): Promise<ReductionTarget | undefined>;
  createReductionTarget(target: InsertReductionTarget): Promise<ReductionTarget>;
  deleteReductionTarget(id: string): Promise<void>;

  updateProjectSignoff(id: string, fields: Partial<Pick<Project, "submittedAt" | "submittedBy" | "lockedAt" | "lockedBy" | "signoffNote" | "signoffSnapshot">>): Promise<Project>;
  getScope2Instruments(projectId: string): Promise<Scope2Instrument[]>;
  createScope2Instrument(instrument: InsertScope2Instrument): Promise<Scope2Instrument>;
  deleteScope2Instrument(id: string, projectId: string): Promise<boolean>;
  getSupplierRequests(projectId: string): Promise<SupplierRequest[]>;
  getSupplierRequest(id: string, organizationId: string): Promise<SupplierRequest | undefined>;
  getSupplierRequestByToken(token: string): Promise<SupplierRequest | undefined>;
  createSupplierRequest(request: InsertSupplierRequest): Promise<SupplierRequest>;
  updateSupplierRequest(id: string, fields: Partial<SupplierRequest>): Promise<SupplierRequest | undefined>;
  getSupplierProfiles(organizationId: string): Promise<SupplierProfile[]>;
  getSupplierProfile(id: string, organizationId: string): Promise<SupplierProfile | undefined>;
  getSupplierProfileByName(organizationId: string, normalizedName: string): Promise<SupplierProfile | undefined>;
  upsertSupplierProfile(profile: InsertSupplierProfile): Promise<SupplierProfile>;
  incrementSupplierProfileApplied(id: string): Promise<void>;
  findNetworkSuppliersByName(normalizedName: string): Promise<NetworkSupplier[]>;
  getNetworkSupplier(id: string): Promise<NetworkSupplier | undefined>;
  getNetworkSupplierByToken(token: string): Promise<NetworkSupplier | undefined>;
  upsertNetworkSupplier(s: InsertNetworkSupplier & { matchDomain: string | null }): Promise<NetworkSupplier>;
  updateNetworkSupplier(id: string, fields: Partial<NetworkSupplier>): Promise<NetworkSupplier | undefined>;
  incrementNetworkSupplierApplied(id: string): Promise<void>;
  countNetworkSuppliers(): Promise<number>;
  getComplianceObligations(organizationId: string): Promise<ComplianceObligation[]>;
  getComplianceObligationsByProject(projectId: string): Promise<ComplianceObligation[]>;
  getComplianceObligation(id: string, organizationId: string): Promise<ComplianceObligation | undefined>;
  createComplianceObligation(o: InsertComplianceObligation): Promise<ComplianceObligation>;
  updateComplianceObligation(id: string, fields: Partial<ComplianceObligation>): Promise<ComplianceObligation | undefined>;
  deleteComplianceObligation(id: string, organizationId: string): Promise<boolean>;
  getBenchmarkSamplesByIndustry(industry: string): Promise<BenchmarkSample[]>;
  upsertBenchmarkSample(sample: InsertBenchmarkSample): Promise<void>;
  deleteBenchmarkSample(projectId: string): Promise<void>;
  getIngestionSources(projectId: string): Promise<IngestionSource[]>;
  getIngestionSource(id: string, organizationId: string): Promise<IngestionSource | undefined>;
  getIngestionSourceByToken(token: string): Promise<IngestionSource | undefined>;
  createIngestionSource(src: InsertIngestionSource): Promise<IngestionSource>;
  updateIngestionSource(id: string, fields: Partial<IngestionSource>): Promise<IngestionSource | undefined>;
  deleteIngestionSource(id: string, organizationId: string): Promise<boolean>;
  getProjectShares(projectId: string): Promise<ProjectShare[]>;
  getProjectShare(id: string, organizationId: string): Promise<ProjectShare | undefined>;
  getProjectShareByToken(token: string): Promise<ProjectShare | undefined>;
  createProjectShare(share: InsertProjectShare): Promise<ProjectShare>;
  updateProjectShare(id: string, fields: Partial<ProjectShare>): Promise<ProjectShare | undefined>;
  getReductionActions(projectId: string): Promise<ReductionAction[]>;
  createReductionAction(action: InsertReductionAction): Promise<ReductionAction>;
  updateReductionAction(id: string, projectId: string, fields: Partial<ReductionAction>): Promise<ReductionAction | undefined>;
  deleteReductionAction(id: string, projectId: string): Promise<boolean>;
  getDataTasks(projectId: string): Promise<DataTask[]>;
  getDataTask(id: string, organizationId: string): Promise<DataTask | undefined>;
  getDataTaskByToken(token: string): Promise<DataTask | undefined>;
  getOpenDataTasksWithEmail(): Promise<DataTask[]>;
  createDataTask(task: InsertDataTask): Promise<DataTask>;
  updateDataTask(id: string, fields: Partial<DataTask>): Promise<DataTask | undefined>;
  getProjectTemplates(organizationId: string): Promise<ProjectTemplate[]>;
  createProjectTemplate(t: InsertProjectTemplate): Promise<ProjectTemplate>;
  deleteProjectTemplate(id: string, organizationId: string): Promise<boolean>;

  getTelemetryReading(organizationId: string, sensorId: string): Promise<TelemetryMeterReading | undefined>;
  getTelemetryReadingsByProject(projectId: string, organizationId: string): Promise<TelemetryMeterReading[]>;
  upsertTelemetryReading(reading: InsertTelemetryMeterReading): Promise<TelemetryMeterReading>;
}

export class DatabaseStorage implements IStorage {
  async getOrganization(id: string) {
    const [org] = await db.select().from(organizations).where(eq(organizations.id, id));
    return org;
  }

  async getOrganizationByStripeCustomerId(customerId: string) {
    const [org] = await db.select().from(organizations).where(eq(organizations.stripeCustomerId, customerId));
    return org;
  }

  async updateOrganizationStripe(id: string, data: Partial<Pick<Organization, "stripeSubscriptionId" | "subscriptionStatus" | "planTier" | "stripeCustomerId">>) {
    const [updated] = await db.update(organizations).set(data).where(eq(organizations.id, id)).returning();
    return updated;
  }

  async createOrganization(org: InsertOrganization) {
    const [created] = await db.insert(organizations).values(org).returning();
    return created;
  }

  async updateOrganization(id: string, data: Partial<Pick<Organization, "firmName" | "reportPreparer" | "logoUrl" | "brandColor" | "whiteLabel" | "contributeBenchmarks">>) {
    const [updated] = await db.update(organizations).set(data).where(eq(organizations.id, id)).returning();
    return updated;
  }

  async compareAndSetOrganizationLogo(id: string, previous: string | null, next: string | null) {
    const result = await db.update(organizations).set({ logoUrl: next }).where(and(
      eq(organizations.id, id),
      sql`${organizations.logoUrl} IS NOT DISTINCT FROM ${previous}`,
    )).returning({ id: organizations.id });
    return result.length === 1;
  }

  async getUser(id: string) {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByUsername(username: string) {
    const [user] = await db.select().from(users).where(eq(users.username, username));
    return user;
  }

  async getUserByVerificationToken(token: string) {
    const [user] = await db.select().from(users).where(eq(users.verificationToken, token));
    return user;
  }

  async createUser(user: InsertUser & { organizationId?: string; role?: string; verificationToken?: string; termsAcceptedAt?: Date; termsVersion?: string }) {
    const [created] = await db.insert(users).values(user as typeof users.$inferInsert).returning();
    return created;
  }

  async updateUser(id: string, data: Partial<Pick<User, "companyClientId" | "companyName" | "userType" | "organizationId" | "role" | "emailVerified" | "notificationPreferences" | "onboardingReportDoneAt" | "onboardingDismissedAt" | "hasSeenWelcome" | "termsVersion" | "termsAcceptedAt">> & { verificationToken?: string | null }) {
    const [updated] = await db.update(users).set(data).where(eq(users.id, id)).returning();
    return updated;
  }

  async updateUserPassword(id: string, hashedPassword: string): Promise<void> {
    await db.update(users).set({ password: hashedPassword }).where(eq(users.id, id));
  }

  async createPasswordResetToken(userId: string, token: string, expiresAt: Date): Promise<PasswordResetToken> {
    const [created] = await db.insert(passwordResetTokens).values({ userId, token, expiresAt }).returning();
    return created;
  }

  async getPasswordResetToken(token: string): Promise<PasswordResetToken | undefined> {
    const [found] = await db.select().from(passwordResetTokens).where(eq(passwordResetTokens.token, token));
    return found;
  }

  async deletePasswordResetToken(token: string): Promise<void> {
    await db.delete(passwordResetTokens).where(eq(passwordResetTokens.token, token));
  }

  async deletePasswordResetTokensByUser(userId: string): Promise<void> {
    await db.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId));
  }

  // Team members only: client portal users never take a seat or count toward sign-off rules.
  async getOrgMembers(organizationId: string) {
    return db.select().from(users).where(and(eq(users.organizationId, organizationId), sql`${users.role} <> 'client'`));
  }

  async getPortalUsers(organizationId: string, clientId: string) {
    return db.select().from(users).where(and(eq(users.organizationId, organizationId), eq(users.role, "client"), eq(users.portalClientId, clientId)));
  }

  async removeOrgMember(userId: string, organizationId: string) {
    await db.update(users).set({ organizationId: sql`NULL` }).where(
      and(eq(users.id, userId), eq(users.organizationId, organizationId))
    );
  }

  async getCustomEmissionFactorCount(organizationId: string): Promise<number> {
    const result = await db.select({ count: sql<number>`count(*)` })
      .from(emissionFactors)
      .where(
        and(
          eq(emissionFactors.isCustom, true),
          eq(emissionFactors.organizationId, organizationId),
        )
      );
    return Number(result[0]?.count ?? 0);
  }

  async updateOrgMemberRole(orgId: string, userId: string, role: string): Promise<User> {
    const [updated] = await db.update(users).set({ role }).where(
      and(eq(users.id, userId), eq(users.organizationId, orgId))
    ).returning();
    return updated;
  }

  async createInvitation(inv: InsertInvitation) {
    const [created] = await db.insert(invitations).values(inv).returning();
    return created;
  }

  async getInvitationByToken(token: string) {
    const [inv] = await db.select().from(invitations).where(eq(invitations.token, token));
    return inv;
  }

  async getOrgInvitations(organizationId: string) {
    return db.select().from(invitations).where(eq(invitations.organizationId, organizationId));
  }

  async acceptInvitation(token: string, userId: string) {
    await db.update(invitations)
      .set({ acceptedAt: new Date() })
      .where(eq(invitations.token, token));
  }

  async deleteInvitation(id: string) {
    await db.delete(invitations).where(eq(invitations.id, id));
  }

  async incrementClientsCreatedTotal(organizationId: string) {
    await db.execute(sql`
      UPDATE organizations
      SET clients_created_total = COALESCE(clients_created_total, 0) + 1
      WHERE id = ${organizationId}
    `);
  }

  async getClients(organizationId: string) {
    return db.select().from(clients).where(eq(clients.organizationId, organizationId));
  }

  async getClient(id: string, organizationId: string) {
    const [client] = await db.select().from(clients).where(
      and(eq(clients.id, id), eq(clients.organizationId, organizationId))
    );
    return client;
  }

  async createClient(client: InsertClient) {
    const [created] = await db.insert(clients).values(client).returning();
    return created;
  }

  async updateClient(id: string, data: Partial<InsertClient>, organizationId: string) {
    const [updated] = await db.update(clients).set(data).where(
      and(eq(clients.id, id), eq(clients.organizationId, organizationId))
    ).returning();
    return updated;
  }

  async deleteClient(id: string, organizationId: string) {
    const client = await this.getClient(id, organizationId);
    if (!client) return;
    const clientProjects = await db.select().from(projects).where(
      and(eq(projects.clientId, id), eq(projects.organizationId, organizationId))
    );
    for (const project of clientProjects) {
      await this.deleteProject(project.id, organizationId);
    }
    await db.delete(clients).where(
      and(eq(clients.id, id), eq(clients.organizationId, organizationId))
    );
  }

  async getProjects(organizationId: string) {
    return db.select().from(projects).where(eq(projects.organizationId, organizationId));
  }

  async getProject(id: string, organizationId: string) {
    const [project] = await db.select().from(projects).where(
      and(eq(projects.id, id), eq(projects.organizationId, organizationId))
    );
    return project;
  }

  async getProjectsByClient(clientId: string, organizationId: string) {
    return db.select().from(projects).where(
      and(eq(projects.clientId, clientId), eq(projects.organizationId, organizationId))
    );
  }

  async createProject(project: InsertProject) {
    const [created] = await db.insert(projects).values(project).returning();
    return created;
  }

  async updateProject(id: string, data: Partial<InsertProject>, organizationId: string) {
    const [updated] = await db.update(projects).set(data).where(
      and(eq(projects.id, id), eq(projects.organizationId, organizationId))
    ).returning();
    return updated;
  }

  async setBoundaryDecision(id: string, organizationId: string, target: string, decision: BoundaryDecision, ipAddress?: string) {
    return db.transaction(async tx => {
      const [project] = await tx.select().from(projects)
        .where(and(eq(projects.id, id), eq(projects.organizationId, organizationId))).for("update");
      if (!project) return undefined;
      const [updated] = await tx.update(projects).set({
        inventoryBoundary: { ...project.inventoryBoundary, [target]: decision },
      }).where(and(eq(projects.id, id), eq(projects.organizationId, organizationId))).returning();
      await tx.insert(auditLogs).values({
        organizationId, projectId: id, entityType: "project", entityId: id,
        action: "update_inventory_boundary", userId: decision.updatedBy, ipAddress,
        previousValue: { target, decision: project.inventoryBoundary?.[target] ?? null },
        newValue: { target, decision },
        notes: `Reporting boundary decision for ${target}: ${decision.status}. Reason: ${decision.reason}`,
      });
      return updated;
    });
  }

  async deleteProject(id: string, organizationId: string) {
    const project = await this.getProject(id, organizationId);
    if (!project) return;
    await db.delete(auditLogs).where(eq(auditLogs.projectId, id));
    await db.delete(emissionEntries).where(eq(emissionEntries.projectId, id));
    await db.delete(reductionTargets).where(eq(reductionTargets.projectId, id));
    await db.delete(documents).where(eq(documents.projectId, id));
    await db.delete(telemetryMeterReadings).where(eq(telemetryMeterReadings.projectId, id));
    await db.delete(scope2Instruments).where(eq(scope2Instruments.projectId, id));
    await db.delete(supplierRequests).where(eq(supplierRequests.projectId, id));
    await db.delete(projectShares).where(eq(projectShares.projectId, id));
    await db.delete(reductionActions).where(eq(reductionActions.projectId, id));
    await db.delete(dataTasks).where(eq(dataTasks.projectId, id));
    await db.delete(complianceObligations).where(eq(complianceObligations.projectId, id));
    await db.delete(benchmarkSamples).where(eq(benchmarkSamples.projectId, id));
    await db.delete(ingestionSources).where(eq(ingestionSources.projectId, id));
    await db.delete(projects).where(
      and(eq(projects.id, id), eq(projects.organizationId, organizationId))
    );
  }

  async getEmissionFactors(organizationId?: string) {
    if (organizationId) {
      // Active shared library + this org's custom factors + retired library factors
      // that this org's saved entries still reference (so their details keep rendering).
      const referencedByOrg = db
        .selectDistinct({ id: emissionEntries.emissionFactorId })
        .from(emissionEntries)
        .innerJoin(projects, eq(emissionEntries.projectId, projects.id))
        .where(and(eq(projects.organizationId, organizationId), sql`${emissionEntries.emissionFactorId} IS NOT NULL`));
      return db.select().from(emissionFactors).where(
        or(
          and(sql`${emissionFactors.organizationId} IS NULL`, eq(emissionFactors.isActive, true)),
          eq(emissionFactors.organizationId, organizationId),
          sql`${emissionFactors.id} IN (${referencedByOrg})`,
        )
      );
    }
    return db.select().from(emissionFactors);
  }

  async getEmissionFactor(id: string) {
    const [ef] = await db.select().from(emissionFactors).where(eq(emissionFactors.id, id));
    return ef;
  }

  async createEmissionFactor(ef: InsertEmissionFactor) {
    const [created] = await db.insert(emissionFactors).values(ef).returning();
    return created;
  }

  async deleteEmissionFactor(id: string, organizationId: string) {
    const result = await db.delete(emissionFactors).where(
      and(
        eq(emissionFactors.id, id),
        eq(emissionFactors.isCustom, true),
        eq(emissionFactors.organizationId, organizationId),
      )
    ).returning();
    return result.length > 0;
  }

  async bulkCreateEmissionFactors(efs: InsertEmissionFactor[]) {
    if (efs.length === 0) return 0;
    const batchSize = 100;
    let inserted = 0;
    for (let i = 0; i < efs.length; i += batchSize) {
      const batch = efs.slice(i, i + batchSize);
      await db.insert(emissionFactors).values(batch);
      inserted += batch.length;
    }
    return inserted;
  }

  async getEmissionFactorCount() {
    const result = await db.select({ count: sql<number>`count(*)::int` }).from(emissionFactors);
    return result[0]?.count || 0;
  }

  async getEmissionEntries(organizationId: string) {
    return db.select()
      .from(emissionEntries)
      .innerJoin(projects, eq(emissionEntries.projectId, projects.id))
      .where(eq(projects.organizationId, organizationId))
      .then(rows => rows.map(r => r.emission_entries));
  }

  async getEmissionEntriesByProject(projectId: string, organizationId: string) {
    return db.select()
      .from(emissionEntries)
      .innerJoin(projects, eq(emissionEntries.projectId, projects.id))
      .where(and(eq(emissionEntries.projectId, projectId), eq(projects.organizationId, organizationId)))
      .then(rows => rows.map(r => r.emission_entries));
  }

  async getEmissionEntry(id: string, organizationId: string) {
    const [entry] = await db.select()
      .from(emissionEntries)
      .innerJoin(projects, eq(emissionEntries.projectId, projects.id))
      .where(and(eq(emissionEntries.id, id), eq(projects.organizationId, organizationId)))
      .then(rows => rows.map(r => r.emission_entries));
    return entry;
  }

  async createEmissionEntry(entry: InsertEmissionEntry) {
    const [created] = await db.insert(emissionEntries).values(entry).returning();
    return created;
  }

  async updateEmissionEntry(id: string, data: Partial<InsertEmissionEntry>) {
    const [updated] = await db.update(emissionEntries).set(data).where(eq(emissionEntries.id, id)).returning();
    return updated;
  }

  async deleteEmissionEntry(id: string) {
    await db.delete(emissionEntries).where(eq(emissionEntries.id, id));
  }

  async getAuditLogs(organizationId: string) {
    const logs = await db.select()
      .from(auditLogs)
      .where(eq(auditLogs.organizationId, organizationId))
      .orderBy(sql`${auditLogs.timestamp} DESC`);
    return logs;
  }

  async getAuditLogsByProject(projectId: string, organizationId?: string) {
    if (organizationId) {
      return db.select().from(auditLogs).where(
        and(eq(auditLogs.projectId, projectId), eq(auditLogs.organizationId, organizationId))
      );
    }
    return db.select().from(auditLogs).where(eq(auditLogs.projectId, projectId));
  }

  async createAuditLog(log: InsertAuditLog) {
    const [created] = await db.insert(auditLogs).values(log).returning();
    return created;
  }

  async getDocuments(organizationId: string) {
    return db.select()
      .from(documents)
      .leftJoin(projects, eq(documents.projectId, projects.id))
      .where(eq(projects.organizationId, organizationId))
      .then(rows => rows.map(r => r.documents));
  }

  async getDocumentsByProject(projectId: string) {
    return db.select().from(documents).where(eq(documents.projectId, projectId));
  }

  async createDocument(doc: InsertDocument) {
    const [created] = await db.insert(documents).values(doc).returning();
    return created;
  }

  async getDocument(id: string) {
    const [doc] = await db.select().from(documents).where(eq(documents.id, id));
    return doc;
  }

  async deleteDocument(id: string) {
    await db.delete(documents).where(eq(documents.id, id));
  }

  async getReductionTargets(organizationId: string) {
    return db.select()
      .from(reductionTargets)
      .innerJoin(projects, eq(reductionTargets.projectId, projects.id))
      .where(eq(projects.organizationId, organizationId))
      .then(rows => rows.map(r => r.reduction_targets));
  }

  async getReductionTargetsByProject(projectId: string) {
    return db.select().from(reductionTargets).where(eq(reductionTargets.projectId, projectId));
  }

  async getReductionTarget(id: string) {
    const [target] = await db.select().from(reductionTargets).where(eq(reductionTargets.id, id));
    return target;
  }

  async createReductionTarget(target: InsertReductionTarget) {
    const [created] = await db.insert(reductionTargets).values(target).returning();
    return created;
  }

  async deleteReductionTarget(id: string) {
    await db.delete(reductionTargets).where(eq(reductionTargets.id, id));
  }

  async updateProjectSignoff(id: string, fields: Partial<Pick<Project, "submittedAt" | "submittedBy" | "lockedAt" | "lockedBy" | "signoffNote" | "signoffSnapshot">>) {
    const [updated] = await db.update(projects).set(fields).where(eq(projects.id, id)).returning();
    return updated;
  }

  async getScope2Instruments(projectId: string) {
    return db.select().from(scope2Instruments).where(eq(scope2Instruments.projectId, projectId));
  }

  async createScope2Instrument(instrument: InsertScope2Instrument) {
    const [created] = await db.insert(scope2Instruments).values(instrument as any).returning();
    return created;
  }

  async deleteScope2Instrument(id: string, projectId: string) {
    const deleted = await db.delete(scope2Instruments)
      .where(and(eq(scope2Instruments.id, id), eq(scope2Instruments.projectId, projectId)))
      .returning({ id: scope2Instruments.id });
    return deleted.length > 0;
  }

  async getSupplierRequests(projectId: string) {
    return db.select().from(supplierRequests).where(eq(supplierRequests.projectId, projectId));
  }

  async getSupplierRequest(id: string, organizationId: string) {
    const [row] = await db.select().from(supplierRequests)
      .where(and(eq(supplierRequests.id, id), eq(supplierRequests.organizationId, organizationId)));
    return row;
  }

  async getSupplierRequestByToken(token: string) {
    const [row] = await db.select().from(supplierRequests).where(eq(supplierRequests.token, token));
    return row;
  }

  async createSupplierRequest(request: InsertSupplierRequest) {
    const [created] = await db.insert(supplierRequests).values(request).returning();
    return created;
  }

  async updateSupplierRequest(id: string, fields: Partial<SupplierRequest>) {
    const [updated] = await db.update(supplierRequests).set(fields).where(eq(supplierRequests.id, id)).returning();
    return updated;
  }

  async getProjectShares(projectId: string) {
    return db.select().from(projectShares).where(eq(projectShares.projectId, projectId));
  }

  async getProjectShare(id: string, organizationId: string) {
    const [row] = await db.select().from(projectShares).where(and(eq(projectShares.id, id), eq(projectShares.organizationId, organizationId)));
    return row;
  }

  async getProjectShareByToken(token: string) {
    const [row] = await db.select().from(projectShares).where(eq(projectShares.token, token));
    return row;
  }

  async createProjectShare(share: InsertProjectShare) {
    const [created] = await db.insert(projectShares).values(share).returning();
    return created;
  }

  async updateProjectShare(id: string, fields: Partial<ProjectShare>) {
    const [updated] = await db.update(projectShares).set(fields).where(eq(projectShares.id, id)).returning();
    return updated;
  }

  async getReductionActions(projectId: string) {
    return db.select().from(reductionActions).where(eq(reductionActions.projectId, projectId));
  }

  async createReductionAction(action: InsertReductionAction) {
    const [created] = await db.insert(reductionActions).values(action).returning();
    return created;
  }

  async updateReductionAction(id: string, projectId: string, fields: Partial<ReductionAction>) {
    const [updated] = await db.update(reductionActions).set(fields)
      .where(and(eq(reductionActions.id, id), eq(reductionActions.projectId, projectId))).returning();
    return updated;
  }

  async deleteReductionAction(id: string, projectId: string) {
    const deleted = await db.delete(reductionActions)
      .where(and(eq(reductionActions.id, id), eq(reductionActions.projectId, projectId))).returning({ id: reductionActions.id });
    return deleted.length > 0;
  }

  async getDataTasks(projectId: string) {
    return db.select().from(dataTasks).where(eq(dataTasks.projectId, projectId));
  }

  async getDataTask(id: string, organizationId: string) {
    const [row] = await db.select().from(dataTasks).where(and(eq(dataTasks.id, id), eq(dataTasks.organizationId, organizationId)));
    return row;
  }

  async getDataTaskByToken(token: string) {
    const [row] = await db.select().from(dataTasks).where(eq(dataTasks.token, token));
    return row;
  }

  async getOpenDataTasksWithEmail() {
    return db.select().from(dataTasks).where(and(eq(dataTasks.status, "open"), sql`${dataTasks.assigneeEmail} IS NOT NULL`));
  }

  async createDataTask(task: InsertDataTask) {
    const [created] = await db.insert(dataTasks).values(task).returning();
    return created;
  }

  async updateDataTask(id: string, fields: Partial<DataTask>) {
    const [updated] = await db.update(dataTasks).set(fields).where(eq(dataTasks.id, id)).returning();
    return updated;
  }

  async getProjectTemplates(organizationId: string) {
    return db.select().from(projectTemplates).where(eq(projectTemplates.organizationId, organizationId));
  }

  async createProjectTemplate(t: InsertProjectTemplate) {
    const [created] = await db.insert(projectTemplates).values(t).returning();
    return created;
  }

  async deleteProjectTemplate(id: string, organizationId: string) {
    const deleted = await db.delete(projectTemplates)
      .where(and(eq(projectTemplates.id, id), eq(projectTemplates.organizationId, organizationId))).returning({ id: projectTemplates.id });
    return deleted.length > 0;
  }

  async getIngestionSources(projectId: string) { return db.select().from(ingestionSources).where(eq(ingestionSources.projectId, projectId)); }
  async getIngestionSource(id: string, organizationId: string) { const [r] = await db.select().from(ingestionSources).where(and(eq(ingestionSources.id, id), eq(ingestionSources.organizationId, organizationId))); return r; }
  async getIngestionSourceByToken(token: string) { const [r] = await db.select().from(ingestionSources).where(eq(ingestionSources.token, token)); return r; }
  async createIngestionSource(src: InsertIngestionSource) { const [r] = await db.insert(ingestionSources).values(src).returning(); return r; }
  async updateIngestionSource(id: string, fields: Partial<IngestionSource>) { const [r] = await db.update(ingestionSources).set(fields).where(eq(ingestionSources.id, id)).returning(); return r; }
  async deleteIngestionSource(id: string, organizationId: string) { const d = await db.delete(ingestionSources).where(and(eq(ingestionSources.id, id), eq(ingestionSources.organizationId, organizationId))).returning({ id: ingestionSources.id }); return d.length > 0; }

  async getBenchmarkSamplesByIndustry(industry: string) {
    return db.select().from(benchmarkSamples).where(eq(benchmarkSamples.industry, industry));
  }
  async upsertBenchmarkSample(sample: InsertBenchmarkSample) {
    const [existing] = await db.select().from(benchmarkSamples).where(eq(benchmarkSamples.projectId, sample.projectId));
    if (existing) { await db.update(benchmarkSamples).set({ ...sample, updatedAt: new Date() }).where(eq(benchmarkSamples.projectId, sample.projectId)); return; }
    await db.insert(benchmarkSamples).values(sample);
  }
  async deleteBenchmarkSample(projectId: string) {
    await db.delete(benchmarkSamples).where(eq(benchmarkSamples.projectId, projectId));
  }

  async getComplianceObligations(organizationId: string) {
    return db.select().from(complianceObligations).where(eq(complianceObligations.organizationId, organizationId));
  }
  async getComplianceObligationsByProject(projectId: string) {
    return db.select().from(complianceObligations).where(eq(complianceObligations.projectId, projectId));
  }
  async getComplianceObligation(id: string, organizationId: string) {
    const [row] = await db.select().from(complianceObligations).where(and(eq(complianceObligations.id, id), eq(complianceObligations.organizationId, organizationId)));
    return row;
  }
  async createComplianceObligation(o: InsertComplianceObligation) {
    const [row] = await db.insert(complianceObligations).values(o).returning();
    return row;
  }
  async updateComplianceObligation(id: string, fields: Partial<ComplianceObligation>) {
    const [row] = await db.update(complianceObligations).set(fields).where(eq(complianceObligations.id, id)).returning();
    return row;
  }
  async deleteComplianceObligation(id: string, organizationId: string) {
    const deleted = await db.delete(complianceObligations).where(and(eq(complianceObligations.id, id), eq(complianceObligations.organizationId, organizationId))).returning({ id: complianceObligations.id });
    return deleted.length > 0;
  }

  async findNetworkSuppliersByName(normalizedName: string) {
    return db.select().from(networkSuppliers).where(and(eq(networkSuppliers.normalizedName, normalizedName), sql`${networkSuppliers.revokedAt} IS NULL`));
  }
  async getNetworkSupplier(id: string) { const [r] = await db.select().from(networkSuppliers).where(eq(networkSuppliers.id, id)); return r; }
  async getNetworkSupplierByToken(token: string) { const [r] = await db.select().from(networkSuppliers).where(eq(networkSuppliers.shareToken, token)); return r; }
  async upsertNetworkSupplier(sp: InsertNetworkSupplier & { matchDomain: string | null }) {
    // Match an existing entry by name, and by domain when both have one (so different companies with the same name stay separate).
    const candidates = await db.select().from(networkSuppliers).where(eq(networkSuppliers.normalizedName, sp.normalizedName));
    const existing = candidates.find(c => (c.domain && sp.matchDomain) ? c.domain === sp.matchDomain : (!c.domain || !sp.matchDomain) && c.revokedAt == null) ?? candidates.find(c => c.revokedAt == null && !c.domain);
    if (existing) {
      const [r] = await db.update(networkSuppliers).set({ displayName: sp.displayName, domain: sp.domain ?? existing.domain, response: sp.response, reportingYear: sp.reportingYear, thirdPartyVerified: sp.thirdPartyVerified, revokedAt: null, updatedAt: new Date() }).where(eq(networkSuppliers.id, existing.id)).returning();
      return r;
    }
    const [r] = await db.insert(networkSuppliers).values(sp).returning();
    return r;
  }
  async updateNetworkSupplier(id: string, fields: Partial<NetworkSupplier>) { const [r] = await db.update(networkSuppliers).set({ ...fields, updatedAt: new Date() }).where(eq(networkSuppliers.id, id)).returning(); return r; }
  async incrementNetworkSupplierApplied(id: string) { await db.update(networkSuppliers).set({ timesApplied: sql`${networkSuppliers.timesApplied} + 1` }).where(eq(networkSuppliers.id, id)); }
  async countNetworkSuppliers() { const [r] = await db.select({ n: sql<number>`count(*)` }).from(networkSuppliers).where(sql`${networkSuppliers.revokedAt} IS NULL`); return Number(r?.n ?? 0); }

  async getSupplierProfiles(organizationId: string) {
    return db.select().from(supplierProfiles).where(eq(supplierProfiles.organizationId, organizationId));
  }
  async getSupplierProfile(id: string, organizationId: string) {
    const [row] = await db.select().from(supplierProfiles).where(and(eq(supplierProfiles.id, id), eq(supplierProfiles.organizationId, organizationId)));
    return row;
  }
  async getSupplierProfileByName(organizationId: string, normalizedName: string) {
    const [row] = await db.select().from(supplierProfiles).where(and(eq(supplierProfiles.organizationId, organizationId), eq(supplierProfiles.normalizedName, normalizedName)));
    return row;
  }
  async upsertSupplierProfile(profile: InsertSupplierProfile) {
    const existing = await this.getSupplierProfileByName(profile.organizationId, profile.normalizedName);
    if (existing) {
      const [row] = await db.update(supplierProfiles).set({ name: profile.name, reportingYear: profile.reportingYear, response: profile.response, thirdPartyVerified: profile.thirdPartyVerified, sourceRequestId: profile.sourceRequestId, updatedAt: new Date() }).where(eq(supplierProfiles.id, existing.id)).returning();
      return row;
    }
    const [row] = await db.insert(supplierProfiles).values(profile).returning();
    return row;
  }
  async incrementSupplierProfileApplied(id: string) {
    await db.update(supplierProfiles).set({ timesApplied: sql`${supplierProfiles.timesApplied} + 1` }).where(eq(supplierProfiles.id, id));
  }

  async getTelemetryReading(organizationId: string, sensorId: string) {
    const [reading] = await db.select().from(telemetryMeterReadings).where(
      and(eq(telemetryMeterReadings.organizationId, organizationId), eq(telemetryMeterReadings.sensorId, sensorId))
    );
    return reading;
  }

  async getTelemetryReadingsByProject(projectId: string, organizationId: string) {
    return db.select().from(telemetryMeterReadings).where(
      and(eq(telemetryMeterReadings.projectId, projectId), eq(telemetryMeterReadings.organizationId, organizationId))
    );
  }

  async upsertTelemetryReading(reading: InsertTelemetryMeterReading) {
    const existing = await this.getTelemetryReading(reading.organizationId, reading.sensorId);
    if (existing) {
      const [updated] = await db.update(telemetryMeterReadings)
        .set({ ...reading, updatedAt: new Date() })
        .where(eq(telemetryMeterReadings.id, existing.id))
        .returning();
      return updated;
    }
    const [created] = await db.insert(telemetryMeterReadings).values(reading).returning();
    return created;
  }
}

export const storage = new DatabaseStorage();
