import { useState } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Droplets, AlertCircle } from "lucide-react";
import { FACTOR_LIBRARY_LABEL } from "@shared/factor-library-info";

export default function Login() {
  const [, setLocation] = useLocation();
  const { login, loginPending } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await login({ username, password });
      setLocation("/");
    } catch (err: any) {
      setError(err?.message || "Invalid username or password");
    }
  }

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Brand panel */}
      <div className="hidden flex-col justify-between bg-primary p-12 text-primary-foreground lg:flex lg:w-1/2">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-foreground/15"><Droplets className="h-[18px] w-[18px]" /></span>
          <span className="font-serif text-xl font-medium">Headwaters</span>
        </Link>
        <div className="max-w-md">
          <h2 className="font-serif text-[2.6rem] font-medium leading-[1.06] tracking-tight">Know your footprint.<br />Show your work.</h2>
          <p className="mt-5 text-[15px] leading-relaxed text-primary-foreground/75">
            Sign in to pick up your inventory where you left off. Every figure stays tied to the bill, meter, or receipt it came from.
          </p>
          <ul className="mt-8 space-y-2.5 border-t border-primary-foreground/15 pt-6 text-sm text-primary-foreground/80">
            {["Traceable, reviewable records", "GHG Protocol and ISO 14064 aligned", FACTOR_LIBRARY_LABEL].map((item) => (
              <li key={item} className="flex items-center gap-2.5">
                <span className="h-1.5 w-1.5 rounded-full bg-primary-foreground/50" />{item}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-primary-foreground/50">By Eddy Out Sustainability Consulting</p>
      </div>

      {/* Form */}
      <div className="flex flex-1 items-center justify-center px-6 py-10">
        <div className="w-full max-w-sm">
          <Link href="/" className="mb-10 flex items-center gap-2 lg:hidden">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary"><Droplets className="h-4 w-4 text-primary-foreground" /></span>
            <span className="font-serif text-lg font-medium">Headwaters</span>
          </Link>

          <h1 className="font-serif text-3xl font-medium tracking-tight">Welcome back</h1>
          <p className="mb-8 mt-2 text-sm text-muted-foreground">Sign in to your workspace to continue.</p>

          {error && (
            <div className="mb-6 flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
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
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                <Link
                  href="/forgot-password"
                  className="text-xs text-muted-foreground transition-colors hover:text-primary"
                  data-testid="link-forgot-password"
                >
                  Forgot password?
                </Link>
              </div>
              <Input
                id="password"
                data-testid="input-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                required
              />
            </div>
            <Button
              type="submit"
              className="mt-2 w-full"
              disabled={loginPending}
              data-testid="button-login"
            >
              {loginPending ? "Signing in…" : "Sign in"}
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            Don't have an account?{" "}
            <Link href="/register" className="font-medium text-primary hover:underline">
              Create one
            </Link>
          </p>

          <p className="mt-6 text-center text-xs text-muted-foreground/60">
            <Link href="/terms" className="transition-colors hover:text-muted-foreground" data-testid="link-terms-login">Terms of Service</Link>
            {"  ·  "}
            <Link href="/privacy" className="transition-colors hover:text-muted-foreground" data-testid="link-privacy-login">Privacy Policy</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
