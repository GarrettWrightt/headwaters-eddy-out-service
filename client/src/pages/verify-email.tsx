import { useEffect, useState } from "react";
import { Link, useSearch } from "wouter";
import { Droplets, CheckCircle, XCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { queryClient } from "@/lib/queryClient";

export default function VerifyEmail() {
  const search = useSearch();
  const token = new URLSearchParams(search).get("token") || "";
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!token) {
      setStatus("error");
      setMessage("No verification token provided.");
      return;
    }
    fetch(`/api/auth/verify-email?token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = await res.json();
        if (res.ok) {
          setStatus("success");
          setMessage(data.message || "Email verified successfully.");
          queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] });
        } else {
          setStatus("error");
          setMessage(data.message || "Verification failed.");
        }
      })
      .catch(() => {
        setStatus("error");
        setMessage("Something went wrong. Please try again.");
      });
  }, [token]);

  return (
    <div className="min-h-screen flex items-center justify-center px-6">
      <div className="w-full max-w-sm text-center">
        <div className="flex justify-center mb-6">
          <div className="h-12 w-12 rounded-xl bg-primary flex items-center justify-center">
            <Droplets className="h-6 w-6 text-primary-foreground" />
          </div>
        </div>

        {status === "loading" && (
          <>
            <Loader2 className="h-8 w-8 animate-spin mx-auto text-muted-foreground mb-4" />
            <h1 className="text-xl font-bold mb-2">Verifying your email…</h1>
            <p className="text-muted-foreground text-sm">Just a moment.</p>
          </>
        )}

        {status === "success" && (
          <>
            <CheckCircle className="h-10 w-10 text-green-500 mx-auto mb-4" data-testid="icon-verified" />
            <h1 className="text-xl font-bold mb-2">Email verified!</h1>
            <p className="text-muted-foreground text-sm mb-6">{message}</p>
            <Button asChild className="w-full">
              <Link href="/">Go to dashboard</Link>
            </Button>
          </>
        )}

        {status === "error" && (
          <>
            <XCircle className="h-10 w-10 text-destructive mx-auto mb-4" data-testid="icon-error" />
            <h1 className="text-xl font-bold mb-2">Verification failed</h1>
            <p className="text-muted-foreground text-sm mb-6">{message}</p>
            <Button variant="outline" asChild className="w-full">
              <Link href="/">Back to dashboard</Link>
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
