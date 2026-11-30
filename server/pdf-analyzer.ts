import Anthropic from "@anthropic-ai/sdk";

function getClient() {
  return new Anthropic({
    apiKey: process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY,
    baseURL: process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL,
  });
}

export interface ExtractedEntry {
  description: string;
  scope: 1 | 2 | 3;
  scopeCategory: string;
  activityData: number;
  activityUnit: string;
  totalCo2e?: number;
  customEmissionFactor?: number;
  customFactorSource?: string;
  dataQuality: "measured" | "calculated" | "estimated";
  evidenceReference?: string;
  notes?: string;
  confidence: "high" | "medium" | "low";
  extractedFrom: string;
}

const SYSTEM_PROMPT = `You are an expert GHG carbon accountant who extracts emission-relevant activity data from business documents.

EXTRACTION RULES:
- Electricity (kWh/MWh) → scope 2, purchased_electricity
- Natural gas (therms/CCF/MCF/m³) → scope 1, stationary_combustion
- Heating oil, propane, diesel (stationary) → scope 1, stationary_combustion
- Fleet/company vehicles fuel (litres/gallons petrol/diesel) → scope 1, mobile_combustion
- Vehicle mileage (km/miles) → scope 1, mobile_combustion
- Business flights → scope 3, cat6_business_travel
- Waste/landfill (tonnes/kg) → scope 3, cat5_waste
- Freight/shipping → scope 3, cat4_upstream_transport
- Employee commuting → scope 3, cat7_employee_commuting
- Refrigerants/F-gas → scope 1, fugitive_emissions

SCOPE CATEGORIES (use exactly one of these keys):
Scope 1: stationary_combustion, mobile_combustion, fugitive_emissions, process_emissions
Scope 2: purchased_electricity, purchased_heat_steam
Scope 3: cat1_purchased_goods, cat2_capital_goods, cat3_energy_related, cat4_upstream_transport, cat5_waste, cat6_business_travel, cat7_employee_commuting, cat8_upstream_leased, cat9_downstream_transport, cat10_processing_sold, cat11_use_sold_products, cat12_end_of_life, cat13_downstream_leased, cat14_franchises, cat15_investments

DATA QUALITY: "measured" if from a meter read or invoice, "calculated" if derived, "estimated" if approximate.
CONFIDENCE: "high" if amount and unit clearly visible, "medium" if reconstructed from context, "low" if uncertain.

For utility bills with both electricity and gas, create a SEPARATE entry for each utility type.
Use meter reads or consumption totals (not averages) as the activityData.
Use billing period dates and account numbers as the evidenceReference.

Respond ONLY with a JSON object: { "entries": [ ... ] }
Each entry must have: description, scope (integer 1/2/3), scopeCategory, activityData (number), activityUnit, dataQuality, confidence, extractedFrom (brief quote of the key figures found).
Optional: totalCo2e (kgCO2e), customEmissionFactor, customFactorSource, evidenceReference, notes.`;

export async function analyzePDFBuffer(pdfBuffer: Buffer, fileName: string): Promise<ExtractedEntry[]> {
  const client = getClient();

  const base64pdf = pdfBuffer.toString("base64");

  const response = await client.messages.create({
    model: "claude-sonnet-4-5",
    max_tokens: 4096,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "document" as any,
            source: {
              type: "base64",
              media_type: "application/pdf",
              data: base64pdf,
            },
          } as any,
          {
            type: "text",
            text: `Document filename: "${fileName}"\n\nExtract all emission-relevant activity data from this document. For utility bills, create a separate entry for each utility type (electricity, gas, etc.). Focus on actual consumption quantities (kWh, therms, gallons, etc.), not dollar amounts.`,
          },
        ],
      },
    ],
  });

  return parseClaudeResponse(response);
}

// Fallback: text-based analysis when we have extracted text
export async function analyzePDFText(pdfText: string, fileName: string): Promise<ExtractedEntry[]> {
  const client = getClient();

  const truncatedText = pdfText.substring(0, 16000);

  const response = await client.messages.create({
    model: "claude-sonnet-4-5",
    max_tokens: 4096,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: `Document filename: "${fileName}"

Note: The following text was extracted from a PDF and may be garbled due to multi-column layout. Reconstruct the emission-relevant data as best you can by looking for recognizable quantities and units (kWh, therms, gallons, km, etc.).

---
${truncatedText}
---`,
      },
    ],
  });

  return parseClaudeResponse(response);
}

function parseClaudeResponse(response: Anthropic.Message): ExtractedEntry[] {
  const content = response.content[0];
  if (content.type !== "text") return [];

  const raw = content.text.trim();
  const jsonStr = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");

  try {
    const parsed = JSON.parse(jsonStr);
    const entries: any[] = Array.isArray(parsed) ? parsed : (parsed.entries ?? parsed.data ?? []);
    return entries.map((e: any) => ({
      description: String(e.description ?? "Unnamed activity"),
      scope: (Number(e.scope) || 1) as 1 | 2 | 3,
      scopeCategory: String(e.scopeCategory ?? "stationary_combustion"),
      activityData: Number(e.activityData ?? 0),
      activityUnit: String(e.activityUnit ?? "units"),
      totalCo2e: e.totalCo2e != null ? Number(e.totalCo2e) : undefined,
      customEmissionFactor: e.customEmissionFactor != null ? Number(e.customEmissionFactor) : undefined,
      customFactorSource: e.customFactorSource ? String(e.customFactorSource) : undefined,
      dataQuality: (["measured", "calculated", "estimated"].includes(e.dataQuality) ? e.dataQuality : "measured") as "measured" | "calculated" | "estimated",
      evidenceReference: e.evidenceReference ? String(e.evidenceReference) : undefined,
      notes: e.notes ? String(e.notes) : undefined,
      confidence: (["high", "medium", "low"].includes(e.confidence) ? e.confidence : "medium") as "high" | "medium" | "low",
      extractedFrom: String(e.extractedFrom ?? ""),
    }));
  } catch (err) {
    console.error("[PDF Analyzer] Failed to parse Claude response:", err);
    console.error("[PDF Analyzer] Raw response:", raw.substring(0, 500));
    return [];
  }
}
