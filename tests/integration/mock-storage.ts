/**
 * In-memory mock storage for integration testing.
 * Implements the full IStorage interface without a real database.
 */
import type { IStorage } from "../../server/storage";
import type {
  User, InsertUser, Client, InsertClient, Project, InsertProject,
  EmissionFactor, InsertEmissionFactor, EmissionEntry, InsertEmissionEntry,
  AuditLog, InsertAuditLog, Document, InsertDocument, ReductionTarget, InsertReductionTarget, Scope2Instrument, SupplierRequest, SupplierProfile, NetworkSupplier, ComplianceObligation, BenchmarkSample, IngestionSource, ProjectShare, ReductionAction, DataTask, ProjectTemplate,
  Organization, InsertOrganization, Invitation, InsertInvitation, PasswordResetToken,
  TelemetryMeterReading, InsertTelemetryMeterReading,
} from "../../shared/schema";

let idCounter = 1;
function nextId(): string {
  return `test-${idCounter++}`;
}

export function createMockStorage(): IStorage {
  const organizations = new Map<string, Organization>();
  const users = new Map<string, User>();
  const clients = new Map<string, Client>();
  const projects = new Map<string, Project>();
  const emissionFactors = new Map<string, EmissionFactor>();
  const emissionEntries = new Map<string, EmissionEntry>();
  const auditLogs = new Map<string, AuditLog>();
  const documents = new Map<string, Document>();
  const reductionTargets = new Map<string, ReductionTarget>();
  const scope2Instruments = new Map<string, Scope2Instrument>();
  const supplierRequests = new Map<string, SupplierRequest>();
  const supplierProfiles = new Map<string, SupplierProfile>();
  const networkSuppliers = new Map<string, NetworkSupplier>();
  const complianceObligations = new Map<string, ComplianceObligation>();
  const benchmarkSamples = new Map<string, BenchmarkSample>();
  const ingestionSources = new Map<string, IngestionSource>();
  const projectShares = new Map<string, ProjectShare>();
  const reductionActions = new Map<string, ReductionAction>();
  const dataTasks = new Map<string, DataTask>();
  const projectTemplates = new Map<string, ProjectTemplate>();
  const invitations = new Map<string, Invitation>();
  const passwordResetTokens = new Map<string, PasswordResetToken>();
  const telemetryReadings = new Map<string, TelemetryMeterReading>();

  return {
    async getOrganization(id) { return organizations.get(id); },
    async compareAndSetOrganizationLogo(id, previous, next) {
      const org = organizations.get(id);
      if (!org || org.logoUrl !== previous) return false;
      organizations.set(id, { ...org, logoUrl: next });
      return true;
    },
    async createOrganization(org) {
      const created: Organization = {
        id: nextId(),
        createdAt: new Date(),
        stripeCustomerId: null,
        stripeSubscriptionId: null,
        planTier: "free",
        subscriptionStatus: "active",
        firmName: null,
        reportPreparer: null,
        logoUrl: null,
        clientsCreatedTotal: 0,
        ...org,
      } as Organization;
      organizations.set(created.id, created);
      return created;
    },
    async updateOrganization(id, data) {
      const org = organizations.get(id);
      if (!org) throw new Error("Organization not found");
      const updated = { ...org, ...data };
      organizations.set(id, updated);
      return updated;
    },
    async updateOrganizationStripe(id, data) {
      const org = organizations.get(id);
      if (!org) throw new Error("Organization not found");
      const updated = { ...org, ...data };
      organizations.set(id, updated);
      return updated;
    },
    async getOrganizationByStripeCustomerId(customerId) {
      return [...organizations.values()].find(o => o.stripeCustomerId === customerId);
    },
    async updateOrgMemberRole(orgId, userId, role) {
      const user = users.get(userId);
      if (!user || user.organizationId !== orgId) throw new Error("Member not found");
      const updated = { ...user, role };
      users.set(userId, updated);
      return updated;
    },

    async getUser(id) { return users.get(id); },
    async getUserByUsername(username) {
      return [...users.values()].find(u => u.username === username);
    },
    async getUserByVerificationToken(token) {
      return [...users.values()].find(u => u.verificationToken === token);
    },
    async createUser(user) {
      const created: User = {
        id: nextId(),
        username: user.username,
        email: user.email ?? null,
        password: user.password,
        userType: user.userType ?? "consultant",
        companyName: user.companyName ?? null,
        companyClientId: null,
        organizationId: user.organizationId ?? null,
        role: user.role ?? "admin",
        emailVerified: (user as any).emailVerified ?? false,
        verificationToken: user.verificationToken ?? null,
        portalClientId: (user as any).portalClientId ?? null,
      } as User;
      users.set(created.id, created);
      return created;
    },
    async updateUser(id, data) {
      const user = users.get(id);
      if (!user) throw new Error("User not found");
      const updated = { ...user, ...data };
      users.set(id, updated);
      return updated;
    },
    async getOrgMembers(organizationId) {
      return [...users.values()].filter(u => u.organizationId === organizationId && u.role !== "client");
    },
    async getPortalUsers(organizationId, clientId) {
      return [...users.values()].filter(u => u.organizationId === organizationId && u.role === "client" && (u as any).portalClientId === clientId);
    },
    async removeOrgMember(userId, organizationId) {
      const user = users.get(userId);
      if (user) users.set(userId, { ...user, organizationId: null });
    },
    async getCustomEmissionFactorCount(organizationId) {
      return [...emissionFactors.values()].filter(
        f => f.isCustom && f.organizationId === organizationId
      ).length;
    },
    async updateUserPassword(id, hashedPassword) {
      const user = users.get(id);
      if (user) users.set(id, { ...user, password: hashedPassword });
    },

    async createPasswordResetToken(userId, token, expiresAt) {
      const created: PasswordResetToken = { id: nextId(), userId, token, expiresAt, createdAt: new Date() };
      passwordResetTokens.set(token, created);
      return created;
    },
    async getPasswordResetToken(token) { return passwordResetTokens.get(token); },
    async deletePasswordResetToken(token) { passwordResetTokens.delete(token); },
    async deletePasswordResetTokensByUser(userId) {
      for (const [k, v] of passwordResetTokens) {
        if (v.userId === userId) passwordResetTokens.delete(k);
      }
    },

    async createInvitation(inv) {
      const created: Invitation = {
        id: nextId(),
        createdAt: new Date(),
        acceptedAt: null,
        ...inv,
      };
      invitations.set(created.id, created);
      return created;
    },
    async getInvitationByToken(token) {
      return [...invitations.values()].find(i => i.token === token);
    },
    async getOrgInvitations(organizationId) {
      return [...invitations.values()].filter(i => i.organizationId === organizationId);
    },
    async acceptInvitation(token, userId) {
      const inv = [...invitations.values()].find(i => i.token === token);
      if (inv) invitations.set(inv.id, { ...inv, acceptedAt: new Date() });
    },
    async deleteInvitation(id) { invitations.delete(id); },

    async incrementClientsCreatedTotal(organizationId) {
      const org = organizations.get(organizationId);
      if (org) organizations.set(organizationId, { ...org, clientsCreatedTotal: (org.clientsCreatedTotal ?? 0) + 1 });
    },
    async getClients(organizationId) {
      return [...clients.values()].filter(c => c.organizationId === organizationId);
    },
    async getClient(id, organizationId) {
      const c = clients.get(id);
      return c?.organizationId === organizationId ? c : undefined;
    },
    async createClient(client) {
      const created: Client = { id: nextId(), createdAt: new Date(), ...client };
      clients.set(created.id, created);
      return created;
    },
    async updateClient(id, data, organizationId) {
      const c = clients.get(id);
      if (!c || c.organizationId !== organizationId) return undefined;
      const updated = { ...c, ...data };
      clients.set(id, updated);
      return updated;
    },
    async deleteClient(id, organizationId) { clients.delete(id); },

    async getProjects(organizationId) {
      return [...projects.values()].filter(p => p.organizationId === organizationId);
    },
    async getProject(id, organizationId) {
      const p = projects.get(id);
      return p?.organizationId === organizationId ? p : undefined;
    },
    async getProjectsByClient(clientId, organizationId) {
      return [...projects.values()].filter(p => p.clientId === clientId && p.organizationId === organizationId);
    },
    async createProject(project) {
      const created: Project = { id: nextId(), createdAt: new Date(), inventoryBoundary: {}, ...project };
      projects.set(created.id, created);
      return created;
    },
    async updateProject(id, data, organizationId) {
      const p = projects.get(id);
      if (!p || p.organizationId !== organizationId) return undefined;
      const updated = { ...p, ...data };
      projects.set(id, updated);
      return updated;
    },
    async deleteProject(id, organizationId) { projects.delete(id); },
    async setBoundaryDecision(id, organizationId, target, decision, ipAddress) {
      const project = await this.getProject(id, organizationId);
      if (!project) return undefined;
      const updated = { ...project, inventoryBoundary: { ...project.inventoryBoundary, [target]: decision } };
      await this.createAuditLog({
        organizationId, projectId: id, entityType: "project", entityId: id,
        action: "update_inventory_boundary", userId: decision.updatedBy, ipAddress,
        previousValue: { target, decision: project.inventoryBoundary[target] ?? null },
        newValue: { target, decision },
      });
      projects.set(id, updated);
      return updated;
    },

    async getEmissionFactors(organizationId?: string) {
      const all = [...emissionFactors.values()];
      if (organizationId) {
        const orgProjects = new Set([...projects.values()].filter(p => p.organizationId === organizationId).map(p => p.id));
        const referenced = new Set([...emissionEntries.values()].filter(e => orgProjects.has(e.projectId)).map(e => e.emissionFactorId));
        return all.filter((f) => (f.organizationId == null && f.isActive !== false) || f.organizationId === organizationId || referenced.has(f.id));
      }
      return all;
    },
    async getEmissionFactor(id) { return emissionFactors.get(id); },
    async createEmissionFactor(ef) {
      const created: EmissionFactor = { id: nextId(), ...ef };
      emissionFactors.set(created.id, created);
      return created;
    },
    async deleteEmissionFactor(id: string, organizationId: string) {
      const ef = emissionFactors.get(id);
      if (!ef || !ef.isCustom || ef.organizationId !== organizationId) return false;
      emissionFactors.delete(id);
      return true;
    },
    async bulkCreateEmissionFactors(efs) {
      for (const ef of efs) await this.createEmissionFactor(ef);
      return efs.length;
    },
    async getEmissionFactorCount() { return emissionFactors.size; },

    async getEmissionEntries(organizationId) {
      const orgProjectIds = new Set([...projects.values()].filter(p => p.organizationId === organizationId).map(p => p.id));
      return [...emissionEntries.values()].filter(e => orgProjectIds.has(e.projectId));
    },
    async getEmissionEntriesByProject(projectId, organizationId) {
      const project = projects.get(projectId);
      if (!project || project.organizationId !== organizationId) return [];
      return [...emissionEntries.values()].filter(e => e.projectId === projectId);
    },
    async getEmissionEntry(id) { return emissionEntries.get(id); },
    async createEmissionEntry(entry) {
      const created: EmissionEntry = {
        id: nextId(),
        createdAt: new Date(),
        updatedAt: new Date(),
        emissionFactorId: null,
        customEmissionFactor: null,
        customFactorSource: null,
        co2Emissions: null,
        ch4Emissions: null,
        n2oEmissions: null,
        totalCo2e: null,
        percentageSplit: null,
        splitNotes: null,
        cost: null,
        costCurrency: "USD",
        dataQuality: "measured",
        evidenceReference: null,
        notes: null,
        calculationMethod: null,
        verificationStatus: "unverified",
        verifiedBy: null,
        verifiedAt: null,
        methodologyReference: null,
        gwpSource: "AR5",
        uncertaintyPct: null,
        ...entry,
      };
      emissionEntries.set(created.id, created);
      return created;
    },
    async updateEmissionEntry(id, data) {
      const e = emissionEntries.get(id);
      if (!e) return undefined;
      const updated = { ...e, ...data };
      emissionEntries.set(id, updated);
      return updated;
    },
    async deleteEmissionEntry(id) { emissionEntries.delete(id); },

    async getAuditLogs(organizationId) { return [...auditLogs.values()]; },
    async getAuditLogsByProject(projectId) {
      return [...auditLogs.values()].filter(l => l.projectId === projectId);
    },
    async createAuditLog(log) {
      const created: AuditLog = { id: nextId(), timestamp: new Date(), ...log };
      auditLogs.set(created.id, created);
      return created;
    },

    async getDocuments(organizationId) { return [...documents.values()]; },
    async getDocumentsByProject(projectId) {
      return [...documents.values()].filter(d => d.projectId === projectId);
    },
    async getDocument(id) { return documents.get(id); },
    async createDocument(doc) {
      const created: Document = { id: nextId(), uploadedAt: new Date(), ...doc };
      documents.set(created.id, created);
      return created;
    },
    async deleteDocument(id) { documents.delete(id); },

    async getReductionTargets(organizationId) { return [...reductionTargets.values()]; },
    async getReductionTargetsByProject(projectId) {
      return [...reductionTargets.values()].filter(t => t.projectId === projectId);
    },
    async getReductionTarget(id) { return reductionTargets.get(id); },
    async createReductionTarget(target) {
      const created: ReductionTarget = { id: nextId(), createdAt: new Date(), ...target };
      reductionTargets.set(created.id, created);
      return created;
    },
    async deleteReductionTarget(id) { reductionTargets.delete(id); },
    async updateProjectSignoff(id, fields) {
      const existing = projects.get(id)!;
      const updated = { ...existing, ...fields };
      projects.set(id, updated);
      return updated;
    },
    async getScope2Instruments(projectId) { return [...scope2Instruments.values()].filter(i => i.projectId === projectId); },
    async createScope2Instrument(instrument) {
      const created = { id: nextId(), createdAt: new Date(), emissionFactor: 0, market: null, vintage: null, certificateReference: null, quality: {}, ...instrument } as Scope2Instrument;
      scope2Instruments.set(created.id, created);
      return created;
    },
    async deleteScope2Instrument(id, projectId) {
      const found = scope2Instruments.get(id);
      if (!found || found.projectId !== projectId) return false;
      scope2Instruments.delete(id);
      return true;
    },

    async getSupplierRequests(projectId) { return [...supplierRequests.values()].filter(r => r.projectId === projectId); },
    async getSupplierRequest(id, organizationId) {
      const r = supplierRequests.get(id);
      return r && r.organizationId === organizationId ? r : undefined;
    },
    async getSupplierRequestByToken(token) { return [...supplierRequests.values()].find(r => r.token === token); },
    async createSupplierRequest(request) {
      const created = {
        id: nextId(), createdAt: new Date(), supplierEmail: null, spend: null, spendCurrency: "USD", scopeCategory: "cat1_purchased_goods",
        replacesEntryId: null, message: null, dueDate: null, status: "sent", response: null, respondedAt: null, appliedEntryId: null, createdBy: null,
        ...request,
      } as SupplierRequest;
      supplierRequests.set(created.id, created);
      return created;
    },
    async updateSupplierRequest(id, fields) {
      const existing = supplierRequests.get(id);
      if (!existing) return undefined;
      const updated = { ...existing, ...fields };
      supplierRequests.set(id, updated);
      return updated;
    },

    async getProjectShares(projectId) { return [...projectShares.values()].filter(r => r.projectId === projectId); },
    async getProjectShare(id, organizationId) {
      const r = projectShares.get(id);
      return r && r.organizationId === organizationId ? r : undefined;
    },
    async getProjectShareByToken(token) { return [...projectShares.values()].find(r => r.token === token); },
    async createProjectShare(share) {
      const created = { id: nextId(), createdAt: new Date(), label: null, expiresAt: null, revokedAt: null, viewCount: 0, lastViewedAt: null, createdBy: null, ...share } as ProjectShare;
      projectShares.set(created.id, created);
      return created;
    },
    async updateProjectShare(id, fields) {
      const existing = projectShares.get(id);
      if (!existing) return undefined;
      const updated = { ...existing, ...fields };
      projectShares.set(id, updated);
      return updated;
    },

    async getReductionActions(projectId) { return [...reductionActions.values()].filter(a => a.projectId === projectId); },
    async createReductionAction(action) {
      const created = { id: nextId(), createdAt: new Date(), category: "other", capex: null, annualSavings: null, lifetimeYears: null, startYear: null, status: "idea", owner: null, notes: null, ...action } as ReductionAction;
      reductionActions.set(created.id, created);
      return created;
    },
    async updateReductionAction(id, projectId, fields) {
      const existing = reductionActions.get(id);
      if (!existing || existing.projectId !== projectId) return undefined;
      const updated = { ...existing, ...fields };
      reductionActions.set(id, updated);
      return updated;
    },
    async deleteReductionAction(id, projectId) {
      const existing = reductionActions.get(id);
      if (!existing || existing.projectId !== projectId) return false;
      reductionActions.delete(id);
      return true;
    },

    async getDataTasks(projectId) { return [...dataTasks.values()].filter(t => t.projectId === projectId); },
    async getDataTask(id, organizationId) {
      const t = dataTasks.get(id);
      return t && t.organizationId === organizationId ? t : undefined;
    },
    async getDataTaskByToken(token) { return [...dataTasks.values()].find(t => t.token === token); },
    async getOpenDataTasksWithEmail() { return [...dataTasks.values()].filter(t => t.status === "open" && t.assigneeEmail); },
    async createDataTask(task) {
      const created = {
        id: nextId(), createdAt: new Date(), details: null, scopeCategory: null, assigneeName: null, assigneeEmail: null, dueDate: null,
        status: "open", response: null, reminderCount: 0, lastRemindedAt: null, createdBy: null, completedAt: null, ...task,
      } as DataTask;
      dataTasks.set(created.id, created);
      return created;
    },
    async updateDataTask(id, fields) {
      const existing = dataTasks.get(id);
      if (!existing) return undefined;
      const updated = { ...existing, ...fields };
      dataTasks.set(id, updated);
      return updated;
    },

    async getProjectTemplates(organizationId) { return [...projectTemplates.values()].filter(t => t.organizationId === organizationId); },
    async createProjectTemplate(t) {
      const created = { id: nextId(), createdAt: new Date(), description: null, createdBy: null, ...t } as ProjectTemplate;
      projectTemplates.set(created.id, created);
      return created;
    },
    async deleteProjectTemplate(id, organizationId) {
      const t = projectTemplates.get(id);
      if (!t || t.organizationId !== organizationId) return false;
      projectTemplates.delete(id);
      return true;
    },

    async getIngestionSources(projectId) { return [...ingestionSources.values()].filter(x => x.projectId === projectId); },
    async getIngestionSource(id, organizationId) { const x = ingestionSources.get(id); return x && x.organizationId === organizationId ? x : undefined; },
    async getIngestionSourceByToken(token) { return [...ingestionSources.values()].find(x => x.token === token); },
    async createIngestionSource(src) { const created = { id: nextId(), createdAt: new Date(), kind: "api", active: true, lastReceivedAt: null, recordCount: 0, createdBy: null, ...src } as IngestionSource; ingestionSources.set(created.id, created); return created; },
    async updateIngestionSource(id, fields) { const x = ingestionSources.get(id); if (!x) return undefined; const u = { ...x, ...fields }; ingestionSources.set(id, u); return u; },
    async deleteIngestionSource(id, organizationId) { const x = ingestionSources.get(id); if (!x || x.organizationId !== organizationId) return false; ingestionSources.delete(id); return true; },

    async getBenchmarkSamplesByIndustry(industry) { return [...benchmarkSamples.values()].filter(x => x.industry === industry); },
    async upsertBenchmarkSample(sample) {
      const existing = [...benchmarkSamples.values()].find(x => x.projectId === sample.projectId);
      if (existing) { benchmarkSamples.set(existing.id, { ...existing, ...sample, updatedAt: new Date() } as BenchmarkSample); return; }
      const created = { id: nextId(), createdAt: new Date(), updatedAt: new Date(), periodEndYear: null, revenueCurrency: null, perRevenueM: null, perEmployee: null, scope1Share: null, scope2Share: null, scope3Share: null, ...sample } as BenchmarkSample;
      benchmarkSamples.set(created.id, created);
    },
    async deleteBenchmarkSample(projectId) { for (const [k, v] of benchmarkSamples) if (v.projectId === projectId) benchmarkSamples.delete(k); },

    async getComplianceObligations(organizationId) { return [...complianceObligations.values()].filter(o => o.organizationId === organizationId); },
    async getComplianceObligationsByProject(projectId) { return [...complianceObligations.values()].filter(o => o.projectId === projectId); },
    async getComplianceObligation(id, organizationId) { const o = complianceObligations.get(id); return o && o.organizationId === organizationId ? o : undefined; },
    async createComplianceObligation(o) { const created = { id: nextId(), createdAt: new Date(), dueDate: null, status: "tracking", filedAt: null, notes: null, createdBy: null, ...o } as ComplianceObligation; complianceObligations.set(created.id, created); return created; },
    async updateComplianceObligation(id, fields) { const o = complianceObligations.get(id); if (!o) return undefined; const u = { ...o, ...fields }; complianceObligations.set(id, u); return u; },
    async deleteComplianceObligation(id, organizationId) { const o = complianceObligations.get(id); if (!o || o.organizationId !== organizationId) return false; complianceObligations.delete(id); return true; },

    async findNetworkSuppliersByName(normalizedName) { return [...networkSuppliers.values()].filter(x => x.normalizedName === normalizedName && !x.revokedAt); },
    async getNetworkSupplier(id) { return networkSuppliers.get(id); },
    async getNetworkSupplierByToken(token) { return [...networkSuppliers.values()].find(x => x.shareToken === token); },
    async upsertNetworkSupplier(sp) {
      const cands = [...networkSuppliers.values()].filter(x => x.normalizedName === sp.normalizedName);
      const existing = cands.find(c => (c.domain && sp.matchDomain) ? c.domain === sp.matchDomain : (!c.domain || !sp.matchDomain) && c.revokedAt == null);
      if (existing) { const u = { ...existing, displayName: sp.displayName, domain: sp.domain ?? existing.domain, response: sp.response, reportingYear: sp.reportingYear, thirdPartyVerified: sp.thirdPartyVerified, revokedAt: null, updatedAt: new Date() } as NetworkSupplier; networkSuppliers.set(existing.id, u); return u; }
      const created = { id: nextId(), createdAt: new Date(), updatedAt: new Date(), consentedAt: new Date(), revokedAt: null, domain: null, reportingYear: null, thirdPartyVerified: false, contributedByOrg: null, timesApplied: 0, ...sp } as NetworkSupplier;
      networkSuppliers.set(created.id, created); return created;
    },
    async updateNetworkSupplier(id, fields) { const x = networkSuppliers.get(id); if (!x) return undefined; const u = { ...x, ...fields, updatedAt: new Date() }; networkSuppliers.set(id, u); return u; },
    async incrementNetworkSupplierApplied(id) { const x = networkSuppliers.get(id); if (x) networkSuppliers.set(id, { ...x, timesApplied: x.timesApplied + 1 }); },
    async countNetworkSuppliers() { return [...networkSuppliers.values()].filter(x => !x.revokedAt).length; },

    async getSupplierProfiles(organizationId) { return [...supplierProfiles.values()].filter(x => x.organizationId === organizationId); },
    async getSupplierProfile(id, organizationId) { const x = supplierProfiles.get(id); return x && x.organizationId === organizationId ? x : undefined; },
    async getSupplierProfileByName(organizationId, normalizedName) { return [...supplierProfiles.values()].find(x => x.organizationId === organizationId && x.normalizedName === normalizedName); },
    async upsertSupplierProfile(profile) {
      const existing = [...supplierProfiles.values()].find(x => x.organizationId === profile.organizationId && x.normalizedName === profile.normalizedName);
      if (existing) { const u = { ...existing, ...profile, id: existing.id, timesApplied: existing.timesApplied, updatedAt: new Date() } as SupplierProfile; supplierProfiles.set(existing.id, u); return u; }
      const created = { id: nextId(), createdAt: new Date(), updatedAt: new Date(), reportingYear: null, thirdPartyVerified: false, sourceRequestId: null, timesApplied: 0, ...profile } as SupplierProfile;
      supplierProfiles.set(created.id, created); return created;
    },
    async incrementSupplierProfileApplied(id) { const x = supplierProfiles.get(id); if (x) supplierProfiles.set(id, { ...x, timesApplied: x.timesApplied + 1 }); },

    async getTelemetryReading(organizationId, sensorId) {
      return [...telemetryReadings.values()].find(
        (r) => r.organizationId === organizationId && r.sensorId === sensorId
      );
    },
    async getTelemetryReadingsByProject(projectId, organizationId) {
      return [...telemetryReadings.values()].filter(
        (r) => r.projectId === projectId && r.organizationId === organizationId
      );
    },
    async upsertTelemetryReading(reading: InsertTelemetryMeterReading) {
      const existing = [...telemetryReadings.values()].find(
        (r) => r.organizationId === reading.organizationId && r.sensorId === reading.sensorId
      );
      if (existing) {
        const updated: TelemetryMeterReading = { ...existing, ...reading, updatedAt: new Date() } as TelemetryMeterReading;
        telemetryReadings.set(existing.id, updated);
        return updated;
      }
      const created: TelemetryMeterReading = {
        id: nextId(),
        createdAt: new Date(),
        updatedAt: new Date(),
        channel: null,
        ...reading,
      } as TelemetryMeterReading;
      telemetryReadings.set(created.id, created);
      return created;
    },
  };
}
