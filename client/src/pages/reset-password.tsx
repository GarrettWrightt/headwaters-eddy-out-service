import { useState } from "react";
import { Link, useSearch } from "wouter";
import { Droplets, AlertCircle, CheckCircle, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FACTOR_LIBRARY_LABEL, FACTOR_COUNT_LABEL, FACTOR_SOURCES, FACTOR_SOURCES_SHORT } from "@shared/factor-library-info";

export default function ResetPassword() {
  const search = useSearch();
  const token = new URLSearchParams(search).get("token") || "";

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (!token) {
      setError("Missing reset token. Please use the link from your email.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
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

          {!success ? (
            <>
              <h1 className="text-2xl font-bold tracking-tight mb-1">Set a new password</h1>
              <p className="text-muted-foreground text-sm mb-8">
                Choose a strong password of at least 8 characters.
              </p>

              {!token && (
                <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2.5 mb-6">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  Invalid or missing reset token. Please use the link from your email.
                </div>
              )}

              {error && (
                <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2.5 mb-6" data-testid="error-message">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="password">New password</Label>
                  <div className="relative">
                    <Input
                      id="password"
                      data-testid="input-password"
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="at least 8 characters"
                      autoComplete="new-password"
                      required
                      disabled={!token}
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      tabIndex={-1}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="confirm">Confirm new password</Label>
                  <Input
                    id="confirm"
                    data-testid="input-confirm-password"
                    type="password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="new-password"
                    required
                    disabled={!token}
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full mt-2"
                  disabled={loading || !token}
                  data-testid="button-reset-password"
                >
                  {loading ? "Resetting…" : "Reset password"}
                </Button>
              </form>
            </>
          ) : (
            <div className="text-center">
              <CheckCircle className="h-12 w-12 text-green-500 mx-auto mb-4" data-testid="icon-reset-success" />
              <h1 className="text-2xl font-bold tracking-tight mb-2">Password reset!</h1>
              <p className="text-muted-foreground text-sm mb-6">
                Your password has been updated. You can now sign in with your new password.
              </p>
              <Button asChild className="w-full">
                <Link href="/login">Sign in</Link>
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
