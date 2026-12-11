/**
 * Download a server-generated file (PDF, CSV, DOCX) the authenticated way.
 *
 * A plain `<a download href="/api/...">` saves whatever bytes come back, so a
 * failed request (an expired session, a server error) is saved as a file with
 * the right name but the wrong contents — a ".pdf" that is really a JSON error
 * and won't open. This fetches first, checks the response, and only saves on
 * success; on failure it throws a readable message the caller can show.
 */
export async function downloadFile(url: string, filename: string, init?: RequestInit): Promise<void> {
  const res = await fetch(url, { credentials: "include", ...init });
  if (!res.ok) {
    let message = `Download failed (${res.status}).`;
    try {
      const body = await res.clone().json();
      if (body?.message) message = body.message;
    } catch {
      if (res.status === 401 || res.status === 403) message = "Your session may have expired. Sign in again and retry.";
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Shape the server's /api/checklist.pdf endpoint accepts. */
export interface ChecklistPdfPayload {
  title: string;
  subtitle?: string;
  intro?: string;
  brand?: { name?: string; color?: string };
  sections: Array<{
    heading: string;
    items: Array<{ title: string; badges?: string[]; why?: string; what?: string[]; where?: string[] }>;
  }>;
}

/** Build a data-collection checklist PDF server-side and save it. Throws a
 * readable message on failure so callers can show a toast. */
export async function downloadChecklistPdf(payload: ChecklistPdfPayload, filename: string): Promise<void> {
  await downloadFile("/api/checklist.pdf", filename, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}
