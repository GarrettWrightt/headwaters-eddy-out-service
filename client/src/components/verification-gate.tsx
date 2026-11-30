import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ShieldCheck, Upload, CheckCircle2, ArrowLeft, Loader2 } from "lucide-react";

interface VerificationGateProps {
  entryCount: number;
  onVerified: (supportingFile: File | null) => void;
  onBack?: () => void;
  isPending?: boolean;
}

const ACCEPTED_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
];

export function VerificationGate({
  entryCount,
  onVerified,
  onBack,
  isPending,
}: VerificationGateProps) {
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [reentered, setReentered] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [reentryError, setReentryError] = useState("");

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!ACCEPTED_TYPES.includes(f.type)) {
      setFileError("Please upload a PDF, image, Excel spreadsheet, or CSV.");
      return;
    }
    setFileError("");
    setFile(f);
  }

  function checkReentry() {
    if (reentered.trim() === "") {
      setReentryError("Re-enter the number of entries to confirm.");
      return;
    }
    if (reentered.trim() !== String(entryCount)) {
      setReentryError(
        `That doesn't match — you're submitting ${entryCount} ${entryCount === 1 ? "entry" : "entries"}.`,
      );
      setConfirmed(false);
      return;
    }
    setReentryError("");
    setConfirmed(true);
  }

  const canSubmit = Boolean(file) || confirmed;

  return (
    <Card data-testid="verification-gate">
      <CardHeader>
        <CardTitle className="text-lg flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-primary" />
          One last check
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          You're about to submit{" "}
          <span className="font-semibold text-foreground">{entryCount}</span>{" "}
          emission {entryCount === 1 ? "entry" : "entries"}. To finalise, either attach a
          supporting document <em>or</em> re-confirm the count.
        </p>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="rounded-lg border p-4 space-y-2">
          <div className="flex items-center gap-2">
            <Upload className="h-4 w-4 text-muted-foreground" />
            <p className="text-sm font-medium">Option A — Attach a supporting document</p>
          </div>
          <p className="text-xs text-muted-foreground">
            A utility bill, invoice, spreadsheet, or any source document for this data.
          </p>
          <Label htmlFor="vg-file" className="sr-only">
            Upload supporting document
          </Label>
          <input
            id="vg-file"
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.xlsx,.csv"
            onChange={handleFile}
            className="text-sm file:mr-2 file:rounded file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-xs file:font-medium cursor-pointer"
            data-testid="input-vg-file"
          />
          {fileError && <p className="text-xs text-destructive">{fileError}</p>}
          {file && (
            <p className="text-xs text-green-700 dark:text-green-400 flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" /> {file.name} attached
            </p>
          )}
        </div>

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t" />
          </div>
          <div className="relative flex justify-center">
            <span className="bg-card px-2 text-xs text-muted-foreground">or</span>
          </div>
        </div>

        <div className="rounded-lg border p-4 space-y-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-muted-foreground" />
            <p className="text-sm font-medium">Option B — Re-confirm the entry count</p>
          </div>
          <p className="text-xs text-muted-foreground">
            Type{" "}
            <span className="font-semibold text-foreground">{entryCount}</span> to confirm
            you're submitting {entryCount} {entryCount === 1 ? "entry" : "entries"}.
          </p>
          <div className="flex gap-2 max-w-xs">
            <Input
              type="number"
              min="0"
              value={reentered}
              placeholder={String(entryCount)}
              onChange={(e) => {
                setReentered(e.target.value);
                setConfirmed(false);
                setReentryError("");
              }}
              data-testid="input-vg-reentry"
            />
            <Button
              variant="outline"
              size="sm"
              onClick={checkReentry}
              data-testid="button-vg-verify"
            >
              Confirm
            </Button>
          </div>
          {reentryError && <p className="text-xs text-destructive">{reentryError}</p>}
          {confirmed && (
            <p className="text-xs text-green-700 dark:text-green-400 flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" /> Count confirmed
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-2">
          {onBack && (
            <Button variant="ghost" onClick={onBack} data-testid="button-vg-back">
              <ArrowLeft className="h-4 w-4 mr-1" /> Back
            </Button>
          )}
          <Button
            className="ml-auto"
            onClick={() => onVerified(file)}
            disabled={!canSubmit || isPending}
            data-testid="button-vg-submit"
          >
            {isPending ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Saving…
              </>
            ) : (
              <>
                Submit <CheckCircle2 className="h-4 w-4 ml-1" />
              </>
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
