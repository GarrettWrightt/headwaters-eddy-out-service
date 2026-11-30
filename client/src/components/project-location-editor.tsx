import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { MapPin, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { ProjectLocationFields } from "@/components/project-location-fields";
import { describeLocation, type ProjectLocation } from "@shared/locations";
import type { Project } from "@shared/schema";

/** Shows a project's location and lets editors change it. Saved factors on existing entries never change. */
export function ProjectLocationEditor({ project, canEdit }: { project: Project; canEdit: boolean }) {
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const saved: ProjectLocation = { country: project.country, stateProvince: project.stateProvince, gridSubregion: project.gridSubregion };
  const [draft, setDraft] = useState<ProjectLocation>(saved);
  useEffect(() => { if (!editing) setDraft(saved); }, [editing, project.country, project.stateProvince, project.gridSubregion]);

  const save = useMutation({
    mutationFn: async () => (await apiRequest("PATCH", `/api/projects/${project.id}`, {
      country: draft.country || null, stateProvince: draft.stateProvince || null, gridSubregion: draft.gridSubregion || null,
    })).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
      queryClient.invalidateQueries({ queryKey: ["/api/projects", project.id] });
      setEditing(false);
      toast({ title: "Location saved", description: "New entries pick factors for this location. Existing entries keep the factor they were saved with." });
    },
    onError: (err: Error) => toast({ title: "Could not save location", description: err.message, variant: "destructive" }),
  });

  const label = describeLocation(saved);
  if (!editing) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="project-location">
        <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
        {label
          ? <span><span className="font-medium">{label}</span><span className="text-muted-foreground">: factors are matched to this location</span></span>
          : <span className="text-muted-foreground italic">No location set. Add one so Headwaters can pick location-specific factors.</span>}
        {canEdit && (
          <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 px-2" onClick={() => setEditing(true)} data-testid="button-edit-location">
            <Pencil className="h-3 w-3" /> {label ? "Change" : "Set location"}
          </Button>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-3 rounded-md border p-3" data-testid="project-location-editing">
      <ProjectLocationFields value={draft} onChange={setDraft} compact />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
        <Button type="button" size="sm" disabled={save.isPending} onClick={() => save.mutate()} data-testid="button-save-location">
          {save.isPending ? "Saving…" : "Save location"}
        </Button>
      </div>
    </div>
  );
}
