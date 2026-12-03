import { useState } from "react";
import { Link } from "wouter";
import { Droplets, AlertCircle, CheckCircle, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FACTOR_LIBRARY_LABEL, FACTOR_COUNT_LABEL, FACTOR_SOURCES, FACTOR_SOURCES_SHORT } from "@shared/factor-library-info";

export default function ForgotPassword() {
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username }),
      });
      const data = await res.json();
      if (res.ok) {
        setSuccess(true);
      } else {
        setError(data.message || "Something went wrong.");
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex">
      <div className="hidden lg:flex lg:w-1/2 bg-primary flex-col justify-between p-12">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-primary-foreground/20 flex items-center justify-center">
            <Droplets className="h-4 w-4 text-primary-foreground" />
          </div>
          <span className="font-bold text-primary-foreground tracking-tight">Headwaters</span>
        </div>
        <div>
          <blockquote className="text-primary-foreground/90 text-xl font-medium leading-relaxed mb-4">
            "Chart your path to a more sustainable stream."
          </blockquote>
          <p className="text-primary-foreground/60 text-sm">GHG Protocol · ISO 14064 · {FACTOR_LIBRARY_LABEL}</p>
        </div>
        <p className="text-primary-foreground/40 text-xs">By Eddy Out Sustainability Consulting</p>
      </div>

      <div className="flex-1 flex items-center justify-center px-6">
        <div className="w-full max-w-sm">
          <div className="flex items-center gap-2 mb-8 lg:hidden">
            <div className="h-8 w-8 rounded-lg bg-primary flex items-center justify-center">
              <Droplets className="h-4 w-4 text-primary-foreground" />
            </div>
            <span className="font-bold tracking-tight">Headwaters</span>
          </div>

          <Link
            href="/login"
            className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-6 transition-colors"
            data-testid="link-back-to-login"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
          </Link>

          {!success ? (
            <>
              <h1 className="text-2xl font-bold tracking-tight mb-1">Forgot your password?</h1>
              <p className="text-muted-foreground text-sm mb-8">
                Enter your username and we'll send you a reset link.
              </p>

              {error && (
                <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2.5 mb-6">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="username">Username</Label>
                  <Input
                    id="username"
                    data-testid="input-username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="your username"
                    autoComplete="username"
                    required
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full mt-2"
                  disabled={loading}
                  data-testid="button-send-reset"
                >
                  {loading ? "Sending…" : "Send reset link"}
                </Button>
              </form>
            </>
          ) : (
            <div className="text-center">
              <CheckCircle className="h-12 w-12 text-green-500 mx-auto mb-4" data-testid="icon-email-sent" />
              <h1 className="text-2xl font-bold tracking-tight mb-2">Check your email</h1>
              <p className="text-muted-foreground text-sm mb-6">
                If an account exists for <strong>{username}</strong>, a password reset link has been sent.
                The link expires in 1 hour.
              </p>
              <Button variant="outline" asChild className="w-full">
                <Link href="/login">Back to sign in</Link>
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
