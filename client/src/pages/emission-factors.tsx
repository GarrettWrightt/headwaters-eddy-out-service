import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Search,
  Database,
  Globe,
  Flame,
  Zap,
  Link2,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Loader2,
  Sparkles,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { createCustomEmissionFactorSchema, type CreateCustomEmissionFactor, type EmissionFactor } from "@shared/schema";
import { preferredActivityUnit, convertActivity, activityDenominator } from "@shared/activity-units";

const PAGE_SIZE = 50;

export default function EmissionFactors() {
  const [search, setSearch] = useState("");
  const [scopeFilter, setScopeFilter] = useState<string>("all");
  const [regionFilter, setRegionFilter] = useState<string>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [page, setPage] = useState(1);
  const [showUSUnits, setShowUSUnits] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<EmissionFactor | null>(null);
  const [deleting, setDeleting] = useState(false);

  const { toast } = useToast();
  const { user } = useAuth();
  const canEdit = user?.role === "admin" || user?.role === "editor";

  const { data: factors, isLoading } = useQuery<EmissionFactor[]>({
    queryKey: ["/api/emission-factors"],
  });

  const form = useForm<CreateCustomEmissionFactor>({
    resolver: zodResolver(createCustomEmissionFactorSchema),
    defaultValues: {
      category: "",
      subcategory: "",
      scope: 1,
      scopeCategory: "",
      activityType: "",
      unit: "",
      co2eFactor: 0,
      region: "Custom",
      country: "",
      source: "",
      sourceYear: "",
      methodology: "",
      notes: "",
    },
  });

  const onSubmit = async (values: CreateCustomEmissionFactor) => {
    setSubmitting(true);
    try {
      await apiRequest("POST", "/api/emission-factors", values);
      queryClient.invalidateQueries({ queryKey: ["/api/emission-factors"] });
      queryClient.invalidateQueries({ queryKey: ["/api/billing/subscription"] });
      toast({ title: "Custom factor added", description: `${values.activityType} is now available.` });
      form.reset();
      setDialogOpen(false);
    } catch (err: any) {
      toast({ title: "Couldn't add factor", description: err.message, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest("DELETE", `/api/emission-factors/${deleteTarget.id}`);
      queryClient.invalidateQueries({ queryKey: ["/api/emission-factors"] });
      queryClient.invalidateQueries({ queryKey: ["/api/billing/subscription"] });
      toast({ title: "Factor deleted" });
      setDeleteTarget(null);
    } catch (err: any) {
      toast({ title: "Couldn't delete", description: err.message, variant: "destructive" });
    } finally {
      setDeleting(false);
    }
  };

  const regions = useMemo(() => Array.from(new Set(factors?.map((f) => f.region).filter(Boolean) || [])).sort(), [factors]);
  const sources = useMemo(() => Array.from(new Set(factors?.map((f) => f.source).filter(Boolean) || [])).sort(), [factors]);
  const categories = useMemo(() => Array.from(new Set(factors?.map((f) => f.category).filter(Boolean) || [])).sort(), [factors]);

  const filtered = useMemo(() => {
    const lowerSearch = search.toLowerCase();
    return factors?.filter((f) => {
      const matchScope = scopeFilter === "all" || f.scope === Number(scopeFilter);
      const matchRegion = regionFilter === "all" || f.region === regionFilter;
      const matchSource = sourceFilter === "all" || f.source === sourceFilter;
      const matchCategory = categoryFilter === "all" || f.category === categoryFilter;
      const matchSearch = !search ||
        f.activityType.toLowerCase().includes(lowerSearch) ||
        f.category.toLowerCase().includes(lowerSearch) ||
        f.source.toLowerCase().includes(lowerSearch) ||
        (f.subcategory?.toLowerCase().includes(lowerSearch) ?? false) ||
        (f.country?.toLowerCase().includes(lowerSearch) ?? false);
      return matchScope && matchRegion && matchSearch && matchSource && matchCategory;
    });
  }, [factors, scopeFilter, regionFilter, sourceFilter, categoryFilter, search]);

  const totalPages = Math.ceil((filtered?.length || 0) / PAGE_SIZE);
  const paged = filtered?.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const resetPage = () => setPage(1);

  const scopeIcon = (scope: number) => {
    if (scope === 1) return <Flame className="h-3 w-3" />;
    if (scope === 2) return <Zap className="h-3 w-3" />;
    return <Link2 className="h-3 w-3" />;
  };

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-[1400px] mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight" data-testid="text-ef-title">Emission Factor Database</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Verified emission factors from DEFRA 2025, Open CEDA 2025, EPA, IEA, IPCC, and your own custom factors
          </p>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={showUSUnits} onChange={e => setShowUSUnits(e.target.checked)} data-testid="toggle-us-factor-equivalents" />
            Show US input equivalents alongside published factors
          </label>
          <p className="mt-1 text-xs text-muted-foreground">Published values and source units are unchanged. US projects can use US gallons, miles, lb, US short tons, or ft² with compatible quantity conversions. Electricity remains kWh; volume-to-energy and currency conversions are not assumed.</p>
        </div>
        {canEdit && (
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button data-testid="button-add-custom-factor">
                <Plus className="h-4 w-4 mr-2" /> Add Custom Factor
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>Add Custom Emission Factor</DialogTitle>
                <DialogDescription>
                  Create a factor private to your organization — useful for supplier- or region-specific
                  values not in the standard library.
                </DialogDescription>
              </DialogHeader>
              <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <FormField
                      control={form.control}
                      name="activityType"
                      render={({ field }) => (
                        <FormItem className="col-span-2">
                          <FormLabel>Activity type</FormLabel>
                          <FormControl>
                            <Input placeholder="e.g. Supplier X electricity" {...field} data-testid="input-cf-activity-type" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="category"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Category</FormLabel>
                          <FormControl>
                            <Input placeholder="e.g. Electricity" {...field} data-testid="input-cf-category" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="subcategory"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Subcategory</FormLabel>
                          <FormControl>
                            <Input placeholder="Optional" {...field} value={field.value ?? ""} data-testid="input-cf-subcategory" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="scope"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Scope</FormLabel>
                          <Select onValueChange={(v) => field.onChange(Number(v))} value={String(field.value)}>
                            <FormControl>
                              <SelectTrigger data-testid="select-cf-scope">
                                <SelectValue />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="1">Scope 1</SelectItem>
                              <SelectItem value="2">Scope 2</SelectItem>
                              <SelectItem value="3">Scope 3</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="scopeCategory"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Scope category</FormLabel>
                          <FormControl>
                            <Input placeholder="e.g. purchased_electricity" {...field} value={field.value ?? ""} data-testid="input-cf-scope-category" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="co2eFactor"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>CO2e factor</FormLabel>
                          <FormControl>
                            <Input type="number" step="any" min="0" {...field} data-testid="input-cf-factor" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="unit"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Per unit</FormLabel>
                          <FormControl>
                            <Input placeholder="e.g. kWh, US gallons, lb, litres" {...field} data-testid="input-cf-unit" />
                          </FormControl>
                          <FormMessage />
                          <p className="text-xs text-muted-foreground">Use the source's original denominator. The factor above is kgCO2e per this unit. Distinguish US gallons from UK imperial gallons and US short tons from metric tonnes; do not relabel a metric factor.</p>
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="region"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Region</FormLabel>
                          <FormControl>
                            <Input {...field} data-testid="input-cf-region" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="source"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Source</FormLabel>
                          <FormControl>
                            <Input placeholder="e.g. Supplier invoice 2026" {...field} data-testid="input-cf-source" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="notes"
                      render={({ field }) => (
                        <FormItem className="col-span-2">
                          <FormLabel>Notes</FormLabel>
                          <FormControl>
                            <Textarea placeholder="Optional context" {...field} value={field.value ?? ""} data-testid="input-cf-notes" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                  <DialogFooter>
                    <Button type="submit" disabled={submitting} data-testid="button-submit-custom-factor">
                      {submitting ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Saving…
                        </>
                      ) : (
                        "Add factor"
                      )}
                    </Button>
                  </DialogFooter>
                </form>
              </Form>
            </DialogContent>
          </Dialog>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search factors..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); resetPage(); }}
            className="pl-9"
            data-testid="input-search-ef"
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          <Select value={scopeFilter} onValueChange={(v) => { setScopeFilter(v); resetPage(); }}>
            <SelectTrigger className="w-36" data-testid="select-scope-filter">
              <SelectValue placeholder="All Scopes" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Scopes</SelectItem>
              <SelectItem value="1">Scope 1</SelectItem>
              <SelectItem value="2">Scope 2</SelectItem>
              <SelectItem value="3">Scope 3</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sourceFilter} onValueChange={(v) => { setSourceFilter(v); resetPage(); }}>
            <SelectTrigger className="w-40" data-testid="select-source-filter">
              <SelectValue placeholder="All Sources" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Sources</SelectItem>
              {sources.map((s) => (
                <SelectItem key={s} value={s}>{s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={categoryFilter} onValueChange={(v) => { setCategoryFilter(v); resetPage(); }}>
            <SelectTrigger className="w-44" data-testid="select-category-filter">
              <SelectValue placeholder="All Categories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {categories.map((c) => (
                <SelectItem key={c} value={c}>{c}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={regionFilter} onValueChange={(v) => { setRegionFilter(v); resetPage(); }}>
            <SelectTrigger className="w-40" data-testid="select-region-filter">
              <SelectValue placeholder="All Regions" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Regions</SelectItem>
              {regions.map((r) => (
                <SelectItem key={r} value={r}>{r}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Database className="h-4 w-4" />
              {filtered?.length || 0} factors
            </CardTitle>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-xs">
                <Globe className="h-3 w-3 mr-1" /> {regions.length} regions
              </Badge>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-4 space-y-3">
              {[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-10 w-full" />)}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Scope</TableHead>
                    <TableHead className="hidden sm:table-cell">Category</TableHead>
                    <TableHead>Activity Type</TableHead>
                    <TableHead className="text-right">CO2e Factor</TableHead>
                    <TableHead className="hidden sm:table-cell">Unit</TableHead>
                    <TableHead className="hidden md:table-cell">Region</TableHead>
                    <TableHead className="hidden sm:table-cell">Source</TableHead>
                    <TableHead className="hidden lg:table-cell">Year</TableHead>
                    <TableHead className="hidden lg:table-cell">Type</TableHead>
                    {canEdit && <TableHead className="w-10"></TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!paged?.length ? (
                    <TableRow>
                      <TableCell colSpan={canEdit ? 10 : 9} className="text-center py-8 text-muted-foreground">
                        No emission factors found
                      </TableCell>
                    </TableRow>
                  ) : (
                    paged.map((f) => (
                      <TableRow key={f.id} data-testid={`row-ef-${f.id}`}>
                        <TableCell>
                          <Badge variant="secondary" className="text-xs gap-1">
                            {scopeIcon(f.scope)} {f.scope}
                          </Badge>
                        </TableCell>
                        <TableCell className="hidden sm:table-cell text-sm">{f.category}</TableCell>
                        <TableCell className="text-sm font-medium max-w-[200px] truncate">
                          <span className="flex items-center gap-1.5">
                            {f.activityType}
                            {f.isCustom && (
                              <Badge variant="default" className="text-[10px] gap-0.5 shrink-0" data-testid={`badge-custom-${f.id}`}>
                                <Sparkles className="h-2.5 w-2.5" /> Custom
                              </Badge>
                            )}
                          </span>
                        </TableCell>
                        <TableCell className="text-right text-sm font-mono">
                          {f.co2eFactor.toFixed(4)}
                          {showUSUnits && (() => {
                            const unit = preferredActivityUnit(f.unit, "US");
                            if (unit === activityDenominator(f.unit)) return null;
                            try {
                              const value = f.co2eFactor * convertActivity(1, unit, f.unit);
                              return <p className="mt-1 text-xs text-muted-foreground">Equivalent: {Number(value.toPrecision(7))} kgCO2e/{unit}<br />Original: {f.co2eFactor} {f.unit}</p>;
                            } catch { return <p className="text-xs text-muted-foreground">No supported US equivalent; use the published unit.</p>; }
                          })()}
                        </TableCell>
                        <TableCell className="hidden sm:table-cell text-sm text-muted-foreground">{f.unit}</TableCell>
                        <TableCell className="hidden md:table-cell text-sm">{f.region}</TableCell>
                        <TableCell className="hidden sm:table-cell">
                          <Badge variant="outline" className="text-xs">{f.source}</Badge>
                        </TableCell>
                        <TableCell className="hidden lg:table-cell text-sm text-muted-foreground">{f.sourceYear || "-"}</TableCell>
                        <TableCell className="hidden lg:table-cell">
                          {f.isMarketBased && <Badge variant="secondary" className="text-xs">Market</Badge>}
                          {f.isLocationBased && <Badge variant="secondary" className="text-xs">Location</Badge>}
                        </TableCell>
                        {canEdit && (
                          <TableCell>
                            {f.isCustom && (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                onClick={() => setDeleteTarget(f)}
                                data-testid={`button-delete-ef-${f.id}`}
                                title="Delete custom factor"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground" data-testid="text-page-info">
            Showing {((page - 1) * PAGE_SIZE) + 1}-{Math.min(page * PAGE_SIZE, filtered?.length || 0)} of {filtered?.length || 0} factors
          </p>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page === 1}
              data-testid="button-prev-page"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-sm px-3" data-testid="text-page-number">
              Page {page} of {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              data-testid="button-next-page"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      <Card>
        <CardContent className="p-4 space-y-3" data-testid="section-data-attribution">
          <h3 className="text-sm font-semibold">Data Sources & Licensing</h3>
          <div className="text-xs text-muted-foreground space-y-2">
            <p>
              <span className="font-medium">Open CEDA 2025</span> spend-based emission factors are provided by the
              Comprehensive Environmental Data Archive and are licensed under the{" "}
              <a
                href="https://creativecommons.org/licenses/by-sa/4.0/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover-elevate inline"
                data-testid="link-cc-license"
              >
                Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)
              </a>{" "}
              license. Changes made: original factors denominated in kgCO2e per 1,000 JPY were converted to
              kgCO2e per USD using 2024 exchange rates; a subset of 120 key industry sectors across 15
              countries was selected from the full dataset of 400 sectors across 172 countries.
              Any redistribution of this derived data must be shared under the same CC BY-SA 4.0 license.
            </p>
            <p>
              <span className="font-medium">DEFRA 2025</span> UK Government GHG Conversion Factors are published by
              the UK Department for Energy Security and Net Zero under the{" "}
              <a
                href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover-elevate inline"
              >
                Open Government Licence v3.0
              </a>.
            </p>
            <p>
              Additional factors sourced from <span className="font-medium">IPCC</span> Assessment Reports,{" "}
              <span className="font-medium">EPA</span> Emission Factors Hub,{" "}
              <span className="font-medium">IEA</span> CO2 Emissions from Fuel Combustion, and national
              government publications. See individual factor entries for specific source attribution.
            </p>
          </div>
        </CardContent>
      </Card>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete custom factor?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove "{deleteTarget?.activityType}" from your organization's
              factor library. Existing entries that already used it keep their calculated values.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-ef">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirmDelete();
              }}
              disabled={deleting}
              data-testid="button-confirm-delete-ef"
            >
              {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
