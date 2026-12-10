import { useState } from "react";
import { MailWarning, X, RefreshCw } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { useAppConfig } from "@/hooks/use-app-config";

export function EmailVerificationBanner() {
  const { user } = useAuth();
  const { config } = useAppConfig();
  const { toast } = useToast();
  const [dismissed, setDismissed] = useState(false);
  const [sending, setSending] = useState(false);

  // During the closed beta there is no outbound email, so a tester can never
  // complete verification. Hide the banner rather than nag them to do something
  // they can't. Outside beta it shows for unverified users and can be dismissed.
  if (config.betaMode) return null;
  if (!user || user.emailVerified || dismissed) return null;

  async function handleResend() {
    setSending(true);
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json();
      if (res.ok) {
        toast({
          title: "Verification email sent",
          description: "Check your inbox for the confirmation link.",
        });
      } else {
        toast({
          title: "Could not send email",
          description: data.message || "Please try again later.",
          variant: "destructive",
        });
      }
    } catch {
      toast({
        title: "Something went wrong",
        description: "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      className="flex items-center justify-between gap-3 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800 px-4 py-2.5 text-sm"
      data-testid="banner-email-verification"
    >
      <div className="flex items-center gap-2 min-w-0">
        <MailWarning className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
        <span className="text-amber-800 dark:text-amber-200 truncate">
          Please verify your email address to keep your account secure.
        </span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={handleResend}
          disabled={sending}
          className="flex items-center gap-1 text-amber-700 dark:text-amber-300 hover:text-amber-900 dark:hover:text-amber-100 font-medium transition-colors"
          data-testid="button-resend-verification"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${sending ? "animate-spin" : ""}`} />
          {sending ? "Sending…" : "Resend email"}
        </button>
        <button
          onClick={() => setDismissed(true)}
          className="text-amber-600 dark:text-amber-400 hover:text-amber-900 dark:hover:text-amber-100 transition-colors ml-1"
          data-testid="button-dismiss-banner"
          aria-label="Dismiss"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
