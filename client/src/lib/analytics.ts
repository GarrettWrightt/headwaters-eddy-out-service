import posthog from "posthog-js";

const POSTHOG_KEY = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
const POSTHOG_HOST = (import.meta.env.VITE_POSTHOG_HOST as string | undefined) ?? "https://us.i.posthog.com";

const OPT_OUT_STORAGE_KEY = "headwaters.analytics.optOut";
const CONSENT_CHANGE_EVENT = "headwaters:analytics-consent-changed";

export type AnalyticsConsent = "unknown" | "accepted" | "rejected";

let initialized = false;

function readConsentFromStorage(): AnalyticsConsent {
  if (typeof window === "undefined") return "unknown";
  try {
    const value = window.localStorage.getItem(OPT_OUT_STORAGE_KEY);
    if (value === "true") return "rejected";
    if (value === "false") return "accepted";
    return "unknown";
  } catch {
    return "unknown";
  }
}

function writeConsentToStorage(consent: "accepted" | "rejected"): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(OPT_OUT_STORAGE_KEY, consent === "rejected" ? "true" : "false");
  } catch {
    // ignore storage failures (private mode etc.)
  }
}

function notifyConsentChanged(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(CONSENT_CHANGE_EVENT));
  } catch {
    // ignore
  }
}

export function getAnalyticsConsent(): AnalyticsConsent {
  return readConsentFromStorage();
}

export function subscribeToAnalyticsConsent(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CONSENT_CHANGE_EVENT, listener);
  return () => window.removeEventListener(CONSENT_CHANGE_EVENT, listener);
}

function isCapturingAllowed(): boolean {
  return readConsentFromStorage() === "accepted";
}

export function isAnalyticsOptedOut(): boolean {
  // Until the user has explicitly accepted, we treat analytics as opted-out
  // so no events are captured.
  return readConsentFromStorage() !== "accepted";
}

export function setAnalyticsConsent(consent: "accepted" | "rejected"): void {
  writeConsentToStorage(consent);
  if (consent === "accepted") {
    // Initialize PostHog now if it hasn't been yet (deferred until consent).
    initAnalytics();
    if (POSTHOG_KEY && initialized) {
      posthog.opt_in_capturing();
    }
  } else {
    if (POSTHOG_KEY && initialized) {
      posthog.opt_out_capturing();
    }
  }
  notifyConsentChanged();
}

export function setAnalyticsOptOut(optedOut: boolean): void {
  setAnalyticsConsent(optedOut ? "rejected" : "accepted");
}

export function initAnalytics(): void {
  if (!POSTHOG_KEY || initialized) return;
  // Only initialize PostHog after the user has explicitly consented.
  // For first-time visitors and users who rejected, PostHog stays completely
  // uninitialised so no SDK code runs until consent is granted.
  if (readConsentFromStorage() !== "accepted") return;
  posthog.init(POSTHOG_KEY, {
    api_host: POSTHOG_HOST,
    person_profiles: "identified_only",
    capture_pageview: false,
    capture_pageleave: true,
    autocapture: false,
    persistence: "memory",
  });
  initialized = true;
}

async function hashUserId(userId: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(userId);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

export async function identifyAnalyticsUser(userId: string, userType: string): Promise<void> {
  if (!POSTHOG_KEY || !initialized) return;
  if (!isCapturingAllowed()) return;
  const anonymousId = await hashUserId(userId);
  posthog.identify(anonymousId, { user_type: userType });
}

export function resetAnalyticsUser(): void {
  if (!POSTHOG_KEY || !initialized) return;
  posthog.reset();
}

export function trackPageView(path: string): void {
  if (!POSTHOG_KEY || !initialized) return;
  if (!isCapturingAllowed()) return;
  posthog.capture("$pageview", { $current_url: window.location.origin + path });
}

export function trackEvent(event: string, properties?: Record<string, unknown>): void {
  if (!POSTHOG_KEY || !initialized) return;
  if (!isCapturingAllowed()) return;
  posthog.capture(event, properties);
}
