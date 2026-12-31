/**
 * STAND-IN for a location data service: flood zone and distance to the coast by address.
 * Insurers buy this from a vendor. Here it knows the sample addresses, and says so when it does not
 * know one. A broker is never asked for something Tarnfield can look up itself.
 */
export interface LocationData {
  flood_zone: string;
  coast_miles: number | null;
}

const BY_ZIP: Record<string, LocationData> = {
  "45404": { flood_zone: "X", coast_miles: null }, "43615": { flood_zone: "X", coast_miles: null }, "44302": { flood_zone: "X", coast_miles: null },
  "68127": { flood_zone: "X", coast_miles: null }, "68507": { flood_zone: "X", coast_miles: null },
  "46241": { flood_zone: "X", coast_miles: null }, "46168": { flood_zone: "X", coast_miles: null },
  "31401": { flood_zone: "X", coast_miles: 14 }, "29401": { flood_zone: "X", coast_miles: 3 }, "29577": { flood_zone: "AE", coast_miles: 0.2 },
  "29201": { flood_zone: "X", coast_miles: 102 }, "30901": { flood_zone: "X", coast_miles: 118 }, "28801": { flood_zone: "X", coast_miles: 245 },
  "44870": { flood_zone: "AE", coast_miles: null }, "43452": { flood_zone: "X", coast_miles: null },
  "27260": { flood_zone: "X", coast_miles: 178 }, "28601": { flood_zone: "X", coast_miles: 212 },
  "16505": { flood_zone: "X", coast_miles: null },
  "46805": { flood_zone: "X", coast_miles: null }, "47302": { flood_zone: "X", coast_miles: null },
  "43123": { flood_zone: "X", coast_miles: null }, "61109": { flood_zone: "X", coast_miles: null },
};

export const lookUpLocation = (zip: string | null): LocationData | null => (zip ? (BY_ZIP[zip.slice(0, 5)] ?? null) : null);
