import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Building2, Upload, Trash2, Save } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";

interface OrgBranding {
  firmName?: string | null;
  reportPreparer?: string | null;
  brandColor?: string | null;
  whiteLabel?: boolean;
  contributeBenchmarks?: boolean;
  logoUrl?: string | null;
  logoNeedsMigration?: boolean;
  logoWarning?: string;
  name?: string;
}

export default function SettingsOrganization() {
  const { isAdmin } = useAuth();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [firmName, setFirmName] = useState("");
  const [reportPreparer, setReportPreparer] = useState("");
  const [brandColor, setBrandColor] = useState("");
  const [whiteLabel, setWhiteLabel] = useState(false);
  const [contributeBenchmarks, setContributeBenchmarks] = useState(true);
  const [initialized, setInitialized] = useState(false);
  const [failedLogo, setFailedLogo] = useState<string | null>(null);

  const { data: branding, isLoading } = useQuery<OrgBranding>({
    queryKey: ["/api/organizations/branding"],
    select: (data) => data,
  });

  useEffect(() => {
    if (branding && !initialized) {
      setFirmName(branding.firmName || "");
      setReportPreparer(branding.reportPreparer || "");
      setBrandColor(branding.brandColor || "");
      setWhiteLabel(!!branding.whiteLabel);
      setContributeBenchmarks(branding.contributeBenchmarks !== false);
      setInitialized(true);
    }
  }, [branding, initialized]);

  const saveBrandingMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PATCH", "/api/organizations/branding", { firmName, reportPreparer, brandColor, whiteLabel });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/organizations/branding"] });
      toast({ title: "Branding settings saved" });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const uploadLogoMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("logo", file);
      const res = await fetch("/api/organizations/logo", {
        method: "POST",
        body: formData,
        credentials: "include",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ message: "Upload failed" }));
        throw new Error(err.message || "Upload failed");
      }
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/organizations/branding"] });
      toast({ title: "Logo uploaded successfully", description: data.warning });
    },
    onError: (err: Error) => {
      toast({ title: "Upload failed", description: err.message, variant: "destructive" });
    },
  });

  const deleteLogoMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("DELETE", "/api/organizations/logo");
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/organizations/branding"] });
      toast({ title: "Logo removed", description: data.warning });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const migrateLogoMutation = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/organizations/logo/migrate")).json(),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/organizations/branding"] });
      toast({ title: "Logo moved to safe storage", description: data.warning });
    },
    onError: (err: Error) => toast({ title: "Could not move logo", description: err.message, variant: "destructive" }),
  });
  const logoBusy = uploadLogoMutation.isPending || deleteLogoMutation.isPending || migrateLogoMutation.isPending;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast({ title: "File too large", description: "Logo must be under 5 MB.", variant: "destructive" });
      return;
    }
    uploadLogoMutation.mutate(file);
    e.target.value = "";
  };

  if (isLoading) {
    return (
      <div className="p-6 space-y-4 max-w-2xl mx-auto">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-2xl mx-auto">
      <div className="flex items-center gap-3">
        <Building2 className="h-6 w-6 text-primary" />
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Organization Branding</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Customize how your firm appears on generated reports
          </p>
        </div>
      </div>

      {/* Logo Upload */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Organization Logo</CardTitle>
          <CardDescription>
            Appears on the cover page of generated DOCX reports. PNG, JPG, or GIF recommended. Max 5 MB.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {branding?.logoWarning && (
            <div role="alert" className="text-sm space-y-2">
              <p>{branding.logoWarning}</p>
              {branding.logoNeedsMigration && isAdmin && (
                <Button variant="outline" disabled={logoBusy} onClick={() => migrateLogoMutation.mutate()}>
                  Move existing logo to safe storage
                </Button>
              )}
            </div>
          )}
          {branding?.logoUrl && failedLogo === branding.logoUrl && (
            <p role="alert" className="text-sm text-destructive">Logo preview unavailable. Retry, replace, or remove the logo. Branded reports require a readable logo.</p>
          )}
          {branding?.logoUrl ? (
            <div className="flex items-center gap-4">
              <div className="border rounded-lg p-3 bg-muted/30 flex items-center justify-center h-24 w-40">
                <img
                  src={branding.logoUrl}
                  onError={() => setFailedLogo(branding.logoUrl!)}
                  onLoad={() => setFailedLogo(null)}
                  alt="Organization logo"
                  className="max-h-full max-w-full object-contain"
                  data-testid="img-org-logo"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={!isAdmin || logoBusy}
                  data-testid="button-replace-logo"
                >
                  <Upload className="h-3.5 w-3.5 mr-1" />
                  Replace Logo
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive hover:bg-destructive/10"
                  onClick={() => deleteLogoMutation.mutate()}
                  disabled={!isAdmin || logoBusy}
                  data-testid="button-delete-logo"
                >
                  <Trash2 className="h-3.5 w-3.5 mr-1" />
                  Remove Logo
                </Button>
              </div>
            </div>
          ) : (
            <div
              className="border-2 border-dashed rounded-lg p-8 text-center cursor-pointer hover:border-primary/50 hover:bg-muted/30 transition-colors"
              onClick={() => isAdmin && !logoBusy && fileInputRef.current?.click()}
              data-testid="dropzone-logo"
            >
              <Upload className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
              <p className="text-sm font-medium">Click to upload logo</p>
              <p className="text-xs text-muted-foreground mt-1">PNG, JPG, GIF, BMP up to 5 MB</p>
              {uploadLogoMutation.isPending && (
                <p className="text-xs text-primary mt-2">Uploading…</p>
              )}
            </div>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/bmp"
            disabled={!isAdmin || logoBusy}
            className="hidden"
            onChange={handleFileChange}
            data-testid="input-logo-file"
          />
        </CardContent>
      </Card>

      {/* Firm Details */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Firm Details</CardTitle>
          <CardDescription>
            These appear on the cover page and footer of generated reports.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="firmName">Firm / Consultancy Name</Label>
            <Input
              id="firmName"
              value={firmName}
              onChange={(e) => setFirmName(e.target.value)}
              placeholder={branding?.name || "e.g. Acme Sustainability Consulting"}
              disabled={!isAdmin}
              data-testid="input-firm-name"
            />
            <p className="text-xs text-muted-foreground">
              Shown in the report footer and as the "Prepared by" organization
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="reportPreparer">Default Report Preparer</Label>
            <Input
              id="reportPreparer"
              value={reportPreparer}
              onChange={(e) => setReportPreparer(e.target.value)}
              placeholder="e.g. Jane Smith"
              disabled={!isAdmin}
              data-testid="input-report-preparer"
            />
            <p className="text-xs text-muted-foreground">
              Default name for the "Prepared by" field on reports (can be overridden per project)
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="brandColor">Report accent colour</Label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Pick report accent colour"
                value={/^#[0-9a-fA-F]{6}$/.test(brandColor) ? brandColor : "#0D9488"}
                onChange={(e) => setBrandColor(e.target.value.toUpperCase())}
                disabled={!isAdmin}
                className="h-9 w-12 cursor-pointer rounded border bg-transparent p-1"
              />
              <Input id="brandColor" value={brandColor} onChange={(e) => setBrandColor(e.target.value)} placeholder="#0D9488" className="max-w-[140px] font-mono" disabled={!isAdmin} data-testid="input-brand-color" />
              {brandColor && isAdmin && <Button variant="ghost" size="sm" onClick={() => setBrandColor("")}>Reset</Button>}
            </div>
            <p className="text-xs text-muted-foreground">Used for headings, rules and table headers in the GHG report.</p>
          </div>
          <div className="flex items-start justify-between gap-4 rounded-md border p-3">
            <div>
              <Label htmlFor="whiteLabel">White-label reports</Label>
              <p className="text-xs text-muted-foreground">Remove the Headwaters name from report footers and text, so reports carry only your firm's brand.</p>
            </div>
            <Switch id="whiteLabel" checked={whiteLabel} onCheckedChange={setWhiteLabel} disabled={!isAdmin} data-testid="switch-white-label" />
          </div>
          <div className="flex items-start justify-between gap-4 rounded-md border p-3">
            <div>
              <Label htmlFor="benchmarks">Industry benchmarking</Label>
              <p className="text-xs text-muted-foreground">Contribute anonymized intensity (no client names) so your clients can see where they rank against their industry. Turning this off also hides your own ranking.</p>
            </div>
            <Switch id="benchmarks" checked={contributeBenchmarks} disabled={!isAdmin} data-testid="switch-benchmarks"
              onCheckedChange={async (v) => { setContributeBenchmarks(v); try { await apiRequest("PATCH", "/api/organizations/benchmark-settings", { contributeBenchmarks: v }); queryClient.invalidateQueries({ queryKey: ["/api/organizations/branding"] }); } catch { setContributeBenchmarks(!v); } }} />
          </div>
          {isAdmin && (
            <Button
              onClick={() => saveBrandingMutation.mutate()}
              disabled={saveBrandingMutation.isPending}
              data-testid="button-save-branding"
            >
              <Save className="h-4 w-4 mr-1" />
              {saveBrandingMutation.isPending ? "Saving…" : "Save Settings"}
            </Button>
          )}
        </CardContent>
      </Card>

      {!isAdmin && (
        <p className="text-sm text-muted-foreground text-center">
          Only admins can modify organization branding settings.
        </p>
      )}
    </div>
  );
}
