import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Bell, ShieldCheck, FileText } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

type NotificationPreferences = {
  verificationStatusChange: boolean;
  reportGenerated: boolean;
};

export default function Notifications() {
  const { toast } = useToast();

  const { data: prefs, isLoading } = useQuery<NotificationPreferences>({
    queryKey: ["/api/settings/notifications"],
  });

  const mutation = useMutation({
    mutationFn: (newPrefs: NotificationPreferences) =>
      apiRequest("PATCH", "/api/settings/notifications", newPrefs),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/settings/notifications"] });
      queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] });
      toast({ title: "Preferences saved", description: "Your notification preferences have been updated." });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to save preferences.", variant: "destructive" });
    },
  });

  function handleToggle(key: keyof NotificationPreferences) {
    if (!prefs) return;
    mutation.mutate({ ...prefs, [key]: !prefs[key] });
  }

  return (
    <div className="p-6 max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2" data-testid="heading-notifications">
          <Bell className="h-6 w-6" />
          Notification Preferences
        </h1>
        <p className="text-muted-foreground mt-1">
          Choose which events trigger email notifications to your account.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Email Notifications</CardTitle>
          <CardDescription>
            Notifications are sent to your registered email address. Toggle each type on or off.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {isLoading ? (
            <div className="space-y-4">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-4 py-2 border-b last:border-b-0">
                <div className="flex gap-3">
                  <div className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-lg bg-blue-100 dark:bg-blue-900/30 shrink-0">
                    <ShieldCheck className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                  </div>
                  <div>
                    <Label
                      htmlFor="toggle-verification-status"
                      className="text-sm font-medium cursor-pointer"
                    >
                      Verification status changes
                    </Label>
                    <p className="text-sm text-muted-foreground mt-0.5">
                      Receive an email when an emission entry's verification status is updated.
                    </p>
                  </div>
                </div>
                <Switch
                  id="toggle-verification-status"
                  data-testid="toggle-verification-status"
                  checked={prefs?.verificationStatusChange ?? true}
                  onCheckedChange={() => handleToggle("verificationStatusChange")}
                  disabled={mutation.isPending}
                />
              </div>

              <div className="flex items-start justify-between gap-4 py-2 border-b last:border-b-0">
                <div className="flex gap-3">
                  <div className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 dark:bg-emerald-900/30 shrink-0">
                    <FileText className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                  </div>
                  <div>
                    <Label
                      htmlFor="toggle-report-generated"
                      className="text-sm font-medium cursor-pointer"
                    >
                      Report generated
                    </Label>
                    <p className="text-sm text-muted-foreground mt-0.5">
                      Receive a confirmation email when you generate a GHG inventory report (DOCX).
                    </p>
                  </div>
                </div>
                <Switch
                  id="toggle-report-generated"
                  data-testid="toggle-report-generated"
                  checked={prefs?.reportGenerated ?? true}
                  onCheckedChange={() => handleToggle("reportGenerated")}
                  disabled={mutation.isPending}
                />
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        Note: transactional emails (email verification, password resets) cannot be disabled.
      </p>
    </div>
  );
}
