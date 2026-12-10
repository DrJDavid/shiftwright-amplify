// Sample stores to try the app with: the hackathon's demo stores (packages/scenarios/fixtures), each a
// complete config with a team, a week of demand and rules. The JSON files load on the server only
// (src/lib/onboarding/server/samples.ts); this list is what the chooser shows.

export type SampleId = "austin" | "chicago" | "seattle" | "sf" | "restaurant";

export const SAMPLES: { id: SampleId; name: string; place: string; blurb: string }[] = [
  { id: "austin", name: "Store #0417", place: "Austin, TX", blurb: "Big-box store: 60 people, 7 departments, three truck days. Texas and federal rules." },
  { id: "chicago", name: "Store #1123", place: "Chicago, IL", blurb: "Big-box store: 63 people, with Chicago's Fair Workweek Ordinance." },
  { id: "seattle", name: "Store #2231", place: "Seattle, WA", blurb: "Big-box store: 66 people, with Seattle's Secure Scheduling Ordinance." },
  { id: "sf", name: "Store #3305", place: "San Francisco, CA", blurb: "Big-box store: 70 people, with San Francisco's Formula Retail Employee Rights Ordinances." },
  { id: "restaurant", name: "Harbor Grill #12", place: "Chicago, IL", blurb: "Restaurant: 32 people in the kitchen and front of house, with tipped servers and bartenders." },
];

export const isSampleId = (s: unknown): s is SampleId => SAMPLES.some((x) => x.id === s);
