import { afterEach } from "vitest";

// A warning or error logged during a test fails it, so that React's warnings (such as two siblings with the same key)
// aren't missed. A test that expects one mocks the console method itself.
const logged: string[] = [];
for (const method of ["error", "warn"] as const) {
  const original = console[method];
  console[method] = (...args: unknown[]) => {
    logged.push(`console.${method}: ${args.map(String).join(" ")}`);
    original(...args);
  };
}

afterEach(() => {
  if (logged.length === 0) return;
  const messages = logged.splice(0);
  throw new Error(`The test logged:\n${messages.join("\n")}`);
});
