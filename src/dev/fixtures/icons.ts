import type { AgentIconCatalogue } from "../../types/hath";

/** Hath `GET /icons` as version 1 of the catalogue serves it: kept as its own literal, so the test that holds the app's checked-in copy to it is a real comparison. */
export function icons(): AgentIconCatalogue {
  return {
    version: 1,
    icons: [
      "briefcase", "building", "handshake", "chart", "target", "trophy", "megaphone",
      "graduation-cap", "book", "notebook", "flask", "calculator", "globe", "music", "palette", "leaf",
      "dollar", "wallet", "credit-card", "bank",
      "heart", "heart-pulse", "pill", "dumbbell", "stethoscope", "brain", "bed", "fork-knife",
      "house", "lightbulb", "key", "lock", "shield", "wrench", "gear", "cart", "gift",
      "calendar", "clock", "envelope", "chat", "phone", "camera", "film", "gamepad",
      "plane", "car", "map", "suitcase", "compass",
      "code", "terminal", "server", "database", "rocket", "bug", "puzzle", "cloud", "sparkles",
      "person", "people", "star", "flag", "folder", "document", "magnifier", "checklist", "inbox", "paw", "sun", "flame", "bolt", "scale",
    ],
  };
}
