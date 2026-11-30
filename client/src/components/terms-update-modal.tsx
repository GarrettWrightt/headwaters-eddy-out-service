import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { CURRENT_TERMS_VERSION } from "@shared/schema";
import { ScrollText } from "lucide-react";

export function TermsUpdateModal() {
  const { user } = useAuth();
  const [agreed, setAgreed] = useState(false);

  const acceptMutation = useMutation({
    mutationFn: () => apiRequest("PATCH", "/api/auth/accept-terms"),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] });
    },
  });

  const needsReAcceptance =
    user && user.termsVersion !== CURRENT_TERMS_VERSION;

  if (!needsReAcceptance) return null;

  return (
    <Dialog open>
      <DialogContent
        className="sm:max-w-md"
        data-testid="dialog-terms-update"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <div className="mx-auto mb-3 h-12 w-12 rounded-xl bg-primary flex items-center justify-center">
            <ScrollText className="h-6 w-6 text-primary-foreground" />
          </div>
          <DialogTitle className="text-center text-xl" data-testid="text-terms-title">
            Updated Terms of Service
          </DialogTitle>
          <DialogDescription className="text-center" data-testid="text-terms-description">
            We've updated our Terms of Service (version {CURRENT_TERMS_VERSION}). Please review and
            re-accept the terms to continue using Headwaters.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-md border bg-muted/40 p-4 text-sm text-muted-foreground max-h-48 overflow-y-auto space-y-2" data-testid="text-terms-summary">
          <p>
            <strong className="text-foreground">What changed:</strong> We updated our data
            retention policy, clarified how emission data is stored and processed, and expanded
            our description of third-party integrations.
          </p>
          <p>
            You can read the full{" "}
            <a
              href="/terms"
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-primary hover:text-primary/80"
              data-testid="link-terms-full"
            >
              Terms of Service
            </a>{" "}
            at any time.
          </p>
        </div>

        <div className="flex items-start gap-3 pt-1" data-testid="terms-agreement-row">
          <Checkbox
            id="terms-agree"
            checked={agreed}
            onCheckedChange={(checked) => setAgreed(checked === true)}
            data-testid="checkbox-terms-agree"
          />
          <Label htmlFor="terms-agree" className="text-sm leading-snug cursor-pointer">
            I have read and agree to the updated{" "}
            <a
              href="/terms"
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-primary hover:text-primary/80"
            >
              Terms of Service
            </a>
            .
          </Label>
        </div>

        <DialogFooter>
          <Button
            className="w-full"
            disabled={!agreed || acceptMutation.isPending}
            onClick={() => acceptMutation.mutate()}
            data-testid="button-terms-accept"
          >
            {acceptMutation.isPending ? "Saving…" : "Accept & Continue"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
