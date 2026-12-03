import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Fuel, Clock, Radio } from "lucide-react";
import type { TelemetryMeterReading } from "@shared/schema";

export default function TelemetryReadingsPanel({ projectId }: { projectId: string }) {
  const { data: readings } = useQuery<TelemetryMeterReading[]>({
    queryKey: ["/api/projects", projectId, "telemetry-readings"],
  });

  if (!readings || readings.length === 0) return null;

  const fuelReadings = readings.filter((r) => r.purpose === "fuel");
  const utilizationReadings = readings.filter((r) => r.purpose === "utilization");

  return (
    <Card className="mb-6" data-testid="card-telemetry-readings">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Radio className="h-4 w-4 text-primary" />
          Telemetry meter readings
        </CardTitle>
        <p className="text-xs text-muted-foreground mt-1">
          Latest readings from imported IoT telemetry feeds. Fuel meters drive Scope 1 emission entries;
          engine-hours meters are tracked for utilization only.
        </p>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <div className="flex items-center gap-1.5 text-sm font-medium mb-2">
              <Fuel className="h-3.5 w-3.5" /> Fuel meters ({fuelReadings.length})
            </div>
            <div className="space-y-1.5">
              {fuelReadings.length === 0 && <p className="text-xs text-muted-foreground">None yet.</p>}
              {fuelReadings.map((r) => (
                <div key={r.id} className="text-xs flex items-center justify-between rounded-md border bg-muted/20 px-2.5 py-1.5" data-testid={`row-fuel-reading-${r.sensorId}`}>
                  <span className="truncate mr-2">{r.deviceName} — {r.sensorName}</span>
                  <span className="tabular-nums text-muted-foreground shrink-0">{r.lastValue.toFixed(1)} {r.unit}</span>
                </div>
              ))}
            </div>
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-sm font-medium mb-2">
              <Clock className="h-3.5 w-3.5" /> Engine hours ({utilizationReadings.length})
            </div>
            <div className="space-y-1.5">
              {utilizationReadings.length === 0 && <p className="text-xs text-muted-foreground">None yet.</p>}
              {utilizationReadings.map((r) => (
                <div key={r.id} className="text-xs flex items-center justify-between rounded-md border bg-muted/20 px-2.5 py-1.5" data-testid={`row-utilization-reading-${r.sensorId}`}>
                  <span className="truncate mr-2">{r.deviceName} — {r.sensorName}</span>
                  <span className="tabular-nums text-muted-foreground shrink-0">{r.lastValue.toFixed(1)} {r.unit}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
