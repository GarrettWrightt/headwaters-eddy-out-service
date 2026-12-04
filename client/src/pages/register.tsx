import { useState, useEffect } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Droplets, AlertCircle, Briefcase, Building2, CheckCircle, ArrowLeft, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAppConfig } from "@/hooks/use-app-config";

type UserType = "consultant" | "business";

export default function Register() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const searchParams = new URLSearchParams(search);
  const inviteToken = searchParams.get("invite") || "";
  const { register, registerPending } = useAuth();
  const { config } = useAppConfig();

  const [step, setStep] = useState<1 | 2>(inviteToken ? 2 : 1);
  const [userType, setUserType] = useState<UserType | null>(inviteToken ? "consultant" : null);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const { data: inviteInfo } = useQuery<{ email: string; role: string; orgName: string } | null>({
    queryKey: ["/api/team/invite", inviteToken],
    queryFn: async () => {
      if (!inviteToken) return null;
      const res = await fetch(`/api/team/invite/${inviteToken}`);
      if (!res.ok) throw new Error("Invalid invitation");
      return res.json();
    },
    enabled: !!inviteToken,
    retry: false,
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setFieldErrors({});

    const errs: Record<string, string> = {};

    if (userType === "business" && !companyName.trim()) {
      errs.companyName = "Company name is required";
    }
    if (!username.trim()) {
      errs.username = "Username is required";
    }
    if (!email.trim()) {
      errs.email = "Email address is required";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs.email = "Please enter a valid email address";
    }
    if (password.length < 8) {
      errs.password = "Password must be at least 8 characters";
    }
    if (!confirm) {
      errs.confirm = "Please confirm your password";
    } else if (password !== confirm) {
      errs.confirm = "Passwords do not match";
    }

    if (!agreedToTerms) {
      errs.terms = "You must agree to the Terms of Service to continue";
    }

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }

    try {
      await register({
        username,
        email: email.trim() || undefined,
        password,
        userType: userType!,
        companyName: userType === "business" ? companyName : undefined,
        inviteToken: inviteToken || undefined,
        agreedToTerms: agreedToTerms,
      });
      // Invite joins go straight to the app; new accounts pick a plan first.
      if (inviteToken) {
        setLocation("/");
      } else {
        setLocation(config.betaMode ? "/" : "/pricing?welcome=1");
      }
    } catch (err: any) {
      const msg: string = err?.message || "Registration failed. That username may already be taken.";
      if (msg.toLowerCase().includes("username") || msg.toLowerCase().includes("taken")) {
        setFieldErrors({ username: msg });
      } else if (msg.toLowerCase().includes("password")) {
        setFieldErrors({ password: msg });
      } else {
        setError(msg);
      }
    }
  }

  const userTypes: { type: UserType; icon: typeof Briefcase; label: string; description: string; bullets: string[] }[] = [
    {
      type: "consultant",
      icon: Briefcase,
      label: "Sustainability Consultant",
      description: "I help multiple clients track and reduce their carbon footprint.",
      bullets: ["Manage multiple client portfolios", "Issue GHG reports per client", "Full audit trail per engagement"],
    },
    {
      type: "business",
      icon: Building2,
      label: "Business Owner",
      description: "I want to track and reduce my own company's emissions.",
      bullets: ["Track my company's Scope 1, 2 & 3", "Set reduction targets", "Export compliance-ready reports"],
    },
  ];

  const leftPanelContent = {
    consultant: {
      title: "Every client's inventory, in one place.",
      sub: "Keep each engagement's data, factors, and notes together, and hand over a record that stands up to review.",
    },
    business: {
      title: "Know your footprint. Show your work.",
      sub: "Build one careful record of your company's emissions, with every number tied to its source.",
    },
  };

  const panel = userType ? leftPanelContent[userType] : {
    title: "Know your footprint. Show your work.",
    sub: "A workspace for consultants and businesses to build a greenhouse-gas inventory they can defend.",
  };

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Brand panel */}
      <div className="hidden flex-col justify-between bg-primary p-12 text-primary-foreground lg:flex lg:w-1/2">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-foreground/15"><Droplets className="h-[18px] w-[18px]" /></span>
          <span className="font-serif text-xl font-medium">Headwaters</span>
        </Link>
        <div className="max-w-md">
          <h2 className="font-serif text-[2.4rem] font-medium leading-[1.08] tracking-tight">{panel.title}</h2>
          <p className="mt-5 text-[15px] leading-relaxed text-primary-foreground/75">{panel.sub}</p>
          <ul className="mt-8 space-y-2.5 border-t border-primary-foreground/15 pt-6 text-sm text-primary-foreground/80">
            {["Traceable, reviewable records", "Scopes 1, 2, and 3 together", "Free during the closed beta"].map((item) => (
              <li key={item} className="flex items-center gap-2.5"><span className="h-1.5 w-1.5 rounded-full bg-primary-foreground/50" />{item}</li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-primary-foreground/50">By Eddy Out Sustainability Consulting</p>
      </div>

      {/* Right panel */}
      <div className="flex-1 flex items-center justify-center px-6 py-8">
        <div className="w-full max-w-md">
          {/* Mobile logo */}
          <Link href="/" className="flex items-center gap-2 mb-8 lg:hidden">
            <div className="h-8 w-8 rounded-lg bg-primary flex items-center justify-center">
              <Droplets className="h-4 w-4 text-primary-foreground" />
            </div>
            <span className="font-serif text-lg font-medium tracking-tight">Headwaters</span>
          </Link>

          {/* Step indicator */}
          <div className="flex items-center gap-2 mb-6">
            <div className={cn("h-2 w-8 rounded-full transition-colors", step >= 1 ? "bg-primary" : "bg-muted")} />
            <div className={cn("h-2 w-8 rounded-full transition-colors", step >= 2 ? "bg-primary" : "bg-muted")} />
            <span className="text-xs text-muted-foreground ml-1">Step {step} of 2</span>
          </div>

          {/* Step 1: User type selection */}
          {step === 1 && (
            <>
              <h1 className="font-serif text-3xl font-medium tracking-tight mb-1">How will you use Headwaters?</h1>
              <p className="text-muted-foreground text-sm mb-6">This helps us tailor the experience for you.</p>
              <div className="space-y-3 mb-6">
                {userTypes.map((ut) => (
                  <button
                    key={ut.type}
                    type="button"
                    data-testid={`card-user-type-${ut.type}`}
                    onClick={() => setUserType(ut.type)}
                    className={cn(
                      "w-full text-left rounded-xl border-2 p-4 transition-all",
                      userType === ut.type
                        ? "border-primary bg-primary/5"
                        : "border-border hover:border-primary/40"
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <div className={cn(
                        "h-10 w-10 rounded-lg flex items-center justify-center shrink-0 mt-0.5",
                        userType === ut.type ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                      )}>
                        <ut.icon className="h-5 w-5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm">{ut.label}</span>
                          {userType === ut.type && <CheckCircle className="h-4 w-4 text-primary shrink-0" />}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5 mb-2">{ut.description}</p>
                        <ul className="space-y-1">
                          {ut.bullets.map((b) => (
                            <li key={b} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                              <div className="h-1 w-1 rounded-full bg-primary/60 shrink-0" />
                              {b}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
              <Button
                className="w-full"
                disabled={!userType}
                onClick={() => setStep(2)}
                data-testid="button-next-step"
              >
                Continue
              </Button>
            </>
          )}

          {/* Step 2: Account details */}
          {step === 2 && (
            <>
              {!inviteToken && (
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-5 transition-colors"
                  data-testid="button-back"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back
                </button>
              )}

              {inviteToken && inviteInfo && (
                <div className="flex items-start gap-3 p-3 rounded-xl border border-primary/20 bg-primary/5 mb-5">
                  <Users className="h-5 w-5 text-primary mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium">You've been invited to join</p>
                    <p className="text-sm text-muted-foreground">{inviteInfo.orgName}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">You'll join as {inviteInfo.role}</p>
                  </div>
                </div>
              )}

              <h1 className="font-serif text-3xl font-medium tracking-tight mb-1">
                {inviteToken ? "Create your account" : config.betaMode ? "Create your beta account" : userType === "business" ? "Set up your account" : "Create your account"}
              </h1>
              <p className="text-muted-foreground text-sm mb-6">
                {inviteToken
                  ? `Join ${inviteInfo?.orgName || "your team"} on Headwaters.`
                  : config.betaMode
                  ? config.registrationRestricted
                    ? "Headwaters is free during the closed beta. Registration is limited to approved email addresses. No payment card is required and there is no automatic charge."
                    : "Headwaters is free during the closed beta. No payment card is required and there is no automatic charge."
                  : userType === "business"
                  ? "We'll set up your company's emissions workspace automatically."
                  : "Your consultant account gives you access to multi-client portfolio management."}
              </p>

              {error && (
                <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2.5 mb-5" data-testid="text-register-error">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {userType === "business" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="companyName">Company name</Label>
                    <Input
                      id="companyName"
                      data-testid="input-company-name"
                      value={companyName}
                      onChange={(e) => { setCompanyName(e.target.value); setFieldErrors(p => ({ ...p, companyName: "" })); }}
                      placeholder="Your company name"
                      className={fieldErrors.companyName ? "border-destructive" : ""}
                    />
                    {fieldErrors.companyName && (
                      <p className="text-xs text-destructive flex items-center gap-1" data-testid="error-company-name">
                        <AlertCircle className="h-3 w-3 shrink-0" />{fieldErrors.companyName}
                      </p>
                    )}
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="username">Username</Label>
                  <Input
                    id="username"
                    data-testid="input-username"
                    value={username}
                    onChange={(e) => { setUsername(e.target.value); setFieldErrors(p => ({ ...p, username: "" })); }}
                    placeholder={userType === "business" ? "your name or a username" : "choose a username"}
                    autoComplete="username"
                    className={fieldErrors.username ? "border-destructive" : ""}
                  />
                  {fieldErrors.username && (
                    <p className="text-xs text-destructive flex items-center gap-1" data-testid="error-username">
                      <AlertCircle className="h-3 w-3 shrink-0" />{fieldErrors.username}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="email">Email address</Label>
                  <Input
                    id="email"
                    data-testid="input-email"
                    type="email"
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); setFieldErrors(p => ({ ...p, email: "" })); }}
                    placeholder="you@example.com"
                    autoComplete="email"
                    className={fieldErrors.email ? "border-destructive" : ""}
                  />
                  {fieldErrors.email && (
                    <p className="text-xs text-destructive flex items-center gap-1" data-testid="error-email">
                      <AlertCircle className="h-3 w-3 shrink-0" />{fieldErrors.email}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="password">Password</Label>
                  <Input
                    id="password"
                    data-testid="input-password"
                    type="password"
                    value={password}
                    onChange={(e) => { setPassword(e.target.value); setFieldErrors(p => ({ ...p, password: "" })); }}
                    placeholder="at least 8 characters"
                    autoComplete="new-password"
                    className={fieldErrors.password ? "border-destructive" : ""}
                  />
                  {fieldErrors.password && (
                    <p className="text-xs text-destructive flex items-center gap-1" data-testid="error-password">
                      <AlertCircle className="h-3 w-3 shrink-0" />{fieldErrors.password}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="confirm">Confirm password</Label>
                  <Input
                    id="confirm"
                    data-testid="input-confirm-password"
                    type="password"
                    value={confirm}
                    onChange={(e) => { setConfirm(e.target.value); setFieldErrors(p => ({ ...p, confirm: "" })); }}
                    placeholder="••••••••"
                    autoComplete="new-password"
                    className={fieldErrors.confirm ? "border-destructive" : ""}
                  />
                  {fieldErrors.confirm && (
                    <p className="text-xs text-destructive flex items-center gap-1" data-testid="error-confirm">
                      <AlertCircle className="h-3 w-3 shrink-0" />{fieldErrors.confirm}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <label className="flex items-start gap-2.5 cursor-pointer group" data-testid="label-agree-terms">
                    <input
                      type="checkbox"
                      checked={agreedToTerms}
                      onChange={(e) => { setAgreedToTerms(e.target.checked); setFieldErrors(p => ({ ...p, terms: "" })); }}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border border-input accent-primary cursor-pointer"
                      data-testid="checkbox-agree-terms"
                    />
                    <span className="text-xs text-muted-foreground leading-relaxed">
                      I agree to the{" "}
                      <Link href="/terms" className="text-primary hover:underline font-medium" target="_blank" data-testid="link-terms-register">
                        Terms of Service
                      </Link>
                      {" "}and{" "}
                      <Link href="/privacy" className="text-primary hover:underline font-medium" target="_blank" data-testid="link-privacy-register">
                        Privacy Policy
                      </Link>
                    </span>
                  </label>
                  {fieldErrors.terms && (
                    <p className="text-xs text-destructive flex items-center gap-1" data-testid="error-terms">
                      <AlertCircle className="h-3 w-3 shrink-0" />{fieldErrors.terms}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  className="w-full mt-2"
                  disabled={registerPending}
                  data-testid="button-register"
                >
                  {registerPending
                    ? "Creating account…"
                    : inviteToken
                    ? "Join team"
                    : config.betaMode ? "Create beta account" : "Start my free trial"}
                </Button>
              </form>
            </>
          )}

          <p className="text-center text-sm text-muted-foreground mt-6">
            Already have an account?{" "}
            <Link href="/login" className="text-primary hover:underline font-medium">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
