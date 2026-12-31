/** STAND-IN for the broker register: who may place business with Tarnfield. */
export interface Broker {
  name: string;
  domain: string;
  contact: string;
  email: string;
  appointed: number;
  states: string[];
}

export const BROKER_REGISTER: Broker[] = [
  { name: "Halden Brokerage", domain: "haldenbrokerage.example", contact: "Claire Donnelly", email: "claire.donnelly@haldenbrokerage.example", appointed: 2011, states: ["OH", "PA", "NE", "MI", "IN", "KY"] },
  { name: "Pike and Lowe", domain: "pikeandlowe.example", contact: "Dan Pruitt", email: "dan.pruitt@pikeandlowe.example", appointed: 2018, states: ["IN", "IL", "OH", "NC", "KY"] },
  { name: "Carrow Partners", domain: "carrowpartners.example", contact: "Simone Achterberg", email: "s.achterberg@carrowpartners.example", appointed: 2014, states: ["GA", "SC", "NC", "TN", "AL", "IN"] },
  { name: "Westmere Insurance", domain: "westmereinsurance.example", contact: "Luis Ferrand", email: "luis.ferrand@westmereinsurance.example", appointed: 2020, states: ["OH", "MI", "PA"] },
  { name: "Orchard Risk", domain: "orchardrisk.example", contact: "Beth Kowalczyk", email: "beth@orchardrisk.example", appointed: 2022, states: ["PA", "NY", "OH", "IL"] },
];

export function lookupBroker(email: string): Broker | null {
  const domain = email.split("@")[1]?.toLowerCase().trim() ?? "";
  return BROKER_REGISTER.find((b) => b.domain === domain) ?? null;
}
