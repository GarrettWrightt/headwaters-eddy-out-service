import { Switch, Route, useLocation } from "wouter";
import { useEffect } from "react";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { ThemeProvider } from "@/components/theme-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { useAuth } from "@/hooks/use-auth";
import { useRecordResume } from "@/hooks/use-resume";
import { initAnalytics, trackPageView } from "@/lib/analytics";
import NotFound from "@/pages/not-found";
import Dashboard from "@/pages/dashboard";
import Clients from "@/pages/clients";
import ClientDetail from "@/pages/client-detail";
import Projects from "@/pages/projects";
import ProjectDetail from "@/pages/project-detail";
import ProjectBoundary from "@/pages/project-boundary";
import EmissionFactors from "@/pages/emission-factors";
import AuditTrail from "@/pages/audit-trail";
import Reports from "@/pages/reports";
import Privacy from "@/pages/privacy";
import Terms from "@/pages/terms";
import GHGReport from "@/pages/ghg-report";
import Disclosures from "@/pages/disclosures";
import AuditDocument from "@/pages/audit-document";
import ImportData from "@/pages/import-data";
import ImportAccounting from "@/pages/import-accounting";
import SupplierRequests from "@/pages/supplier-requests";
import Portfolio from "@/pages/portfolio";
import Compare from "@/pages/compare";
import ReductionPlan from "@/pages/reduction-plan";
import Scope3Screening from "@/pages/scope3-screening";
import DataTasks from "@/pages/data-tasks";
import Cat3 from "@/pages/cat3";
import Inbox from "@/pages/inbox";
import Portal from "@/pages/portal";
import Compliance from "@/pages/compliance";
import UploadCalendar from "@/pages/upload-calendar";
import Walkthrough from "@/pages/walkthrough";
import ProjectDashboard from "@/pages/project-dashboard";
import Why from "@/pages/why";
import DataTaskResponse from "@/pages/data-task-response";
import SharedInventory from "@/pages/shared-inventory";
import SupplierResponse from "@/pages/supplier-response";
import NetworkSupplierManage from "@/pages/network-supplier-manage";
import DataValidation from "@/pages/data-validation";
import ReductionTargets from "@/pages/reduction-targets";
import Guided from "@/pages/guided";
import Guides from "@/pages/guides";
import GuideDetail from "@/pages/guide-detail";
import DataPlanner from "@/pages/data-planner";
import Help from "@/pages/help";
import Training from "@/pages/training";
import Appendix from "@/pages/appendix";
import Team from "@/pages/team";
import Billing from "@/pages/billing";
import Pricing from "@/pages/pricing";
import Notifications from "@/pages/notifications";
import SettingsOrganization from "@/pages/settings-organization";
import SettingsPrivacy from "@/pages/settings-privacy";
import SettingsAccount from "@/pages/settings-account";
import DataChecklist from "@/pages/data-checklist";
import SharedChecklist from "@/pages/shared-checklist";
import Landing from "@/pages/landing";
import Login from "@/pages/login";
import Register from "@/pages/register";
import ForgotPassword from "@/pages/forgot-password";
import ResetPassword from "@/pages/reset-password";
import VerifyEmail from "@/pages/verify-email";
import { EmailVerificationBanner } from "@/components/email-verification-banner";
import { UsageLimitBanner } from "@/components/usage-limit-banner";
import { AnalyticsConsentBanner } from "@/components/analytics-consent-banner";
import { PaywallGate } from "@/components/paywall-gate";
import { WelcomeModal } from "@/components/welcome-modal";
import { TermsUpdateModal } from "@/components/terms-update-modal";
import { AssistantWidget } from "@/components/assistant-widget";
import { FeedbackWidget } from "@/components/feedback-widget";
import { ErrorBoundary } from "@/components/error-boundary";
import { Droplets } from "lucide-react";
import { useAppConfig } from "@/hooks/use-app-config";
import BetaLanding from "@/pages/beta-landing";

function LandingRoute() {
  const { config, isLoading, isError, refetch } = useAppConfig();
  if (isLoading) return <LoadingScreen />;
  if (isError) return <ConfigurationError retry={() => void refetch()} />;
  return config.betaMode ? <BetaLanding /> : <Landing />;
}

function PricingRoute() {
  const { config, isLoading, isError, refetch } = useAppConfig();
  if (isLoading) return <LoadingScreen />;
  if (isError) return <ConfigurationError retry={() => void refetch()} />;
  return config.betaMode ? <BetaLanding /> : <Pricing />;
}

function BillingRoute() {
  const { config, isLoading, isError, refetch } = useAppConfig();
  if (isLoading) return <LoadingScreen />;
  if (isError) return <ConfigurationError retry={() => void refetch()} />;
  return config.betaMode ? <BetaAccess /> : <Billing />;
}

function ConfigurationError({ retry }: { retry: () => void }) {
  return (
    <section className="mx-auto max-w-xl p-8 space-y-4" role="alert">
      <h1 className="text-2xl font-semibold">Unable to load access settings</h1>
      <p>Please try again. No payment or account change has been made.</p>
      <button type="button" onClick={retry} className="underline text-primary">Try again</button>
    </section>
  );
}

function BetaAccess() {
  return (
    <div className="mx-auto max-w-2xl p-6 md:p-10">
      <div className="mb-6 inline-flex items-center rounded-full border border-primary/20 bg-primary/5 px-3 py-1 text-sm font-medium text-primary">Beta access</div>
      <h1 className="text-3xl font-semibold tracking-tight">Your workspace is part of the closed beta.</h1>
      <p className="mt-3 leading-relaxed text-muted-foreground">Headwaters is free to use during the beta. No payment card is required, and there is no automatic enrollment or charge when the beta ends. We’ll communicate any future changes before they take effect.</p>
      <div className="mt-7 rounded-xl border bg-card p-5">
        <h2 className="font-medium">Need a hand?</h2>
        <p className="mt-1 text-sm text-muted-foreground">Find product guidance and answers in the Help Center.</p>
        <a href="/help" className="mt-3 inline-flex text-sm font-medium text-primary underline underline-offset-4">Visit Help</a>
      </div>
    </div>
  );
}

function AppRoutes() {
  return (
    <Switch>
      <Route path="/" component={Dashboard} />
      <Route path="/clients" component={Clients} />
      <Route path="/clients/:id" component={ClientDetail} />
      <Route path="/projects" component={Projects} />
      <Route path="/projects/:id/ghg-report" component={GHGReport} />
      <Route path="/projects/:id/disclosures" component={Disclosures} />
      <Route path="/projects/:id/suppliers" component={SupplierRequests} />
      <Route path="/projects/:id/compare" component={Compare} />
      <Route path="/projects/:id/reduction-plan" component={ReductionPlan} />
      <Route path="/projects/:id/scope3-screening" component={Scope3Screening} />
      <Route path="/projects/:id/boundary" component={ProjectBoundary} />
      <Route path="/projects/:id/data-collection" component={DataTasks} />
      <Route path="/projects/:id/category-3" component={Cat3} />
      <Route path="/projects/:id/audit-document" component={AuditDocument} />
      <Route path="/projects/:id/walkthrough" component={Walkthrough} />
      <Route path="/projects/:id/dashboard" component={ProjectDashboard} />
      <Route path="/projects/:id" component={ProjectDetail} />
      <Route path="/emission-factors" component={EmissionFactors} />
      <Route path="/audit-trail" component={AuditTrail} />
      <Route path="/reports" component={Reports} />
      <Route path="/portfolio" component={Portfolio} />
      <Route path="/inbox" component={Inbox} />
      <Route path="/compliance" component={Compliance} />
      <Route path="/calendar" component={UploadCalendar} />
      <Route path="/why" component={Why} />
      <Route path="/import/accounting" component={ImportAccounting} />
      <Route path="/import" component={ImportData} />
      <Route path="/data-validation" component={DataValidation} />
      <Route path="/reduction-targets" component={ReductionTargets} />
      <Route path="/scope3-screening" component={Scope3Screening} />
      <Route path="/guided" component={Guided} />
      <Route path="/guides/:id" component={GuideDetail} />
      <Route path="/guides" component={Guides} />
      <Route path="/data-planner" component={DataPlanner} />
      <Route path="/help" component={Help} />
      <Route path="/training" component={Training} />
      <Route path="/appendix" component={Appendix} />
      <Route path="/settings/team" component={Team} />
      <Route path="/settings/billing" component={BillingRoute} />
      <Route path="/settings/organization" component={SettingsOrganization} />
      <Route path="/settings/privacy" component={SettingsPrivacy} />
      <Route path="/settings/account" component={SettingsAccount} />
      <Route path="/pricing" component={PricingRoute} />
      <Route path="/settings/notifications" component={Notifications} />
      <Route path="/privacy" component={Privacy} />
      <Route path="/terms" component={Terms} />
      <Route component={NotFound} />
    </Switch>
  );
}

function AuthenticatedApp() {
  // Remember the last real work page so the app can offer a one-click return.
  useRecordResume();
  const style = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "3rem",
  };
  return (
    <SidebarProvider style={style as React.CSSProperties}>
      <div className="flex h-screen w-full">
        <AppSidebar />
        <div className="flex flex-col flex-1 overflow-hidden">
          <EmailVerificationBanner />
          <UsageLimitBanner />
          <header className="flex items-center justify-between gap-2 px-3 py-2 min-h-[48px] border-b sticky top-0 z-50 bg-background">
            <SidebarTrigger className="h-11 w-11" data-testid="button-sidebar-toggle" />
            <ThemeToggle />
          </header>
          <main className="flex-1 overflow-auto">
            <PaywallGate>
              <AppRoutes />
            </PaywallGate>
          </main>
        </div>
      </div>
      <TermsUpdateModal />
      <WelcomeModal />
      <AssistantWidget />
    </SidebarProvider>
  );
}

function LoadingScreen() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="flex flex-col items-center gap-4">
        <div className="h-12 w-12 rounded-xl bg-primary flex items-center justify-center">
          <Droplets className="h-6 w-6 text-primary-foreground" />
        </div>
        <p className="text-sm text-muted-foreground">Loading Headwaters…</p>
      </div>
    </div>
  );
}

function RouterWithAuth() {
  const { isAuthenticated, isLoading, authError, retryAuth, user } = useAuth();
  const [location] = useLocation();

  useEffect(() => {
    trackPageView(location);
  }, [location]);

  if (isLoading) return <LoadingScreen />;
  if (authError) {
    return (
      <section role="alert" className="mx-auto max-w-xl p-8 space-y-4">
        <h1 className="text-2xl font-semibold">Unable to connect to Headwaters</h1>
        <p className="text-muted-foreground">{authError instanceof Error ? authError.message : "The session check failed."}</p>
        <button className="text-primary underline" onClick={() => void retryAuth()}>Try connecting again</button>
        <p><a href="/" target="_blank" rel="noopener noreferrer" className="text-primary underline">Open app in a new tab</a></p>
      </section>
    );
  }

  return (
    <Switch>
      <Route path="/landing" component={LandingRoute} />
      <Route path="/login" component={Login} />
      <Route path="/register" component={Register} />
      <Route path="/forgot-password" component={ForgotPassword} />
      <Route path="/reset-password" component={ResetPassword} />
      <Route path="/verify-email" component={VerifyEmail} />
      <Route path="/pricing" component={PricingRoute} />
      <Route path="/data-checklist" component={DataChecklist} />
      <Route path="/help" component={Help} />
      <Route path="/shared/checklist" component={SharedChecklist} />
      <Route path="/supplier/:token" component={SupplierResponse} />
      <Route path="/supplier-network/:token" component={NetworkSupplierManage} />
      <Route path="/share/:token" component={SharedInventory} />
      <Route path="/respond/:token" component={DataTaskResponse} />
      <Route path="/privacy" component={Privacy} />
      <Route path="/terms" component={Terms} />
      <Route>
        {isAuthenticated ? ((user as any)?.role === "client" ? <Portal /> : <AuthenticatedApp />) : <LandingRoute />}
      </Route>
    </Switch>
  );
}

initAnalytics();

// Feedback and analytics consent belong to app users, not suppliers answering a data request.
function AppChrome() {
  const [location] = useLocation();
  const { user } = useAuth();
  if (/^\/(supplier|supplier-network|share|respond)\//.test(location) || (user as any)?.role === "client") return null;
  return (
    <>
      <FeedbackWidget />
      <AnalyticsConsentBanner />
    </>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <RouterWithAuth />
            <AppChrome />
            <Toaster />
          </TooltipProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
