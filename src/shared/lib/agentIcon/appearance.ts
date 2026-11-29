/** The hues, in oklch degrees, an agent's tile may take: the sage's own green and its earthy neighbours, from olive to tide. */
export const AGENT_HUES = [88, 104, 120, 136, 152, 168, 184, 200] as const;

/** FNV-1a over the name's UTF-16 units: stable across runs and builds, so an agent keeps its colour. */
function hash(name: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) {
    h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
  }
  return h >>> 0;
}

/** The tile hue of an agent: its name's hash picks one of {@link AGENT_HUES}. Colour is never stored. */
export function agentHue(name: string): number {
  return AGENT_HUES[hash(name) % AGENT_HUES.length]!;
}

/** The letters of an agent's first two words (`networking-specialist` is `NS`); words with no letter, such as the number in an id, are skipped. */
export function agentInitials(name: string): string {
  const words = name.split(/[^\p{L}]+/u).filter((word) => word !== "");
  return words
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("");
}
