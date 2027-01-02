/**
 * The states the fixture transport can put Thaali in, chosen with `?fixtures=<name>` on a
 * dev-server URL (see README "Visual loop"). Each one is a different answer from the same
 * typed fixtures, so every page can be looked at in every state without a box.
 */
export const SCENARIOS = [
  "normal",
  "loading",
  "offline",
  "connecting",
  "blip",
  "module-offline",
  "errors",
  "empty",
  "long",
  "many",
  "asking",
  "planner-busy",
  "planner-done",
  "planner-week",
  "planner-free",
  "planner-edges",
  "planner-states",
  "planner-tasks-error",
  "tasks-error",
  "nodes-rich",
  "nodes-many",
  "nodes-one",
  "nodes-none",
  "nodes-error",
  "errors-error",
  "refused",
  "ghar-stale",
  "ghar-1",
  "ghar-2",
  "ghar-3",
  "ghar-6",
  "ghar-12",
  "chat-rich",
  "live",
  "thinking",
  "web-empty",
  "web-fresh",
  "web-sparse",
  "web-states",
  "web-many",
  "web-agents",
  "web-folders",
  "web-files",
  "web-terminals",
  "web-no-agents",
  "web-down",
  "web-unsupported",
  "web-stale",
  "web-refused",
  "web-flaky",
  "web-viewer",
  "web-local",
  "web-busy",
  "nas-live",
  "web-command",
  "web-command-far",
  "web-composed",
  "find-slow",
  "find-indexing",
] as const;

/** One of {@link SCENARIOS}. */
export type Scenario = (typeof SCENARIOS)[number];

function isScenario(name: string): name is Scenario {
  return (SCENARIOS as readonly string[]).includes(name);
}

/**
 * The scenario the `fixtures` query parameter names, or null when it is absent.
 * @throws When the parameter names no scenario.
 */
export function readScenario(search: string): Scenario | null {
  const name = new URLSearchParams(search).get("fixtures");
  if (name === null) {
    return null;
  }
  if (!isScenario(name)) {
    throw new Error(`unknown fixtures scenario "${name}"; use one of ${SCENARIOS.join(", ")}`);
  }
  return name;
}
