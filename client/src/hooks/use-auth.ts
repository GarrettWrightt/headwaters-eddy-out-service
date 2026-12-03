import { useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest, getQueryFn } from "@/lib/queryClient";
import { identifyAnalyticsUser, resetAnalyticsUser } from "@/lib/analytics";

export type UserRole = "admin" | "editor" | "viewer";

export type AuthUser = {
  id: string;
  username: string;
  email?: string;
  userType: "consultant" | "business";
  companyName?: string;
  companyClientId?: string;
  organizationId?: string;
  role: UserRole;
  emailVerified: boolean;
  onboardingReportDoneAt: string | null;
  onboardingDismissedAt: string | null;
  hasSeenWelcome: boolean;
  termsAcceptedAt: string | null;
  termsVersion: string | null;
};

export function useAuth() {
  const { data: user, isLoading, error: authError, refetch: retryAuth } = useQuery<AuthUser | null>({
    queryKey: ["/api/auth/me"],
    queryFn: getQueryFn({ on401: "returnNull" }),
    retry: false,
    staleTime: 1000 * 60 * 5,
  });

  useEffect(() => {
    if (user) {
      identifyAnalyticsUser(user.id, user.userType);
    }
  }, [user]);

  const loginMutation = useMutation({
    mutationFn: async (creds: { username: string; password: string }) => {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(creds),
        credentials: "include",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || "Invalid credentials");
      }
      return res.json();
    },
    onSuccess: (data: AuthUser) => {
      queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] });
      identifyAnalyticsUser(data.id, data.userType);
    },
  });

  const registerMutation = useMutation({
    mutationFn: async (creds: { username: string; email?: string; password: string; userType?: string; companyName?: string; inviteToken?: string; agreedToTerms?: boolean }) => {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(creds),
        credentials: "include",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || "Registration failed");
      }
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] }),
  });

  const logoutMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/auth/logout"),
    onSuccess: () => {
      resetAnalyticsUser();
      queryClient.setQueryData(["/api/auth/me"], null);
      queryClient.clear();
    },
  });

  const isViewer = user?.role === "viewer";
  const isEditor = user?.role === "editor" || user?.role === "admin";
  const isAdmin = user?.role === "admin";

  return {
    user: user ?? null,
    isLoading,
    authError,
    retryAuth,
    isAuthenticated: !!user,
    isViewer,
    isEditor,
    isAdmin,
    canWrite: !isViewer,
    login: loginMutation.mutateAsync,
    loginPending: loginMutation.isPending,
    register: registerMutation.mutateAsync,
    registerPending: registerMutation.isPending,
    logout: logoutMutation.mutateAsync,
    logoutPending: logoutMutation.isPending,
  };
}
