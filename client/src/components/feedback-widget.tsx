import { useRef, useState, type FormEvent } from "react";
import { MessageSquareText, Send } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type FeedbackCategory = "bug" | "idea" | "general";

const CATEGORY_LABELS: Record<FeedbackCategory, string> = {
  bug: "Report a bug",
  idea: "Share an idea",
  general: "General feedback",
};

export function FeedbackWidget() {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<FeedbackCategory>("general");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [page, setPage] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const pendingRef = useRef(false);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      // Only share the pathname. Query strings and hashes may contain private tokens.
      setPage(window.location.pathname);
    }
    setOpen(nextOpen);
  };

  const submitFeedback = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pendingRef.current) return;

    const trimmedMessage = message.trim();
    const trimmedEmail = email.trim();
    if (!trimmedMessage || trimmedMessage.length > 5000) {
      setError("Add a message of 1–5,000 characters before sending.");
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("Enter a valid email address, or leave the email field blank.");
      return;
    }

    pendingRef.current = true;
    setPending(true);
    setError("");
    setSuccess("");
    try {
      await apiRequest("POST", "/api/feedback", {
        category,
        message: trimmedMessage,
        page,
        ...(trimmedEmail ? { email: trimmedEmail } : {}),
      });
      setMessage("");
      setEmail("");
      setCategory("general");
      setSuccess("Feedback sent. Thank you!");
    } catch (sendError) {
      setError(
        sendError instanceof Error
          ? sendError.message
          : "We couldn’t send your feedback. Please try again.",
      );
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  return (
    <>
      {/* Sits left of the assistant button so it never covers the sidebar footer or page content. */}
      <div className="fixed bottom-7 right-[5.5rem] z-40">
      <Button
        type="button"
        variant="outline"
        onClick={() => handleOpenChange(true)}
        className="h-10 rounded-full border-primary/20 bg-background/95 px-3 sm:px-4 shadow-soft-lg backdrop-blur-sm"
        aria-label="Send feedback"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="button-open-feedback"
      >
        <MessageSquareText className="h-4 w-4 text-primary" aria-hidden="true" />
        <span className="hidden sm:inline">Feedback</span>
      </Button>
      </div>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto border-border/80 bg-background p-5 shadow-soft-lg sm:max-w-lg sm:p-6">
          <DialogHeader className="pr-7 text-left">
            <DialogTitle className="font-display text-2xl">Help us improve Headwaters</DialogTitle>
            <DialogDescription className="leading-relaxed">
              A note from you helps us make the beta more useful for everyone.
            </DialogDescription>
          </DialogHeader>

          {success ? (
            <div className="space-y-4">
              <div
                className="rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-foreground"
                role="status"
                aria-live="polite"
              >
                <p className="font-medium text-primary">{success}</p>
                <p className="mt-1 text-muted-foreground">Thanks for taking the time to write in.</p>
              </div>
              <div className="flex justify-end">
                <Button type="button" onClick={() => setSuccess("")}>
                  Send another note
                </Button>
              </div>
            </div>
          ) : (
            <form className="space-y-4" onSubmit={submitFeedback} noValidate>
              <div className="space-y-1.5">
                <label htmlFor="feedback-category" className="text-sm font-medium">
                  What’s this about?
                </label>
                <select
                  id="feedback-category"
                  name="category"
                  value={category}
                  onChange={(event) => {
                    setCategory(event.target.value as FeedbackCategory);
                    setError("");
                  }}
                  disabled={pending}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {(Object.keys(CATEGORY_LABELS) as FeedbackCategory[]).map((value) => (
                    <option key={value} value={value}>
                      {CATEGORY_LABELS[value]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="feedback-message" className="text-sm font-medium">
                    Your feedback <span className="text-destructive">*</span>
                  </label>
                  <span className="text-xs tabular-nums text-muted-foreground" aria-live="off">
                    {message.length}/5,000
                  </span>
                </div>
                <textarea
                  id="feedback-message"
                  name="message"
                  required
                  maxLength={5000}
                  rows={5}
                  value={message}
                  onChange={(event) => {
                    setMessage(event.target.value);
                    setError("");
                  }}
                  disabled={pending}
                  placeholder="What happened, or what would make your work easier?"
                  aria-describedby="feedback-message-hint"
                  className="flex min-h-32 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm leading-relaxed placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                />
                <p id="feedback-message-hint" className="text-xs text-muted-foreground">
                  Please leave out sensitive client or account information.
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="feedback-email" className="text-sm font-medium">
                  Email for a reply <span className="font-normal text-muted-foreground">(optional)</span>
                </label>
                <Input
                  id="feedback-email"
                  name="reply-email"
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setError("");
                  }}
                  disabled={pending}
                  placeholder="you@example.com"
                />
              </div>

              <p className="rounded-md bg-muted/70 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                The page you’re on and any reply email you provide will be shared with the Headwaters
                product team. If you’re signed in, your account name and verified email are included
                so we can follow up.
                {page && (
                  <span className="mt-1 block">
                    Page: <span className="font-mono text-foreground">{page}</span>
                  </span>
                )}
              </p>

              {error && (
                <p className="text-sm text-destructive" role="alert" aria-live="polite">
                  {error}
                </p>
              )}

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleOpenChange(false)}
                  disabled={pending}
                >
                  Not now
                </Button>
                <Button
                  type="submit"
                  disabled={pending || !message.trim()}
                  className="min-w-32"
                  data-testid="button-send-feedback"
                >
                  {pending ? (
                    <>
                      <span
                        className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent"
                        aria-hidden="true"
                      />
                      Sending…
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" aria-hidden="true" />
                      Send feedback
                    </>
                  )}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
