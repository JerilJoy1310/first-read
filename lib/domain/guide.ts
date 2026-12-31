/**
 * Tarnfield's appetite guide and authority levels, as data.
 *
 * The guide is stored in the database and versioned. The Chief Underwriting Officer can change
 * the numbers in the app and see which files would be treated differently before publishing.
 * This file holds the first version. Tarnfield gave us the authority limits. It has no written figures for
 * the rest and asked us to write our own, so the rules and types of business below are our assumption.
 */

export type RuleId = "A1" | "A2" | "A3" | "P1" | "P2" | "P3" | "P4" | "P5" | "P6" | "P7" | "G1" | "G2" | "C1" | "C2" | "C3" | "C4";
export type ParamValue = number | string[];

export interface Rule {
  id: RuleId;
  section: "Business" | "Property" | "General liability" | "Claims record";
  title: string;
  /** Plain-English clause. {name} is replaced by the parameter. */
  text: string;
  outcome: "decline" | "refer" | "ask";
  params: Record<string, ParamValue>;
  on: boolean;
}

export interface BusinessClass {
  code: string;
  name: string;
  /** Helps the classifier choose; also shown in the guide. */
  covers: string;
  appetite: "write" | "refer" | "decline";
}

export interface Authority {
  level: 1 | 2 | 3;
  title: string;
  /** The most this person may quote for one business: total insured value. */
  maxTotal: number | null;
  /** May quote a file the guide says must be referred. */
  clearsReferrals: boolean;
  /** May quote a file the guide says to decline. */
  makesExceptions: boolean;
}

export interface Guide {
  rules: Rule[];
  classes: BusinessClass[];
  authority: Authority[];
  required: {
    account: string[];
    location: string[];
    claimsYears: number;
    claimsValuedWithinDays: number;
  };
}

export const PARAM_LABEL: Record<string, { label: string; unit: "usd" | "years" | "year" | "sqft" | "miles" | "percent" | "count" | "usd_sqft" | "states" }> = {
  closed: { label: "Closed states", unit: "states" },
  maxTotal: { label: "Most we insure for one business", unit: "usd" },
  builtBefore: { label: "Built before", unit: "year" },
  roofYears: { label: "Roof replaced within", unit: "years" },
  overSqft: { label: "Buildings over", unit: "sqft" },
  maxLocation: { label: "Most at one location", unit: "usd" },
  miles: { label: "Distance to coast", unit: "miles" },
  minPerSqft: { label: "Lowest building value", unit: "usd_sqft" },
  maxShare: { label: "Alcohol share of revenue", unit: "percent" },
  count: { label: "Number of claims", unit: "count" },
  amount: { label: "Single claim", unit: "usd" },
};

export const FIRST_GUIDE: Guide = {
  rules: [
    { id: "A1", section: "Business", title: "Type of business", outcome: "refer", on: true, params: {}, text: "We write the types of business listed as open. Types listed as refer need a senior underwriter. Types listed as closed are declined." },
    { id: "A2", section: "Business", title: "State", outcome: "decline", on: true, params: { closed: ["AK", "CA", "FL", "HI", "LA"] }, text: "We do not write locations in {closed}." },
    { id: "A3", section: "Business", title: "Size", outcome: "decline", on: true, params: { maxTotal: 150_000_000 }, text: "We do not insure more than {maxTotal} in total for one business." },

    { id: "P1", section: "Property", title: "Older buildings", outcome: "refer", on: true, params: { builtBefore: 1970, roofYears: 20 }, text: "Refer a building built before {builtBefore} unless the roof was replaced in the last {roofYears} years." },
    { id: "P2", section: "Property", title: "Sprinklers", outcome: "refer", on: true, params: { overSqft: 25_000 }, text: "Refer a building over {overSqft} square feet that has no sprinklers." },
    { id: "P3", section: "Property", title: "Combustible panels", outcome: "decline", on: true, params: {}, text: "Decline buildings with foam-core insulated panels (polyurethane or polystyrene) in the walls or roof." },
    { id: "P4", section: "Property", title: "Value at one location", outcome: "refer", on: true, params: { maxLocation: 25_000_000 }, text: "Refer more than {maxLocation} at one location." },
    { id: "P5", section: "Property", title: "Coast", outcome: "refer", on: true, params: { miles: 10 }, text: "Refer a building within {miles} miles of the Atlantic or Gulf coast." },
    { id: "P6", section: "Property", title: "Flood", outcome: "refer", on: true, params: {}, text: "Refer a building in a FEMA high-risk flood zone (any zone starting with A or V)." },
    { id: "P7", section: "Property", title: "Building values", outcome: "ask", on: true, params: { minPerSqft: 75 }, text: "Ask how the value was set when a building is insured for less than {minPerSqft} per square foot." },

    { id: "G1", section: "General liability", title: "Special products", outcome: "refer", on: true, params: {}, text: "Refer a business that makes parts for aircraft, vehicle brakes or steering, medical implants, firearms or children's products." },
    { id: "G2", section: "General liability", title: "Alcohol", outcome: "refer", on: true, params: { maxShare: 25 }, text: "Refer a business that takes more than {maxShare} of its revenue from alcohol." },

    { id: "C1", section: "Claims record", title: "Number of claims", outcome: "refer", on: true, params: { count: 4 }, text: "Refer {count} or more claims in five years." },
    { id: "C2", section: "Claims record", title: "Large claim", outcome: "refer", on: true, params: { amount: 250_000 }, text: "Refer any single claim over {amount} in five years." },
    { id: "C3", section: "Claims record", title: "Fires", outcome: "decline", on: true, params: { count: 2 }, text: "Decline {count} or more fire claims in five years." },
    { id: "C4", section: "Claims record", title: "Canceled before", outcome: "refer", on: true, params: {}, text: "Refer a business that another insurer canceled or refused to renew in the last three years." },
  ],
  classes: [
    { code: "printing", name: "Commercial printing", covers: "Offset, digital and packaging printers, binderies", appetite: "write" },
    { code: "machine_shop", name: "Machine shops and metal parts", covers: "CNC machining, turning, stamping, light fabrication", appetite: "write" },
    { code: "furniture_wood", name: "Wood furniture and cabinets", covers: "Makers of wooden furniture, cabinets and millwork", appetite: "write" },
    { code: "plastics", name: "Plastics manufacturing", covers: "Injection molding, extrusion, thermoforming", appetite: "write" },
    { code: "food_general", name: "Food manufacturing, no frying", covers: "Baking, packing, bottling, dairy without fryers", appetite: "write" },
    { code: "warehouse_general", name: "General warehousing", covers: "Dry storage and logistics of ordinary goods", appetite: "write" },
    { code: "self_storage", name: "Self storage", covers: "Mini-warehouses rented to the public", appetite: "write" },
    { code: "wholesale_general", name: "Wholesale and distribution", covers: "Distributors of non-hazardous goods who do not make them", appetite: "write" },
    { code: "hotel", name: "Hotels", covers: "Full-service and limited-service hotels", appetite: "write" },
    { code: "office", name: "Offices and professional firms", covers: "Office-based businesses", appetite: "write" },
    { code: "landlord", name: "Commercial landlords", covers: "Owners who lease offices, shops or warehouses to other businesses", appetite: "write" },
    { code: "retail", name: "Retail stores", covers: "Shops and showrooms", appetite: "write" },
    { code: "medical_office", name: "Medical and dental offices", covers: "Clinics without overnight stays", appetite: "write" },
    { code: "contractor_trade", name: "Trade contractors", covers: "Electrical, plumbing, HVAC, carpentry", appetite: "write" },
    { code: "auto_repair", name: "Vehicle repair", covers: "Repair shops and dealers", appetite: "write" },
    { code: "food_frying", name: "Food manufacturing with frying", covers: "Snack, potato, poultry and other plants with fryers", appetite: "refer" },
    { code: "cold_storage", name: "Refrigerated warehousing", covers: "Chilled and frozen storage", appetite: "refer" },
    { code: "restaurant", name: "Restaurants", covers: "Restaurants and caterers", appetite: "refer" },
    { code: "apartments", name: "Apartment buildings", covers: "Residential rental property", appetite: "refer" },
    { code: "school", name: "Schools and childcare", covers: "Schools, nurseries, camps", appetite: "refer" },
    { code: "chemicals", name: "Chemical makers and distributors", covers: "Making, blending or distributing chemicals", appetite: "decline" },
    { code: "foundry", name: "Foundries and heat treating", covers: "Molten metal and heat treatment", appetite: "decline" },
    { code: "recycling", name: "Recycling and scrap", covers: "Scrap metal, paper, plastics and waste", appetite: "decline" },
    { code: "roofing", name: "Roofing contractors", covers: "Roof installation and repair", appetite: "decline" },
    { code: "nightclub", name: "Bars and nightclubs", covers: "Venues that live mainly on alcohol", appetite: "decline" },
    { code: "cannabis", name: "Cannabis", covers: "Growing, processing or selling cannabis", appetite: "decline" },
    { code: "not_listed", name: "Not in the guide", covers: "Use only when nothing else fits", appetite: "refer" },
  ],
  authority: [
    { level: 1, title: "Underwriter", maxTotal: 10_000_000, clearsReferrals: false, makesExceptions: false },
    { level: 2, title: "Senior underwriter", maxTotal: 50_000_000, clearsReferrals: true, makesExceptions: false },
    { level: 3, title: "Chief Underwriting Officer", maxTotal: null, clearsReferrals: true, makesExceptions: true },
  ],
  required: {
    account: ["insured_name", "operations", "annual_revenue", "payroll", "effective_date", "lines_requested", "prior_cancellation"],
    location: ["state", "construction", "year_built", "area_sqft", "sprinklers", "building_value"],
    claimsYears: 5,
    claimsValuedWithinDays: 90,
  },
};

const usd = (n: number) => (n >= 1_000_000 ? `$${+(n / 1e6).toFixed(2)}m` : `$${n.toLocaleString("en-US")}`);

export function paramText(name: string, v: ParamValue): string {
  if (Array.isArray(v)) return v.length > 1 ? `${v.slice(0, -1).join(", ")} or ${v[v.length - 1]}` : (v[0] ?? "any state");
  switch (PARAM_LABEL[name]?.unit) {
    case "usd":
    case "usd_sqft":
      return usd(v);
    case "percent":
      return `${v}%`;
    case "year":
    case "years":
    case "miles":
      return String(v);
    default:
      return v.toLocaleString("en-US");
  }
}

/** The clause as people read it, with the current numbers filled in. */
export function clause(rule: Rule): string {
  return rule.text.replace(/\{(\w+)\}/g, (_, k: string) => paramText(k, rule.params[k]));
}

export const ruleOf = (guide: Guide, id: string) => guide.rules.find((r) => r.id === id);
