/** A plan that comes with the app, for trying it out. Each opens as a new plan kept in this browser. */
export type SamplePlan = {
  /** Names it in the address, as `sample:` and the ID. */
  id: string;
  name: string;
  description: string;
  /** The text of its plan.json, loaded only when it is opened. */
  load: () => Promise<string>;
};

export const samplePlans: readonly SamplePlan[] = [
  {
    id: "mckeefry",
    name: "McKeefry house",
    description: "A timber-framed house in New Zealand, with an upper storey, garage, verandahs and shed",
    load: async () => (await import("../testData/McKeefry.json?raw")).default,
  },
];

/** Such as `sample:mckeefry`, as the address names a sample plan. */
export const sampleAddress = (sample: SamplePlan) => `sample:${sample.id}`;

/** The sample plan an address names, if any. */
export const sampleAt = (address: string | undefined) =>
  samplePlans.find((sample) => sampleAddress(sample) === address);
