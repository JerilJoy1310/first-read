import type { Group } from "./types";

export type FieldType = "text" | "money" | "number" | "year" | "date" | "yesno" | "percent" | "miles";

export interface Field {
  key: string;
  group: Group;
  label: string;
  type: FieldType;
  /** What to ask the reader agent for. */
  hint: string;
  /** How to ask the broker for it when it is missing. */
  ask?: string;
  /** Name in Tarnfield's policy system. Only these are sent across. */
  policyField?: string;
}

/**
 * Everything the reader agents look for. The guide says which of these are required
 * (see guide.required), so changing the requirement does not change this list.
 */
export const FIELDS: Field[] = [
  { group: "account", key: "insured_name", label: "Insured", type: "text", hint: "Full legal name of the business to be insured", ask: "the full legal name of the business", policyField: "INSURED_NM" },
  { group: "account", key: "mailing_address", label: "Address", type: "text", hint: "Main or mailing address of the business", ask: "the main address", policyField: "INSURED_ADDR" },
  { group: "account", key: "operations", label: "What they do", type: "text", hint: "What the business does, in the document's words", ask: "a description of what the business does", policyField: "OPS_DESC" },
  { group: "account", key: "years_in_business", label: "Years in business", type: "number", hint: "How many years the business has traded, or the year it was founded. Not the date of the document", policyField: "YRS_BUS" },
  { group: "account", key: "annual_revenue", label: "Annual revenue", type: "money", hint: "Revenue, sales or gross receipts for the last 12 months", ask: "annual revenue", policyField: "GROSS_RECEIPTS" },
  { group: "account", key: "payroll", label: "Annual payroll", type: "money", hint: "Total payroll or wages for the last 12 months", ask: "annual payroll", policyField: "PAYROLL_AMT" },
  { group: "account", key: "employees", label: "Employees", type: "number", hint: "Number of employees", policyField: "EMP_CNT" },
  { group: "account", key: "effective_date", label: "Start date", type: "date", hint: "Date the new cover should start", ask: "the date cover should start", policyField: "EFF_DT" },
  { group: "account", key: "lines_requested", label: "Cover requested", type: "text", hint: "Lines of insurance requested, for example property and general liability", ask: "which cover is needed", policyField: "LOB_REQ" },
  { group: "account", key: "gl_limits", label: "Liability limits", type: "text", hint: "General liability limits requested", policyField: "GL_LIMITS" },
  { group: "account", key: "property_deductible", label: "Property deductible", type: "money", hint: "Property deductible requested", policyField: "PROP_DED" },
  { group: "account", key: "current_insurer", label: "Current insurer", type: "text", hint: "The insurer the business is with today", policyField: "PRIOR_CARRIER" },
  { group: "account", key: "expiring_premium", label: "Expiring premium", type: "money", hint: "Premium paid today, all lines", policyField: "PRIOR_PREM" },
  { group: "account", key: "prior_cancellation", label: "Canceled or refused renewal", type: "yesno", hint: "Whether any insurer canceled, declined or refused to renew in the last three years. yes if a document says so anywhere, whatever the reason. no only if a document answers the question. A price increase is not a refusal", ask: "whether any insurer has canceled or refused to renew in the last three years", policyField: "PRIOR_CANC_IND" },
  { group: "account", key: "reason_for_moving", label: "Why they are moving", type: "text", hint: "Why the business is looking for a new insurer" },
  { group: "account", key: "alcohol_share", label: "Alcohol, share of revenue", type: "percent", hint: "Alcohol sales as a percentage of revenue, only if a document states it" },
  { group: "account", key: "locations_count", label: "Locations, as stated", type: "number", hint: "Number of locations or sites the application says there are. Do not count them yourself" },
  { group: "account", key: "total_value_stated", label: "Total insured value, as stated", type: "money", hint: "Total insured value the application or letter states. Do not add it up yourself" },

  { group: "location", key: "name", label: "Location", type: "text", hint: "Short name for the location, usually the city or building name" },
  { group: "location", key: "address", label: "Street", type: "text", hint: "Street address", policyField: "LOC_ADDR" },
  { group: "location", key: "city", label: "City", type: "text", hint: "City", policyField: "LOC_CITY" },
  { group: "location", key: "state", label: "State", type: "text", hint: "Two-letter state code", ask: "the state each building is in", policyField: "LOC_ST" },
  { group: "location", key: "zip", label: "Zip", type: "text", hint: "Zip code", policyField: "LOC_ZIP" },
  { group: "location", key: "use", label: "Used for", type: "text", hint: "What the building is used for", policyField: "LOC_OCC" },
  { group: "location", key: "construction", label: "Construction", type: "text", hint: "What the building is made of", ask: "construction type", policyField: "LOC_CONST" },
  { group: "location", key: "year_built", label: "Year built", type: "year", hint: "Year the building was built", ask: "the year built", policyField: "LOC_YR_BLT" },
  { group: "location", key: "roof_year", label: "Roof year", type: "year", hint: "Year the roof was last replaced", policyField: "LOC_ROOF_YR" },
  { group: "location", key: "area_sqft", label: "Floor area", type: "number", hint: "Floor area in square feet", ask: "floor area", policyField: "LOC_SQFT" },
  { group: "location", key: "stories", label: "Stories", type: "number", hint: "Number of floors", policyField: "LOC_STORIES" },
  { group: "location", key: "sprinklers", label: "Sprinklers", type: "yesno", hint: "Whether the building has automatic sprinklers: yes, no, or partly if they protect only some of it. Leave out if the document has a question mark or a blank", ask: "whether the building has sprinklers", policyField: "LOC_SPRK_IND" },
  { group: "location", key: "building_value", label: "Building", type: "money", hint: "Insured value of the building", ask: "the building value", policyField: "LOC_BLDG_AMT" },
  { group: "location", key: "contents_value", label: "Contents", type: "money", hint: "Insured value of contents, stock and equipment", policyField: "LOC_CONT_AMT" },
  { group: "location", key: "bi_value", label: "Business income", type: "money", hint: "Insured business income or loss of income value", policyField: "LOC_BI_AMT" },
  { group: "location", key: "total_value", label: "Total", type: "money", hint: "Total insured value at the location", ask: "the insured values" },
  { group: "location", key: "coast_miles", label: "Miles to coast", type: "miles", hint: "Distance to the Atlantic or Gulf coast in miles, only if stated" },
  { group: "location", key: "flood_zone", label: "Flood zone", type: "text", hint: "FEMA flood zone, only if stated", policyField: "LOC_FLOOD_ZN" },

  { group: "claim", key: "date", label: "Date", type: "date", hint: "Date of loss" },
  { group: "claim", key: "line", label: "Line", type: "text", hint: "Property or General liability" },
  { group: "claim", key: "type", label: "Type", type: "text", hint: "fire, water, wind, theft, slip and fall, product, spoilage, equipment or other. Anything that burned or ignited is fire" },
  { group: "claim", key: "description", label: "What happened", type: "text", hint: "What happened, in the document's words" },
  { group: "claim", key: "paid", label: "Paid", type: "money", hint: "Amount paid" },
  { group: "claim", key: "reserved", label: "Reserved", type: "money", hint: "Amount reserved or outstanding" },
  { group: "claim", key: "incurred", label: "Incurred", type: "money", hint: "Paid plus reserved" },
  { group: "claim", key: "status", label: "Status", type: "text", hint: "Open or Closed" },

  { group: "lossrun", key: "insurer", label: "Insurer", type: "text", hint: "Insurer that issued the claims report" },
  { group: "lossrun", key: "valued_on", label: "Valued on", type: "date", hint: "Date the claims were valued" },
  { group: "lossrun", key: "period_from", label: "From", type: "date", hint: "First day of the earliest policy year the report covers" },
  { group: "lossrun", key: "period_to", label: "To", type: "date", hint: "Last day of the latest policy year the report covers" },
  { group: "lossrun", key: "total_incurred", label: "Total incurred, as stated", type: "money", hint: "Total incurred printed on the report" },
];

const byId = new Map(FIELDS.map((f) => [`${f.group}.${f.key}`, f]));

export function field(group: Group, key: string): Field {
  const f = byId.get(`${group}.${key}`);
  if (!f) throw new Error(`Unknown field ${group}.${key}`);
  return f;
}

export function factId(group: Group, index: number | null, key: string): string {
  return index === null ? `${group}.${key}` : `${group}.${index}.${key}`;
}

export const fieldsOf = (group: Group) => FIELDS.filter((f) => f.group === group);
