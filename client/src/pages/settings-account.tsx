import { Link } from "wouter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { UserCircle, Mail, ShieldCheck, FileText } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";

function formatDate(dateStr: string | null): string {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  return d.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

export default function SettingsAccount() {
  const { user } = useAuth();

  if (!user) return null;

  const roleLabel =
    user.role === "admin" ? "Admin" : user.role === "editor" ? "Editor" : "Viewer";
  const typeLabel = user.userType === "business" ? "Business" : "Consultant";

  return (
    <div className="p-6 max-w-2xl mx-auto space-y-6">
      <div>
        <h1
          className="text-2xl font-bold tracking-tight flex items-center gap-2"
          data-testid="heading-account-settings"
        >
          <UserCircle className="h-6 w-6" />
          Account
        </h1>
        <p className="text-muted-foreground mt-1">
          Your profile information and account details.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Profile</CardTitle>
          <CardDescription>Basic information about your account.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start gap-3 py-2 border-b last:border-b-0">
            <div className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 shrink-0">
              <UserCircle className="h-4 w-4 text-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium">Username</p>
              <p
                className="text-sm text-muted-foreground mt-0.5"
                data-testid="text-account-username"
              >
                {user.username}
              </p>
            </div>
          </div>

          {user.email && (
            <div className="flex items-start gap-3 py-2 border-b last:border-b-0">
              <div className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-lg bg-blue-100 dark:bg-blue-900/30 shrink-0">
                <Mail className="h-4 w-4 text-blue-700 dark:text-blue-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium">Email address</p>
                <p
                  className="text-sm text-muted-foreground mt-0.5 flex items-center gap-2"
                  data-testid="text-account-email"
                >
                  {user.email}
                  {user.emailVerified ? (
                    <Badge
                      variant="outline"
                      className="text-[10px] px-1.5 py-0 text-emerald-700 border-emerald-300 dark:text-emerald-400 dark:border-emerald-700"
                      data-testid="badge-email-verified"
                    >
                      Verified
                    </Badge>
                  ) : (
                    <Badge
                      variant="outline"
                      className="text-[10px] px-1.5 py-0 text-amber-700 border-amber-300 dark:text-amber-400 dark:border-amber-700"
                      data-testid="badge-email-unverified"
                    >
                      Unverified
                    </Badge>
                  )}
                </p>
              </div>
            </div>
          )}

          <div className="flex items-start gap-3 py-2 last:border-b-0">
            <div className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-lg bg-violet-100 dark:bg-violet-900/30 shrink-0">
              <ShieldCheck className="h-4 w-4 text-violet-700 dark:text-violet-400" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium">Role & account type</p>
              <p
                className="text-sm text-muted-foreground mt-0.5"
                data-testid="text-account-role"
              >
                {roleLabel} · {typeLabel}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Legal</CardTitle>
          <CardDescription>Terms of Service acceptance record for audit and compliance.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-start gap-3 py-2">
            <div className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 dark:bg-emerald-900/30 shrink-0">
              <FileText className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium">Terms of Service</p>
              {user.termsAcceptedAt ? (
                <p
                  className="text-sm text-muted-foreground mt-0.5"
                  data-testid="text-terms-accepted"
                >
                  Accepted on{" "}
                  <span className="font-medium text-foreground">
                    {formatDate(user.termsAcceptedAt)}
                  </span>
                  {user.termsVersion && (
                    <>
                      {" "}
                      (version{" "}
                      <span
                        className="font-medium text-foreground"
                        data-testid="text-terms-version"
                      >
                        {user.termsVersion}
                      </span>
                      )
                    </>
                  )}
                </p>
              ) : (
                <p
                  className="text-sm text-muted-foreground mt-0.5"
                  data-testid="text-terms-not-recorded"
                >
                  No acceptance date on record.
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        To review the full terms, visit the{" "}
        <Link
          href="/terms"
          className="underline hover:text-foreground"
          data-testid="link-terms-of-service"
        >
          Terms of Service
        </Link>{" "}
        page.
      </p>
    </div>
  );
}
