import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MapPin } from "lucide-react";
import {
  COUNTRIES, EGRID_SUBREGIONS, subdivisionsFor, subregionOptions, effectiveSubregion, type ProjectLocation,
} from "@shared/locations";

const NONE = "__none__";

// Countries with first-class factor coverage, pinned to the top of the list so
// most users don't scroll. The United States comes first.
const PINNED_COUNTRIES = ["US", "CA", "GB"];
const pinnedCountries = PINNED_COUNTRIES
  .map((code) => COUNTRIES.find((c) => c.iso2 === code))
  .filter((c): c is (typeof COUNTRIES)[number] => Boolean(c));
const otherCountries = COUNTRIES.filter((c) => !PINNED_COUNTRIES.includes(c.iso2));

interface Props {
  value: ProjectLocation;
  onChange: (next: ProjectLocation) => void;
  /** When set, hidden inputs carry the values in a native form submit. */
  namePrefix?: string;
  compact?: boolean;
}

/**
 * Country, state/province and (US) eGRID subregion. These drive automatic
 * emission factor selection: a US state picks its eGRID grid factor, a Canadian
 * province its provincial grid factor, any other country its national factor.
 */
export function ProjectLocationFields({ value, onChange, namePrefix, compact }: Props) {
  const country = (value.country || "").toUpperCase();
  const subdivisions = subdivisionsFor(country);
  const subregions = subregionOptions(value.stateProvince);
  const grid = effectiveSubregion(value);
  const subLabel = country === "CA" ? "Province / territory" : "State";

  return (
    <div className="space-y-3" data-testid="project-location-fields">
      {namePrefix !== undefined && (
        <>
          <input type="hidden" name={`${namePrefix}country`} value={value.country || ""} />
          <input type="hidden" name={`${namePrefix}stateProvince`} value={value.stateProvince || ""} />
          <input type="hidden" name={`${namePrefix}gridSubregion`} value={value.gridSubregion || ""} />
        </>
      )}
      <div className={compact ? "grid gap-3 sm:grid-cols-2" : "space-y-3"}>
        <div className="space-y-1.5">
          <Label className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 text-muted-foreground" /> Country
          </Label>
          <Select
            value={country || NONE}
            onValueChange={(v) => onChange({ country: v === NONE ? null : v, stateProvince: null, gridSubregion: null })}
          >
            <SelectTrigger data-testid="select-project-country"><SelectValue placeholder="Select country…" /></SelectTrigger>
            <SelectContent className="max-h-72">
              <SelectItem value={NONE}>Not set</SelectItem>
              {pinnedCountries.map((c) => <SelectItem key={c.iso2} value={c.iso2}>{c.name}</SelectItem>)}
              <SelectSeparator />
              {otherCountries.map((c) => <SelectItem key={c.iso2} value={c.iso2}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        {subdivisions.length > 0 && (
          <div className="space-y-1.5">
            <Label>{subLabel}</Label>
            <Select
              value={(value.stateProvince || "").toUpperCase() || NONE}
              onValueChange={(v) => onChange({ ...value, stateProvince: v === NONE ? null : v, gridSubregion: null })}
            >
              <SelectTrigger data-testid="select-project-state"><SelectValue placeholder={`Select ${subLabel.toLowerCase()}…`} /></SelectTrigger>
              <SelectContent className="max-h-72">
                <SelectItem value={NONE}>Not set ({country === "US" ? "US average" : "national"} factors)</SelectItem>
                {subdivisions.map((s) => <SelectItem key={s.code} value={s.code}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {country === "US" && subregions.length > 1 && (
        <div className="space-y-1.5">
          <Label>eGRID subregion</Label>
          <Select
            value={(value.gridSubregion || "").toUpperCase() || subregions[0]}
            onValueChange={(v) => onChange({ ...value, gridSubregion: v })}
          >
            <SelectTrigger data-testid="select-project-subregion"><SelectValue /></SelectTrigger>
            <SelectContent>
              {subregions.map((code, i) => (
                <SelectItem key={code} value={code}>{code}: {EGRID_SUBREGIONS[code]}{i === 0 ? " (most of the state)" : ""}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            This state spans more than one power grid region. Check the site's ZIP code in{" "}
            <a className="underline" href="https://www.epa.gov/egrid/power-profiler" target="_blank" rel="noreferrer">EPA Power Profiler</a>{" "}
            and pick its subregion.
          </p>
        </div>
      )}

      <p className="text-xs text-muted-foreground" data-testid="text-location-factor-hint">
        {!country
          ? "Set a location and Headwaters picks matching emission factors automatically."
          : country === "US" && grid.code
            ? `Electricity uses the eGRID ${grid.code} (${EGRID_SUBREGIONS[grid.code]}) factor; fuels and travel use US factors.`
            : country === "US"
              ? "Pick a state to use its power grid factor. Without one, electricity uses the US average."
              : country === "CA" && value.stateProvince
                ? "Electricity and natural gas use this province's factors; other fuels use Canadian factors."
                : country === "CA"
                  ? "Pick a province to use its grid factor. Without one, electricity uses the Canadian average."
                  : country === "GB"
                    ? "Uses UK government (DESNZ) factors."
                    : "Electricity uses this country's grid average. Fuels, travel and spend use the closest available factors (UK or US); review them."}
      </p>
    </div>
  );
}
