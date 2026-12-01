import { useState, useRef, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { apiRequest } from "@/lib/queryClient";
import { MessageCircle, X, Send, Bot, User, Loader2, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

type ChatMessage = { role: "user" | "assistant"; content: string };

const SUGGESTIONS = [
  "What's the difference between Scope 1, 2 and 3?",
  "How do I add my first emission entry?",
  "What is CO2e?",
  "How do I set a reduction target?",
];

const GREETING: ChatMessage = {
  role: "assistant",
  content:
    "Hi! I'm Stream, your carbon accounting assistant. Ask me anything about greenhouse gas accounting or how to use Headwaters.",
};

export const OPEN_ASSISTANT = "headwaters:open-assistant";

export function openAssistant(prefill?: string) {
  window.dispatchEvent(new CustomEvent(OPEN_ASSISTANT, { detail: prefill }));
}

export function AssistantWidget() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([GREETING]);
  const [pending, setPending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, pending, scrollToBottom]);

  const send = useCallback(
    async (text: string) => {
      const content = text.trim();
      if (!content || pending) return;
      const next = [...messages, { role: "user" as const, content }];
      setMessages(next);
      setInput("");
      setPending(true);
      try {
        const res = await apiRequest("POST", "/api/assistant/chat", {
          messages: next.filter((m) => m !== GREETING).slice(-20),
        });
        const data = await res.json();
        setMessages((prev) => [...prev, { role: "assistant", content: data.reply }]);
      } catch (err: any) {
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content:
              "Sorry, I'm having trouble responding right now. Please try again in a moment.",
          },
        ]);
      } finally {
        setPending(false);
      }
    },
    [messages, pending],
  );

  useEffect(() => {
    const handler = (e: Event) => {
      setOpen(true);
      const prefill = (e as CustomEvent).detail as string | undefined;
      if (prefill) {
        setTimeout(() => send(prefill), 100);
      }
    };
    window.addEventListener(OPEN_ASSISTANT, handler);
    return () => window.removeEventListener(OPEN_ASSISTANT, handler);
  }, [send]);

  return (
    <>
      {!open && (
        // The wrapper carries `fixed`: the elevate hover styles force buttons to position: relative.
        <div className="fixed bottom-5 right-5 z-50">
          <Button
            onClick={() => setOpen(true)}
            className="h-14 w-14 rounded-full shadow-lg"
            size="icon"
            data-testid="button-open-assistant"
            title="Ask the assistant"
            aria-label="Ask the assistant"
          >
            <MessageCircle className="h-6 w-6" />
          </Button>
        </div>
      )}

      {open && (
        <Card
          className="fixed bottom-5 right-5 z-50 flex flex-col w-[min(380px,calc(100vw-2.5rem))] h-[min(560px,calc(100vh-2.5rem))] shadow-2xl overflow-hidden"
          data-testid="panel-assistant"
        >
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b bg-primary text-primary-foreground">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-foreground/15">
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="leading-tight">
                <p className="text-sm font-semibold">Stream Assistant</p>
                <p className="text-[11px] opacity-80">Carbon accounting help</p>
              </div>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-primary-foreground hover:bg-primary-foreground/15"
              onClick={() => setOpen(false)}
              data-testid="button-close-assistant"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          <ScrollArea className="flex-1">
            <div className="p-4 space-y-4">
              {messages.map((m, i) => (
                <div
                  key={i}
                  className={cn("flex gap-2", m.role === "user" ? "justify-end" : "justify-start")}
                  data-testid={`message-${m.role}-${i}`}
                >
                  {m.role === "assistant" && (
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <Bot className="h-4 w-4" />
                    </div>
                  )}
                  <div
                    className={cn(
                      "rounded-2xl px-3 py-2 text-sm max-w-[78%] whitespace-pre-wrap leading-relaxed",
                      m.role === "user"
                        ? "bg-primary text-primary-foreground rounded-br-sm"
                        : "bg-muted rounded-bl-sm",
                    )}
                  >
                    {m.content}
                  </div>
                  {m.role === "user" && (
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted">
                      <User className="h-4 w-4" />
                    </div>
                  )}
                </div>
              ))}

              {messages.length === 1 && (
                <div className="space-y-2 pt-2">
                  <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">
                    Try asking
                  </p>
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      onClick={() => send(s)}
                      className="block w-full text-left text-sm rounded-lg border px-3 py-2 hover-elevate"
                      data-testid={`suggestion-${s.slice(0, 12)}`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}

              {pending && (
                <div className="flex gap-2 justify-start">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <Bot className="h-4 w-4" />
                  </div>
                  <div className="rounded-2xl rounded-bl-sm bg-muted px-3 py-2 text-sm">
                    <Loader2 className="h-4 w-4 animate-spin" />
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          </ScrollArea>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
            className="flex items-center gap-2 border-t p-3"
          >
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about carbon accounting…"
              disabled={pending}
              data-testid="input-assistant-message"
            />
            <Button
              type="submit"
              size="icon"
              disabled={pending || !input.trim()}
              data-testid="button-send-assistant"
            >
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </Card>
      )}
    </>
  );
}
