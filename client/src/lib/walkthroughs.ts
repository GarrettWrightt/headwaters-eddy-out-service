import type { LucideIcon } from "lucide-react";
import {
  Footprints,
  Upload,
  FileText,
  FileCheck2,
  ShieldCheck,
  TrendingDown,
  Layers,
  Trophy,
  CalendarClock,
  Network,
  Users,
  BarChart3,
  Share2,
  Fuel,
  ClipboardList,
} from "lucide-react";

/**
 * The Guides system.
 *
 * Each deliverable the app can produce gets one plain-English walkthrough here:
 * what it is, who it is for, what to gather first, the steps in order, what you
 * end up with, and where the tool lives. Business users meet these instead of
 * being dropped into a project full of routes with no map. The pages in
 * guides.tsx and guide-detail.tsx render straight from this file, so adding a
 * new guide is adding one entry.
 */

export type Audience = "business" | "consultant" | "both";

export type GuideCategoryId =
  | "start"
  | "reports"
  | "plan"
  | "data"
  | "compliance"
  | "suppliers"
  | "consultant"
  | "advanced";

export interface GuideStep {
  title: string;
  body: string;
  tip?: string;
}

export interface GuideFaq {
  q: string;
  a: string;
}

/**
 * Where a guide's primary button sends you.
 *  - "link": a fixed destination that handles its own project selection.
 *  - "project": a tool that lives inside one project, so the page offers a
 *    project picker first and never dumps you on a dead end.
 */
export type GuideCta =
  | { kind: "link"; label: string; href: string }
  | {
      kind: "project";
      label: string;
      /** Build the destination once a project is chosen. */
      path: (projectId: string) => string;
      /** One line shown when no project exists yet. */
      noProjectHint?: string;
    };

export interface Guide {
  id: string;
  /** A plain-English action, e.g. "Measure your carbon footprint". */
  title: string;
  /** One supporting line under the title. */
  tagline: string;
  /** "In plain English" — the one sentence a newcomer needs. */
  plainEnglish: string;
  icon: LucideIcon;
  category: GuideCategoryId;
  audience: Audience;
  /** Rough time to a finished result, e.g. "About 20 minutes". */
  time: string;
  effort: "Easy" | "A bit of setup" | "Ongoing";
  /** Who tends to need this and when. */
  whoFor: string;
  /** What to have on hand before you start. */
  youllNeed: string[];
  steps: GuideStep[];
  /** The concrete thing you walk away with. */
  outcome: string;
  cta: GuideCta;
  faqs?: GuideFaq[];
  /** ids of related guides to suggest at the end. */
  related?: string[];
  /** Surfaced on the dashboard shortcut strip. */
  featured?: boolean;
}

export interface GuideCategory {
  id: GuideCategoryId;
  label: string;
  blurb: string;
}

/** Display order and friendly names for the hub's sections. */
export const GUIDE_CATEGORIES: GuideCategory[] = [
  { id: "start", label: "Start here", blurb: "The first thing to build. Everything else grows from it." },
  { id: "data", label: "Get your data in", blurb: "Faster ways to fill an inventory without typing every number." },
  { id: "reports", label: "Reports & disclosures", blurb: "Turn your numbers into something you can hand to someone." },
  { id: "plan", label: "Plan & improve", blurb: "See where you stand and decide what to cut first." },
  { id: "compliance", label: "Stay compliant", blurb: "Know what you owe a regulator, and when." },
  { id: "suppliers", label: "Work with suppliers", blurb: "Get real numbers from the companies you buy from." },
  { id: "consultant", label: "For consultants", blurb: "Run several companies from one place, each under your own brand." },
  { id: "advanced", label: "Advanced add-ons", blurb: "Optional extras once the basics are in place." },
];

export const WALKTHROUGHS: Guide[] = [
  // ─── Start here ────────────────────────────────────────────────────────────
  {
    id: "footprint",
    title: "Measure your carbon footprint",
    tagline: "Build your first greenhouse gas inventory, one question at a time.",
    plainEnglish:
      "A footprint is a tidy list of the emissions your business is responsible for over a year, added up into one number. This is the foundation every report and plan builds on.",
    icon: Footprints,
    category: "start",
    audience: "both",
    time: "20 to 40 minutes",
    effort: "Easy",
    whoFor:
      "Everyone starts here. If you have never measured emissions before, this is the front door.",
    youllNeed: [
      "A recent electricity bill (look for kWh used)",
      "Any gas, fuel or heating bills, if you have them",
      "A rough idea of business travel and the vehicles you run",
      "The country, and state or province, where you operate",
    ],
    steps: [
      {
        title: "Name the business or site you are measuring",
        body: "Open Guided Setup and give this inventory a name, like \"Head office 2024\". Pick the country and region so the right local emission factors get applied for you.",
        tip: "One inventory per site and year keeps things clean. You can add more later.",
      },
      {
        title: "Answer the Scope 1 questions (fuel you burn)",
        body: "These cover anything you burn directly: gas heating, a company van, refrigerant top-ups. Type in the amount from each bill. If something does not apply, skip it.",
      },
      {
        title: "Answer the Scope 2 questions (energy you buy)",
        body: "Mostly this is electricity. Enter the kWh from your bill and the tool matches your grid's factor. If you buy a renewable tariff, say so and it records both figures.",
      },
      {
        title: "Answer the Scope 3 questions (everything else)",
        body: "Business travel, commuting, waste, the goods you buy. You will not have perfect data here, and that is fine. Enter what you know and mark the rest as an estimate.",
        tip: "Start rough. You can replace an estimate with a real number any time without redoing the inventory.",
      },
      {
        title: "Review your total",
        body: "At the end you see your emissions split by scope. That single number is your footprint, ready to report, compare, or cut.",
      },
    ],
    outcome:
      "A complete first inventory split into Scope 1, 2 and 3, with every number traced to a published emission factor.",
    cta: { kind: "link", label: "Open Guided Setup", href: "/guided" },
    faqs: [
      {
        q: "What if I do not have all the bills?",
        a: "Enter what you have and mark the gaps as estimates. A footprint with honest estimates beats no footprint. Come back and firm up numbers as they arrive.",
      },
      {
        q: "How accurate does this need to be?",
        a: "For a first inventory, close is good enough. The app flags weak spots so you know what to improve next year.",
      },
    ],
    related: ["import-data", "ghg-report", "reduction-plan"],
    featured: true,
  },
  {
    id: "import-data",
    title: "Bring in data from bills and spreadsheets",
    tagline: "Upload a utility bill or a spreadsheet instead of typing every line.",
    plainEnglish:
      "Rather than entering numbers by hand, you upload a PDF bill or a spreadsheet and the app pulls the figures out and suggests entries for you to approve.",
    icon: Upload,
    category: "data",
    audience: "both",
    time: "10 to 20 minutes",
    effort: "Easy",
    whoFor:
      "Anyone with a stack of utility bills, or a spreadsheet of energy and travel data already pulled together.",
    youllNeed: [
      "A project to add the data to",
      "PDF bills or invoices, or a CSV/Excel file of activity data",
      "A couple of minutes to check what the app read before saving",
    ],
    steps: [
      {
        title: "Open Import Data and pick your file type",
        body: "Choose a PDF bill for automatic reading, or a spreadsheet (CSV or Excel) if you have one row per activity.",
      },
      {
        title: "Upload the file",
        body: "Drop in the bill or spreadsheet. The app reads it and finds the numbers that matter, like kWh, therms or litres.",
      },
      {
        title: "Check the suggested entries",
        body: "You see each entry the app wants to create, with its amount and scope. Fix anything that looks off. Nothing is saved until you say so.",
        tip: "For spreadsheets, the column matching is automatic but worth a glance. You can remap a column in one click.",
      },
      {
        title: "Save into your inventory",
        body: "Approve the entries and they join your project, each with the right emission factor already attached.",
      },
    ],
    outcome:
      "Your bills and spreadsheets turned into saved emission entries, without hand-typing every figure.",
    cta: { kind: "link", label: "Open Import Data", href: "/import" },
    faqs: [
      {
        q: "What if the app reads a number wrong?",
        a: "You review every entry before it saves, so you catch and fix it there. Nothing lands in your inventory without your approval.",
      },
      {
        q: "Which spreadsheet layout works best?",
        a: "One row per activity, with columns for what it is, how much, and the unit. The importer matches your columns automatically and shows you the mapping.",
      },
    ],
    related: ["footprint", "ghg-report"],
  },
  {
    id: "data-planner",
    title: "Plan your data collection",
    tagline: "Work out what to gather, and who to ask, before you start typing.",
    plainEnglish:
      "Before you measure, this builds you a shopping list: which activities apply to your business and where each number comes from. Collecting data becomes a checklist instead of a scramble.",
    icon: ClipboardList,
    category: "data",
    audience: "both",
    time: "10 to 15 minutes",
    effort: "Easy",
    whoFor:
      "You want to know exactly what to collect before you sit down to enter numbers.",
    youllNeed: [
      "A rough picture of what your business does",
      "A sense of who holds the energy, travel and purchasing records",
    ],
    steps: [
      {
        title: "Open the data collection planner",
        body: "Answer a few yes or no questions about your operations: do you heat with gas, run vehicles, buy a lot of goods.",
      },
      {
        title: "Get your tailored checklist",
        body: "Your answers turn into a list of exactly which data to find, and the planner drops everything that does not apply to you.",
        tip: "Hand the list to whoever holds each record, so you gather it all in one pass instead of ten emails.",
      },
      {
        title: "Carry it into your footprint",
        body: "Your answers pre-fill the footprint setup, so you only get asked about the activities that are actually yours.",
      },
    ],
    outcome:
      "A tailored checklist of the exact data to gather, and a footprint that skips every question that does not apply to you.",
    cta: { kind: "link", label: "Open the data collection planner", href: "/data-planner" },
    related: ["footprint", "import-data"],
  },

  // ─── Reports & disclosures ──────────────────────────────────────────────────
  {
    id: "ghg-report",
    title: "Create a GHG report to share",
    tagline: "Turn your inventory into a clean, branded document.",
    plainEnglish:
      "A GHG report is a formatted summary of your footprint you can hand to a customer, a board, or a bank. The app builds it from the data you already entered.",
    icon: FileText,
    category: "reports",
    audience: "both",
    time: "About 10 minutes",
    effort: "Easy",
    whoFor:
      "You have an inventory and someone has asked for your numbers in a document, not a spreadsheet.",
    youllNeed: [
      "A project with emission data already in it",
      "Your logo and company name, if you want the report branded",
      "A quick review of any entries still marked as estimates",
    ],
    steps: [
      {
        title: "Pick the project to report on",
        body: "Choose the inventory you want to write up. The report covers one project and its reporting year.",
      },
      {
        title: "Review what will go in",
        body: "The report page shows your totals by scope, your biggest sources, and any open questions. Clear the flagged items first so the document reads clean.",
        tip: "Add your logo and preparer name under Organization settings to brand every report at once.",
      },
      {
        title: "Generate the document",
        body: "Produce a formatted report. It lays out your method, your totals, and a breakdown a non-expert can follow.",
      },
      {
        title: "Download and send",
        body: "Save the file and share it. Need the underlying numbers too? Export the detailed data alongside it.",
      },
    ],
    outcome:
      "A formatted GHG report, in your branding, that explains your footprint to someone who was not in the weeds with you.",
    cta: {
      kind: "project",
      label: "Open the GHG report",
      path: (id) => `/projects/${id}/ghg-report`,
      noProjectHint: "Build a footprint first, then come back to write it up.",
    },
    faqs: [
      {
        q: "Can I brand it with my own logo?",
        a: "Yes. Set your logo, colour and preparer name under Organization settings, and every report picks them up.",
      },
      {
        q: "What is the difference between this and the audit pack?",
        a: "The GHG report is the readable summary you share. The audit pack is the full evidence trail an auditor checks. Most people make both.",
      },
    ],
    related: ["audit-pack", "disclosures", "reduction-plan"],
    featured: true,
  },
  {
    id: "disclosures",
    title: "Answer a disclosure (CSRD, CDP, GRI, TCFD)",
    tagline: "Map your numbers onto the framework a customer or regulator asked for.",
    plainEnglish:
      "A disclosure is a standard questionnaire about your emissions and climate risk. The app takes your inventory and lays it out in the format each framework expects.",
    icon: FileCheck2,
    category: "reports",
    audience: "both",
    time: "30 to 60 minutes",
    effort: "A bit of setup",
    whoFor:
      "A customer, investor or regulator has named a framework and asked you to fill it in.",
    youllNeed: [
      "A finished inventory for the reporting year",
      "The name of the framework you were asked for",
      "Basic company figures, like revenue, for intensity metrics",
    ],
    steps: [
      {
        title: "Pick your project and framework",
        body: "Open the disclosure center for the project and choose the framework you need: CSRD or VSME in Europe, CDP, GRI, or TCFD.",
      },
      {
        title: "Let it pull your numbers across",
        body: "Your scope totals and intensity metrics drop into the right fields automatically, so you are not copying figures by hand.",
      },
      {
        title: "Fill the gaps it cannot know",
        body: "Some answers are about your policies and governance, not your data. The app marks exactly which ones need a human answer.",
        tip: "Save as you go. You do not have to finish a long framework in one sitting.",
      },
      {
        title: "Export the completed disclosure",
        body: "Produce a PDF per framework, ready to submit or attach to a customer's portal.",
      },
    ],
    outcome:
      "A completed disclosure in the exact shape the framework wants, with your real numbers already filled in.",
    cta: {
      kind: "project",
      label: "Open the disclosure center",
      path: (id) => `/projects/${id}/disclosures`,
      noProjectHint: "You need an inventory before you can disclose. Start with a footprint.",
    },
    faqs: [
      {
        q: "Which framework do I need?",
        a: "Whichever the party asking named. CSRD and VSME come up in Europe, CDP from large customers and investors, GRI and TCFD for broader sustainability reporting. If you are unsure, ask who requested it.",
      },
      {
        q: "Is this legal advice?",
        a: "No. The app prepares the figures and format. Confirm the rules and deadlines that apply to you with the regulator or your advisor.",
      },
    ],
    related: ["compliance", "ghg-report", "audit-pack"],
  },
  {
    id: "audit-pack",
    title: "Prepare an audit or assurance pack",
    tagline: "Bundle the evidence so an auditor can trust your numbers.",
    plainEnglish:
      "An assurance pack is a folder of proof: every emission number, the factor behind it, where the figure came from, and who signed it off. It is what an auditor checks.",
    icon: ShieldCheck,
    category: "reports",
    audience: "both",
    time: "20 to 40 minutes",
    effort: "A bit of setup",
    whoFor:
      "An auditor or verifier is about to review your inventory, or a big customer wants assured numbers.",
    youllNeed: [
      "A complete inventory for the year under review",
      "Supporting files (bills, invoices) attached to your entries",
      "Sign-off on the entries you consider final",
    ],
    steps: [
      {
        title: "Clear the open questions",
        body: "Open the Data check on the project and resolve the flags. An auditor hits the same checks, so clearing them first saves a round trip.",
      },
      {
        title: "Attach the evidence",
        body: "Make sure the bills and invoices behind your big numbers are attached to their entries. The pack lists anything still missing proof.",
        tip: "Focus on your largest sources first. That is where an auditor looks hardest.",
      },
      {
        title: "Sign off the inventory",
        body: "Lock the entries you consider final. Sign-off records who approved what and when, which is part of the trail.",
      },
      {
        title: "Generate the assurance pack",
        body: "Produce the evidence index: every entry with its factor, source cell, attached file, and sign-off, in one export.",
      },
    ],
    outcome:
      "A single pack that traces every number back to its source and sign-off, so an auditor can verify your footprint without chasing you for files.",
    cta: {
      kind: "project",
      label: "Open the audit document",
      path: (id) => `/projects/${id}/audit-document`,
      noProjectHint: "There is nothing to assure yet. Build an inventory first.",
    },
    faqs: [
      {
        q: "Do I need this if no one is auditing me?",
        a: "Not yet. But building the pack once shows you where your evidence is thin, which is useful before anyone asks.",
      },
      {
        q: "Where do I download the raw data?",
        a: "The Raw Data Appendix gives you every entry plus the full audit trail as a single export, which pairs with the pack.",
      },
    ],
    related: ["ghg-report", "disclosures"],
  },

  // ─── Plan & improve ─────────────────────────────────────────────────────────
  {
    id: "reduction-plan",
    title: "Build a reduction plan and set targets",
    tagline: "Decide what to cut first, and set a goal to track against.",
    plainEnglish:
      "A reduction plan looks at where your emissions come from and ranks the changes that cut the most for the least money, then you set a target to aim at.",
    icon: TrendingDown,
    category: "plan",
    audience: "both",
    time: "20 to 30 minutes",
    effort: "A bit of setup",
    whoFor:
      "You have a footprint and want to do something about it, or someone asked for your reduction target.",
    youllNeed: [
      "A completed inventory so the plan knows your sources",
      "A baseline year to measure progress from",
      "A sense of your budget and what you can change",
    ],
    steps: [
      {
        title: "Look at where your emissions come from",
        body: "Open the reduction plan for your project. It sorts your footprint by source so the big levers are obvious.",
      },
      {
        title: "Compare the moves on offer",
        body: "The plan shows actions ranked by cost against carbon saved. Switching tariff, electrifying heat, cutting travel. You see what each one buys you.",
        tip: "The cheapest tonnes to cut are usually energy and travel. Start where the curve is lowest.",
      },
      {
        title: "Set a target",
        body: "Go to Reduction Targets and set a science-aligned goal, like 42% lower by 2030 from your baseline year.",
      },
      {
        title: "Track progress",
        body: "Your dashboard now measures each year against the target automatically, so you can see whether you are on course.",
      },
    ],
    outcome:
      "A ranked list of the changes worth making and a target your dashboard tracks against every year.",
    cta: {
      kind: "project",
      label: "Open the reduction plan",
      path: (id) => `/projects/${id}/reduction-plan`,
      noProjectHint: "A plan needs a footprint to work from. Measure first.",
    },
    faqs: [
      {
        q: "What is a good target?",
        a: "A common science-aligned goal is cutting emissions roughly 42% by 2030 against a baseline year. Pick what is credible for your business and set it so progress is visible.",
      },
      {
        q: "Do the savings happen automatically?",
        a: "No. The plan estimates what each action would save. You decide what to do, then record the real change in next year's inventory.",
      },
    ],
    related: ["footprint", "benchmark", "scope3-screening"],
    featured: true,
  },
  {
    id: "scope3-screening",
    title: "Find which Scope 3 categories matter",
    tagline: "Spot the handful of value-chain sources worth your time.",
    plainEnglish:
      "Scope 3 has fifteen categories and you do not need them all. Screening points you at the few that are large for your kind of business, so you chase the right data.",
    icon: Layers,
    category: "plan",
    audience: "both",
    time: "15 to 20 minutes",
    effort: "Easy",
    whoFor:
      "Scope 3 feels overwhelming and you want to know which parts are worth measuring properly.",
    youllNeed: [
      "A project to attach the screening to",
      "A rough picture of what you buy and sell",
      "Spend figures by category, if you have them",
    ],
    steps: [
      {
        title: "Open the Scope 3 screening",
        body: "Start the screening on your project. It walks the fifteen categories and asks whether each applies to you.",
      },
      {
        title: "Mark what is relevant",
        body: "For each category, say whether it fits your business and roughly how big it feels. The tool uses your answers to rank them.",
        tip: "Be honest about size. A category you buy a lot of belongs high on the list even if the data is hard to get.",
      },
      {
        title: "See your priority list",
        body: "You get a short list of the categories that matter most, and permission to set the rest aside for now.",
      },
      {
        title: "Go collect the data that counts",
        body: "Point your effort, and any supplier requests, at the top categories instead of spreading thin across all fifteen.",
      },
    ],
    outcome:
      "A ranked shortlist of the Scope 3 categories that actually move your number, so you stop measuring things that do not.",
    cta: {
      kind: "project",
      label: "Open Scope 3 screening",
      path: (id) => `/projects/${id}/scope3-screening`,
      noProjectHint: "Screening attaches to a project. Create one first.",
    },
    related: ["suppliers", "reduction-plan", "footprint"],
  },
  {
    id: "benchmark",
    title: "See how you compare to your industry",
    tagline: "Find out where you rank against peers on emissions intensity.",
    plainEnglish:
      "Benchmarking ranks your emissions per unit of revenue against other companies in your industry, so you learn whether you are ahead or behind.",
    icon: Trophy,
    category: "plan",
    audience: "both",
    time: "About 10 minutes",
    effort: "Easy",
    whoFor:
      "You have a footprint and want context: is this number good, bad, or normal for your sector?",
    youllNeed: [
      "A completed, signed-off inventory",
      "Your revenue for the year, for the intensity figure",
      "Benchmarking turned on for your organization",
    ],
    steps: [
      {
        title: "Turn benchmarking on",
        body: "Under Organization settings, opt in to anonymous benchmarking. Your inventory contributes one anonymized intensity figure and, in return, you can see the ranking.",
        tip: "Nothing identifying is shared. Only an anonymized intensity number goes into the pool.",
      },
      {
        title: "Sign off an inventory",
        body: "Benchmarks use finished numbers. Sign off the inventory you want compared.",
      },
      {
        title: "Read your rank",
        body: "See where your company sits against its own industry across every Headwaters user, and what intensity would move you up.",
      },
    ],
    outcome:
      "A clear read on where you stand against your industry, and a number to improve on.",
    cta: { kind: "link", label: "Turn on benchmarking", href: "/settings/organization" },
    related: ["reduction-plan", "footprint"],
  },

  // ─── Stay compliant ─────────────────────────────────────────────────────────
  {
    id: "compliance",
    title: "Track your compliance deadlines",
    tagline: "Know which rules apply to you and never miss a filing date.",
    plainEnglish:
      "Compliance tracking keeps a list of the climate rules you are subject to, each with its due date, and reminds you before every one.",
    icon: CalendarClock,
    category: "compliance",
    audience: "both",
    time: "About 15 minutes",
    effort: "Easy",
    whoFor:
      "You are not sure what you legally owe, or you are juggling filing dates across frameworks.",
    youllNeed: [
      "Where you operate and roughly how large you are",
      "Any frameworks a customer or regulator has already named",
      "Your email, so reminders reach you",
    ],
    steps: [
      {
        title: "Open the compliance page",
        body: "See the obligations tracked in the app: California SB 253, EU CSRD and VSME, CDP, UK SECR, and more, each with a due date.",
      },
      {
        title: "Mark which ones apply to you",
        body: "Keep the rules that fit where you operate and your size. Set the rest aside so your list is only what matters to you.",
        tip: "If you are unsure whether a rule applies, keep it on the list and confirm with an advisor. Better to track it than miss it.",
      },
      {
        title: "Let the reminders do the work",
        body: "The app emails you before each date, so a filing never sneaks up on you.",
      },
    ],
    outcome:
      "A personal calendar of the climate rules you owe, with reminders before every deadline.",
    cta: { kind: "link", label: "Open compliance deadlines", href: "/compliance" },
    faqs: [
      {
        q: "Does this guarantee I am compliant?",
        a: "It tracks dates and prepares evidence. It is not legal advice. Confirm the regulations and deadlines that apply to you with the regulator or your advisor.",
      },
    ],
    related: ["disclosures", "audit-pack"],
    featured: true,
  },

  // ─── Work with suppliers ────────────────────────────────────────────────────
  {
    id: "suppliers",
    title: "Ask suppliers for their real numbers",
    tagline: "Send a simple request and get emissions data back from the companies you buy from.",
    plainEnglish:
      "Instead of estimating what your suppliers emit, you send each one a short request. They fill it in through a link, and their figures flow into your Scope 3.",
    icon: Network,
    category: "suppliers",
    audience: "both",
    time: "15 to 20 minutes to send",
    effort: "Ongoing",
    whoFor:
      "Your Scope 3 is mostly the goods and services you buy, and estimates are not good enough any more.",
    youllNeed: [
      "A project to collect the responses into",
      "The names and contact emails of your key suppliers",
      "Your Scope 3 screening done, so you ask the suppliers who matter",
    ],
    steps: [
      {
        title: "Open supplier requests for your project",
        body: "Start a request from the supplier page. You are asking for the emissions tied to what you buy from them.",
      },
      {
        title: "Add the suppliers who matter",
        body: "Enter the ones your screening flagged as large. You do not need every supplier, just the ones that move your number.",
        tip: "Chase your biggest spend first. A few large suppliers usually cover most of the footprint.",
      },
      {
        title: "Send the requests",
        body: "Each supplier gets a link to a short, plain form. If they have answered before, their figures may already be in the shared network, so there is nothing for them to redo.",
      },
      {
        title: "Fold the answers into your inventory",
        body: "As responses come back, their real numbers replace your estimates, and your Scope 3 gets sharper.",
      },
    ],
    outcome:
      "Real supplier numbers in your Scope 3 instead of estimates, collected through a link your suppliers find easy to use.",
    cta: {
      kind: "project",
      label: "Open supplier requests",
      path: (id) => `/projects/${id}/suppliers`,
      noProjectHint: "Supplier requests collect into a project. Create one first.",
    },
    faqs: [
      {
        q: "What if a supplier will not respond?",
        a: "Keep your estimate for them and move on. You can resend the request, and the app tracks who has replied so you know where to nudge.",
      },
      {
        q: "Do suppliers have to sign up?",
        a: "No. They answer through a link. If they choose to, their figures join a shared network so they never answer the same question twice.",
      },
    ],
    related: ["scope3-screening", "footprint"],
  },

  // ─── Clients & sharing (consultant) ─────────────────────────────────────────
  {
    id: "client-portal",
    title: "Invite a client to their portal",
    tagline: "Give a client a branded login to see their data and answer requests.",
    plainEnglish:
      "Each client gets their own portal under your brand, where they view their footprint, upload data, and answer your requests, while you stay the expert behind it.",
    icon: Users,
    category: "consultant",
    audience: "consultant",
    time: "About 10 minutes",
    effort: "Easy",
    whoFor:
      "You run inventories for clients and want them to self-serve data without emailing spreadsheets back and forth.",
    youllNeed: [
      "A client set up in your workspace",
      "Your branding configured, so the portal carries your name",
      "The client's contact email",
    ],
    steps: [
      {
        title: "Open the client and invite them",
        body: "From the client's page, send a portal invite to their email.",
      },
      {
        title: "Set what they can see and do",
        body: "Decide whether they view only, or can also upload data and answer requests. Keep it to what suits the relationship.",
        tip: "Brand the portal under Organization settings first, so the client sees your firm, not ours.",
      },
      {
        title: "Let them work in their own space",
        body: "The client logs in, sees their numbers, and completes the tasks you assign, with you reviewing behind the scenes.",
      },
    ],
    outcome:
      "A client who can see their footprint and feed you data through a portal that carries your brand.",
    cta: { kind: "link", label: "Go to Clients", href: "/clients" },
    related: ["share-link", "portfolio"],
  },
  {
    id: "portfolio",
    title: "See every client in one view",
    tagline: "A single board of all your clients and where each one stands.",
    plainEnglish:
      "The portfolio is your command center: every client, their emissions, and what needs attention, on one screen instead of opening each one.",
    icon: BarChart3,
    category: "consultant",
    audience: "consultant",
    time: "A few minutes",
    effort: "Easy",
    whoFor:
      "You manage several clients and want to know at a glance who needs work this week.",
    youllNeed: [
      "More than one client in your workspace",
      "At least some inventory data entered per client",
    ],
    steps: [
      {
        title: "Open the portfolio",
        body: "See all your clients at once, with totals and status side by side.",
      },
      {
        title: "Spot what needs attention",
        body: "Clients with open questions, missing data, or a near deadline rise to the top, so you know where to spend the day.",
      },
      {
        title: "Jump straight into a client",
        body: "Click through to any client to pick up exactly where that account needs you.",
      },
    ],
    outcome:
      "One board that shows every client's status, so nothing slips while you are heads-down on another account.",
    cta: { kind: "link", label: "Open the portfolio", href: "/portfolio" },
    related: ["client-portal", "compliance"],
  },
  {
    id: "share-link",
    title: "Send a read-only share link",
    tagline: "Share an inventory with anyone, no login required.",
    plainEnglish:
      "A share link is a read-only web page of an inventory you can send to a client or stakeholder. They open it in a browser, with nothing to install or sign into.",
    icon: Share2,
    category: "reports",
    audience: "both",
    time: "A few minutes",
    effort: "Easy",
    whoFor:
      "Someone wants to see the results but does not need an account, like a board member or a prospective customer.",
    youllNeed: [
      "A project with data worth sharing",
      "Your branding set, if you want the page to carry your name",
    ],
    steps: [
      {
        title: "Open the project you want to share",
        body: "Go to the inventory whose results you want someone to see.",
      },
      {
        title: "Create a share link",
        body: "Generate a read-only link. The page shows the footprint and breakdown, under your brand, with no editing and no account needed.",
        tip: "The link is read-only, so you can send it without worrying anyone changes your numbers.",
      },
      {
        title: "Send it on",
        body: "Share the link by email or message. Revoke it any time if you no longer want it open.",
      },
    ],
    outcome:
      "A clean, branded, read-only page of your inventory that anyone can open in a browser.",
    cta: {
      kind: "project",
      label: "Open a project to share",
      path: (id) => `/projects/${id}`,
      noProjectHint: "You need an inventory to share. Build one first.",
    },
    related: ["client-portal", "ghg-report"],
  },

  // ─── Advanced ───────────────────────────────────────────────────────────────
  {
    id: "category-3",
    title: "Add Scope 3 Category 3 automatically",
    tagline: "Capture the upstream emissions of the fuel and electricity you already track.",
    plainEnglish:
      "Category 3 covers the emissions from producing and delivering the energy you buy, before you burn it. The app can work this out from data you already entered.",
    icon: Fuel,
    category: "advanced",
    audience: "both",
    time: "About 10 minutes",
    effort: "Easy",
    whoFor:
      "You have Scope 1 and 2 entered and want a more complete Scope 3 without collecting new data.",
    youllNeed: [
      "Scope 1 and Scope 2 already entered on the project",
    ],
    steps: [
      {
        title: "Open Category 3 for your project",
        body: "The page looks at the fuel and electricity you already recorded.",
      },
      {
        title: "Let it calculate the upstream share",
        body: "It applies the right well-to-tank and grid-loss factors to estimate the emissions from making and moving that energy.",
      },
      {
        title: "Add the results to your inventory",
        body: "Approve the calculated entries and your Scope 3 grows more complete, with no extra bills to find.",
      },
    ],
    outcome:
      "A fuller Scope 3 that counts the upstream emissions of your energy, built from data you already have.",
    cta: {
      kind: "project",
      label: "Open Category 3",
      path: (id) => `/projects/${id}/category-3`,
      noProjectHint: "Enter Scope 1 and 2 first, then this can calculate from them.",
    },
    related: ["scope3-screening", "footprint"],
  },
];

/** Fast lookup by id for the detail route. */
export function getGuide(id: string): Guide | undefined {
  return WALKTHROUGHS.find((g) => g.id === id);
}

/** Guides visible to a user type, in category order. "business" hides consultant-only guides. */
export function guidesForAudience(userType: string | undefined): Guide[] {
  const isBusiness = userType === "business";
  return WALKTHROUGHS.filter((g) => {
    if (g.audience === "both") return true;
    if (isBusiness) return g.audience === "business";
    return g.audience === "consultant" || g.audience === "business";
  });
}

/** The handful of guides to surface as dashboard shortcuts, respecting audience. */
export function featuredGuides(userType: string | undefined): Guide[] {
  return guidesForAudience(userType).filter((g) => g.featured);
}

/** Group a guide list by category, preserving GUIDE_CATEGORIES order and dropping empties. */
export function groupByCategory(guides: Guide[]): Array<{ category: GuideCategory; guides: Guide[] }> {
  return GUIDE_CATEGORIES.map((category) => ({
    category,
    guides: guides.filter((g) => g.category === category.id),
  })).filter((section) => section.guides.length > 0);
}
