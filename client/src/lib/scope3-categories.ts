export interface TrackingMethod {
  label: string;
  description: string;
  dataNeeded: string[];
  difficulty: "easy" | "medium" | "hard";
}

export interface Scope3Category {
  key: string;
  number: number;
  title: string;
  shortTitle: string;
  what: string; // plain-language explanation
  whoTypically: string; // which types of businesses have this
  trackingMethods: TrackingMethod[];
  dataSourceHints: string[]; // where to find the data
  unit: string;
  scopeCategory: string; // matches DB scopeCategory
  defaultFactor?: number;
  defaultUnit?: string;
  exampleAmount?: string;
  priority: "high" | "medium" | "low"; // how common/impactful
}

export const SCOPE3_CATEGORIES: Scope3Category[] = [
  {
    key: "cat1",
    number: 1,
    title: "Category 1: Purchased Goods & Services",
    shortTitle: "Purchased Goods & Services",
    what: "Emissions from producing everything your organisation buys — raw materials, packaging, office supplies, software subscriptions, cleaning services, marketing, and so on. This is typically the biggest Scope 3 category for product-based and office businesses.",
    whoTypically: "Almost every business. Especially significant for manufacturers, retailers, food companies, and professional services firms with large supplier spend.",
    trackingMethods: [
      {
        label: "Spend-based (simplest — great for a baseline)",
        description: "Multiply your total spend in each purchasing category by an average spend-based emission factor (kgCO2e per dollar). Industry-average factors come from EPA or Exiobase.",
        dataNeeded: ["Total spend by supplier category from your accounts payable or P&L (e.g. office supplies, IT equipment, professional services, food & beverage)"],
        difficulty: "easy",
      },
      {
        label: "Supplier-specific (most accurate)",
        description: "Ask key suppliers for their product carbon footprints (PCFs) or Environmental Product Declarations (EPDs). Use their actual emission data rather than averages.",
        dataNeeded: ["Supplier carbon footprint reports or EPDs", "Spend or quantity purchased from each supplier"],
        difficulty: "hard",
      },
      {
        label: "Hybrid (practical middle ground)",
        description: "Use supplier data where available, spend-based factors for the rest.",
        dataNeeded: ["Spend by category", "Supplier PCFs where available"],
        difficulty: "medium",
      },
    ],
    dataSourceHints: [
      "Your accounts payable system or finance team — export spend by supplier or category",
      "Your P&L or management accounts",
      "Procurement team can provide vendor spend reports",
    ],
    unit: "USD",
    scopeCategory: "cat1_purchased_goods",
    defaultFactor: 0.3,
    defaultUnit: "USD spent",
    exampleAmount: "Total annual spend on goods & services (e.g. $500,000)",
    priority: "high",
  },
  {
    key: "cat2",
    number: 2,
    title: "Category 2: Capital Goods",
    shortTitle: "Capital Goods",
    what: "Emissions from producing the major equipment, machinery, buildings, and infrastructure you buy or lease. Think servers, vehicles, heavy machinery, furniture, and building fit-outs.",
    whoTypically: "Businesses that buy significant equipment, vehicles, or have major construction or fit-out projects. Less relevant for businesses that lease everything.",
    trackingMethods: [
      {
        label: "Spend-based",
        description: "Apply capital goods emission factors to your capital expenditure (CapEx) by category.",
        dataNeeded: ["Capital expenditure from your balance sheet or fixed asset register, broken down by asset type"],
        difficulty: "easy",
      },
      {
        label: "Physical quantity",
        description: "Use specific emission factors for the types of assets purchased (e.g. kg of steel, number of laptops).",
        dataNeeded: ["Number/weight/type of capital goods purchased", "Manufacturer or industry emission factors"],
        difficulty: "medium",
      },
    ],
    dataSourceHints: [
      "Your fixed asset register",
      "Capital expenditure schedule from your accountant",
      "Purchase invoices for major equipment",
    ],
    unit: "USD",
    scopeCategory: "cat2_capital_goods",
    defaultFactor: 0.25,
    defaultUnit: "USD CapEx",
    exampleAmount: "Total capital expenditure this year (e.g. $50,000)",
    priority: "medium",
  },
  {
    key: "cat3",
    number: 3,
    title: "Category 3: Fuel & Energy-Related Activities",
    shortTitle: "Fuel & Energy Activities",
    what: "Emissions from producing and transporting the fuels and energy you use — even though the burning itself is in Scope 1 and 2. This includes upstream extraction of natural gas, electricity grid losses, and producing the diesel for your vehicles.",
    whoTypically: "All businesses that use energy (Scope 1 or 2). It's a relatively small percentage of Scope 1+2 but required under GHG Protocol for completeness.",
    trackingMethods: [
      {
        label: "Upstream factor method",
        description: "Apply upstream emission factors to your Scope 1 and 2 activity data. The library includes UK DESNZ well-to-tank and transmission-loss factors.",
        dataNeeded: ["Your Scope 1 fuel quantities (gas, diesel, petrol)", "Your Scope 2 electricity consumption (kWh)"],
        difficulty: "easy",
      },
    ],
    dataSourceHints: [
      "Same data as Scope 1 and 2 — no new data collection needed",
      "Use a Scope 1+2 upstream multiplier (typically 10–15% of Scope 1+2 total)",
    ],
    unit: "kWh",
    scopeCategory: "cat3_fuel_energy",
    defaultFactor: 0.02,
    defaultUnit: "kWh of energy used",
    exampleAmount: "Your total Scope 1+2 energy in kWh",
    priority: "low",
  },
  {
    key: "cat4",
    number: 4,
    title: "Category 4: Upstream Transportation & Distribution",
    shortTitle: "Upstream Transport",
    what: "Emissions from transporting goods and materials from your suppliers to you — freight, courier deliveries, third-party logistics. Also includes warehousing of inbound goods.",
    whoTypically: "Businesses that receive significant physical goods: manufacturers, retailers, food & beverage companies, distributors.",
    trackingMethods: [
      {
        label: "Spend-based",
        description: "Apply freight emission factors to your logistics and freight spend.",
        dataNeeded: ["Annual logistics or freight spend"],
        difficulty: "easy",
      },
      {
        label: "Distance-based",
        description: "Multiply the weight of goods by the distance shipped and the mode-specific emission factor (road, rail, air, sea).",
        dataNeeded: ["Freight weight (tonnes)", "Distance shipped (km)", "Transport mode (road/rail/air/sea)"],
        difficulty: "medium",
      },
    ],
    dataSourceHints: [
      "Freight invoices or logistics provider reports",
      "Your 3PL (third-party logistics provider) may supply CO2 reports",
      "Procurement team — supplier shipping terms",
    ],
    unit: "tonne-km",
    scopeCategory: "cat4_upstream_transport",
    defaultFactor: 0.1,
    defaultUnit: "tonne-km shipped",
    exampleAmount: "Tonnes of inbound freight × km transported",
    priority: "medium",
  },
  {
    key: "cat5",
    number: 5,
    title: "Category 5: Waste Generated in Operations",
    shortTitle: "Waste in Operations",
    what: "Emissions from disposing of the waste your operations produce — landfill, incineration, recycling (less common), composting, and wastewater treatment.",
    whoTypically: "All businesses. Particularly significant for hospitality, food service, manufacturing, and facilities with high waste volumes.",
    trackingMethods: [
      {
        label: "Waste-type method (recommended)",
        description: "Multiply the weight of each waste type by its disposal emission factor.",
        dataNeeded: ["Weight of waste by type (mixed waste, food waste, paper, plastic, hazardous etc.)", "Disposal method (landfill, incineration, recycling, composting)"],
        difficulty: "easy",
      },
      {
        label: "Spend-based",
        description: "Apply waste handling emission factors to your waste collection spend.",
        dataNeeded: ["Annual waste collection spend"],
        difficulty: "easy",
      },
    ],
    dataSourceHints: [
      "Waste collection invoices — most contractors provide weight data",
      "Site waste management records",
      "Waste contractor can provide a diversion report",
    ],
    unit: "kg",
    scopeCategory: "cat5_waste",
    defaultFactor: 0.45,
    defaultUnit: "kg of waste to landfill",
    exampleAmount: "Total kg of waste sent to landfill per year",
    priority: "medium",
  },
  {
    key: "cat6",
    number: 6,
    title: "Category 6: Business Travel",
    shortTitle: "Business Travel",
    what: "Emissions from employees travelling for work in transport they don't own — flights, train journeys, hotel stays, taxis, and car hire.",
    whoTypically: "Any business with employees who travel. Very significant for consultancies, professional services, sales-heavy businesses, and organisations with remote teams.",
    trackingMethods: [
      {
        label: "Distance-based (most accurate)",
        description: "Multiply passenger-km by a mode-specific emission factor. For flights, include a radiative forcing multiplier (typically ×2 for short haul, ×2.7 for long haul).",
        dataNeeded: [
          "Flight bookings: origin, destination, class (economy/business/first)",
          "Train journeys: distance or route",
          "Hotel nights and location",
          "Car hire: distance driven and fuel type",
          "Taxi/rideshare spend or distance",
        ],
        difficulty: "medium",
      },
      {
        label: "Spend-based",
        description: "Apply travel expense category factors to your T&E (travel and expenses) spend.",
        dataNeeded: ["Travel spend by category from expense system (flights, hotels, rail, ground transport)"],
        difficulty: "easy",
      },
    ],
    dataSourceHints: [
      "Corporate travel management system (e.g. Concur, TripActions, Egencia)",
      "Expense reports by category",
      "Booking confirmations and itineraries",
      "Finance team — travel budget actuals",
    ],
    unit: "passenger-km",
    scopeCategory: "cat6_business_travel",
    defaultFactor: 0.15,
    defaultUnit: "passenger-km flown",
    exampleAmount: "Total passenger-km across all business trips",
    priority: "high",
  },
  {
    key: "cat7",
    number: 7,
    title: "Category 7: Employee Commuting",
    shortTitle: "Employee Commuting",
    what: "Emissions from employees travelling between home and work — by car, public transport, cycling, or working from home (WFH also generates a small emission from home energy use).",
    whoTypically: "All businesses with employees who travel to an office or site. Working from home still counts but at a lower factor.",
    trackingMethods: [
      {
        label: "Survey-based (most accurate)",
        description: "Run an employee commuting survey to find out how people travel, how far, and how often.",
        dataNeeded: [
          "Number of employees",
          "Average commute distance (km each way)",
          "Transport mode split (% car, % train, % bus, % cycling, % WFH)",
          "Days worked on-site vs. from home",
        ],
        difficulty: "medium",
      },
      {
        label: "Headcount-based estimate",
        description: "Use national average commute distances and transport mode splits for your country.",
        dataNeeded: ["Number of employees", "Country/region"],
        difficulty: "easy",
      },
    ],
    dataSourceHints: [
      "HR/payroll system for employee count",
      "Simple all-staff survey (10 minutes to complete)",
      "Your building postcode for estimating commute distances",
    ],
    unit: "km",
    scopeCategory: "cat7_commuting",
    defaultFactor: 0.17,
    defaultUnit: "km commuted by car",
    exampleAmount: "Total km driven by all employees commuting in the year",
    priority: "high",
  },
  {
    key: "cat8",
    number: 8,
    title: "Category 8: Upstream Leased Assets",
    shortTitle: "Upstream Leased Assets",
    what: "Emissions from assets you lease from another party — buildings, vehicles, equipment — that aren't already captured in your Scope 1 and 2 inventory.",
    whoTypically: "Businesses that lease office space, vehicles, or equipment from a lessor — and where the energy for those assets is paid for by the building/vehicle owner, not by you directly.",
    trackingMethods: [
      {
        label: "Asset-specific method",
        description: "Estimate energy use based on the asset type, size, and hours of use.",
        dataNeeded: ["List of leased assets (office space m², vehicle types)", "Energy consumption if available", "Location"],
        difficulty: "medium",
      },
    ],
    dataSourceHints: [
      "Lease agreements listing asset type and size",
      "Building energy performance certificates",
      "Fleet management records for leased vehicles",
    ],
    unit: "m²",
    scopeCategory: "cat8_upstream_leased",
    defaultFactor: 50,
    defaultUnit: "m² of leased space",
    exampleAmount: "Total leased floor area in m²",
    priority: "low",
  },
  {
    key: "cat9",
    number: 9,
    title: "Category 9: Downstream Transportation & Distribution",
    shortTitle: "Downstream Transport",
    what: "Emissions from transporting and distributing your products from your facilities to customers or end users — if you pay for it or arrange it.",
    whoTypically: "Manufacturers, distributors, e-commerce businesses, and suppliers who manage outbound shipping. Less relevant for pure service businesses.",
    trackingMethods: [
      {
        label: "Distance-based",
        description: "Multiply shipment weight by distance by mode-specific emission factor.",
        dataNeeded: ["Outbound shipment weight (tonnes)", "Delivery distances (km)", "Transport mode"],
        difficulty: "medium",
      },
      {
        label: "Spend-based",
        description: "Apply outbound freight emission factors to your distribution spend.",
        dataNeeded: ["Annual outbound freight and distribution spend"],
        difficulty: "easy",
      },
    ],
    dataSourceHints: [
      "Outbound logistics invoices from your courier or 3PL",
      "Shipping/dispatch records",
      "Your carrier may offer a carbon reporting tool",
    ],
    unit: "tonne-km",
    scopeCategory: "cat9_downstream_transport",
    defaultFactor: 0.12,
    defaultUnit: "tonne-km shipped",
    exampleAmount: "Tonnes of outbound freight × km transported",
    priority: "medium",
  },
  {
    key: "cat10",
    number: 10,
    title: "Category 10: Processing of Sold Products",
    shortTitle: "Processing of Sold Products",
    what: "Emissions from downstream processing of the intermediate goods you sell — when your customers further manufacture or process your product before it reaches an end consumer.",
    whoTypically: "Businesses that sell intermediate/industrial goods (components, ingredients, raw materials) that are further processed. Not relevant for finished consumer goods or services.",
    trackingMethods: [
      {
        label: "Site-specific",
        description: "Estimate energy use for downstream processing based on the type and quantity of product sold.",
        dataNeeded: ["Quantity of goods sold", "Downstream processing steps and energy per unit"],
        difficulty: "hard",
      },
    ],
    dataSourceHints: [
      "Customer data or industry benchmarks for processing energy",
      "Bill of materials and manufacturing process data",
    ],
    unit: "units",
    scopeCategory: "cat10_processing",
    defaultFactor: 0.05,
    defaultUnit: "units of product sold",
    exampleAmount: "Number of units sold that require further processing",
    priority: "low",
  },
  {
    key: "cat11",
    number: 11,
    title: "Category 11: Use of Sold Products",
    shortTitle: "Use of Sold Products",
    what: "Emissions from customers using your products — energy consumed running electrical goods, combustion during use (e.g. selling vehicles or fuels), and fugitive emissions.",
    whoTypically: "Businesses that sell energy-consuming products (appliances, vehicles, electronics, software that runs on energy infrastructure) or fuels. This can be the largest category for many manufacturers.",
    trackingMethods: [
      {
        label: "Product use model",
        description: "Model the lifetime energy use of your products × annual units sold.",
        dataNeeded: [
          "Annual units sold",
          "Average product lifetime (years)",
          "Power consumption (watts) or fuel use per unit",
          "Customer electricity mix or country",
        ],
        difficulty: "hard",
      },
    ],
    dataSourceHints: [
      "Product specifications and energy ratings",
      "Customer survey data on usage patterns",
      "Market data on product lifetimes",
    ],
    unit: "units",
    scopeCategory: "cat11_use_of_sold",
    defaultFactor: 0.5,
    defaultUnit: "units sold × kWh/year",
    exampleAmount: "Annual units sold that consume energy during use",
    priority: "medium",
  },
  {
    key: "cat12",
    number: 12,
    title: "Category 12: End-of-Life Treatment of Sold Products",
    shortTitle: "End-of-Life Treatment",
    what: "Emissions from disposing of your products when customers are done with them — landfill, incineration, recycling, or decomposition.",
    whoTypically: "Businesses that sell physical products. Most relevant for single-use goods, electronics, packaging, and products with short lifespans.",
    trackingMethods: [
      {
        label: "Waste scenario method",
        description: "Estimate how customers dispose of products based on national recycling/landfill rates and the material composition of your products.",
        dataNeeded: [
          "Units sold per year",
          "Product weight and material breakdown (% plastic, metal, paper, etc.)",
          "Country/region of sale",
        ],
        difficulty: "medium",
      },
    ],
    dataSourceHints: [
      "Product specifications for weight and materials",
      "National waste statistics for your key markets",
      "Packaging weight from your production records",
    ],
    unit: "kg",
    scopeCategory: "cat12_end_of_life",
    defaultFactor: 0.3,
    defaultUnit: "kg of products sold (at end of life)",
    exampleAmount: "Total kg of products sold this year",
    priority: "medium",
  },
  {
    key: "cat13",
    number: 13,
    title: "Category 13: Downstream Leased Assets",
    shortTitle: "Downstream Leased Assets",
    what: "Emissions from operating assets that you own but lease to others — buildings, equipment, or vehicles leased to third parties.",
    whoTypically: "Property companies, equipment leasing firms, fleet operators who lease to others. Not relevant if you don't lease assets out.",
    trackingMethods: [
      {
        label: "Asset-specific",
        description: "Estimate energy use and emissions for each leased-out asset.",
        dataNeeded: ["List of assets leased to others", "Energy consumption data or building size"],
        difficulty: "medium",
      },
    ],
    dataSourceHints: [
      "Lease agreements",
      "Energy performance data from tenants",
      "Building management records",
    ],
    unit: "m²",
    scopeCategory: "cat13_downstream_leased",
    defaultFactor: 45,
    defaultUnit: "m² leased to others",
    exampleAmount: "Total floor area leased to tenants (m²)",
    priority: "low",
  },
  {
    key: "cat14",
    number: 14,
    title: "Category 14: Franchises",
    shortTitle: "Franchises",
    what: "Emissions from franchise operations — if you are a franchisor, this covers the Scope 1 and 2 emissions of your franchisees.",
    whoTypically: "Franchisors and franchise businesses (fast food, retail chains, service franchises). Not relevant if you don't operate under a franchise model.",
    trackingMethods: [
      {
        label: "Franchisee data collection",
        description: "Collect energy and fuel data directly from franchise locations.",
        dataNeeded: [
          "Number of franchise locations",
          "Electricity and gas consumption per location (or floor area)",
          "Country/region of each franchise",
        ],
        difficulty: "hard",
      },
    ],
    dataSourceHints: [
      "Franchise agreement reporting requirements",
      "Franchisee operations data",
      "Utility bills from franchise locations",
    ],
    unit: "kWh",
    scopeCategory: "cat14_franchises",
    defaultFactor: 0.4,
    defaultUnit: "kWh across franchise locations",
    exampleAmount: "Total energy use across all franchise sites",
    priority: "low",
  },
  {
    key: "cat15",
    number: 15,
    title: "Category 15: Investments",
    shortTitle: "Investments",
    what: "Emissions from the companies and projects you invest in — equity investments, debt financing, and project finance. This is the key category for financial institutions and investors.",
    whoTypically: "Asset managers, banks, pension funds, private equity firms, venture capital, and any business with significant financial investments. Also relevant for businesses with subsidiary companies.",
    trackingMethods: [
      {
        label: "Portfolio-based (PCAF methodology)",
        description: "Attribute a proportion of investee company emissions based on your ownership share or loan fraction.",
        dataNeeded: [
          "List of investees (companies, projects)",
          "Your ownership % or loan amount as a fraction of total enterprise value",
          "Investee company emissions (Scope 1+2, ideally Scope 3)",
        ],
        difficulty: "hard",
      },
      {
        label: "Spend-based (baseline estimate)",
        description: "Apply average emission intensity factors to the value of investments by sector.",
        dataNeeded: ["Investment portfolio by sector and value"],
        difficulty: "medium",
      },
    ],
    dataSourceHints: [
      "Investment portfolio records",
      "PCAF (Partnership for Carbon Accounting Financials) methodology guidance",
      "Investee company sustainability reports",
    ],
    unit: "USD",
    scopeCategory: "cat15_investments",
    defaultFactor: 0.1,
    defaultUnit: "USD invested",
    exampleAmount: "Total portfolio value (USD)",
    priority: "low",
  },
];

export const BASELINE_RECOMMENDED: string[] = [
  "cat1", "cat5", "cat6", "cat7",
];

export const BASELINE_IF_APPLICABLE: string[] = [
  "cat2", "cat3", "cat4", "cat8", "cat9", "cat11", "cat12",
];
