import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import type { NasCodeLanguages } from "../../../types/nas";
import { CODE_LANGUAGES_KEY, languageOf, reduceLanguageEvent, serverOf } from "./languages";

const languages = [
  { id: "typescript", name: "TypeScript", extensions: [".ts", ".tsx"], filenames: [] },
  { id: "ruby", name: "Ruby", extensions: [".rb"], filenames: ["Gemfile"] },
  { id: "dockerfile", name: "Dockerfile", extensions: [".dockerfile"], filenames: ["Dockerfile"] },
];

describe("the language a file is asked about in", () => {
  it("is what the box lists for its whole name or its extension, whatever the case of the extension, and nothing the box did not list", () => {
    expect(languageOf(languages, "/home/dadi/app/src/App.TSX")?.id).toBe("typescript");
    expect(languageOf(languages, "/home/dadi/app/Gemfile")?.id).toBe("ruby");
    expect(languageOf(languages, "/home/dadi/app/Dockerfile")?.id).toBe("dockerfile");
    expect(languageOf(languages, "/home/dadi/app/main.rs")).toBeNull();
    expect(languageOf(languages, "/home/dadi/app/Makefile")).toBeNull();
    expect(languageOf([], "/home/dadi/app/a.ts")).toBeNull();
  });
});

describe("the server that answers for a file", () => {
  it("is the one of the nearest project that holds it, in the file's language", () => {
    const servers = [
      { language: "typescript", root: "/home/dadi/app", state: "ready" as const },
      { language: "typescript", root: "/home/dadi/app/packages/ui", state: "starting" as const },
      { language: "ruby", root: "/home/dadi/app/packages/ui", state: "ready" as const },
      { language: "typescript", root: "/home/dadi/application", state: "failed" as const },
    ];
    expect(serverOf(servers, "typescript", "/home/dadi/app/packages/ui/src/a.ts")?.state).toBe("starting");
    expect(serverOf(servers, "typescript", "/home/dadi/app/src/a.ts")?.root).toBe("/home/dadi/app");
    expect(serverOf(servers, "typescript", "/home/dadi/other/a.ts")).toBeNull();
  });
});

describe("a code_language event", () => {
  const held = (): NasCodeLanguages => ({ languages, servers: [{ language: "typescript", root: "/home/dadi/app", state: "starting" }] });

  it("moves the server it names to its new state, adds one not yet listed, and drops one that stopped", () => {
    const client = new QueryClient();
    client.setQueryData(CODE_LANGUAGES_KEY, held());
    expect(reduceLanguageEvent(client, { type: "code_language", language: "typescript", root: "/home/dadi/app", state: "ready" })).toBe(true);
    expect(reduceLanguageEvent(client, { type: "code_language", language: "ruby", root: "/home/dadi/app", state: "failed", reason: "it ended" })).toBe(true);
    expect(client.getQueryData<NasCodeLanguages>(CODE_LANGUAGES_KEY)?.servers).toEqual([
      { language: "typescript", root: "/home/dadi/app", state: "ready" },
      { language: "ruby", root: "/home/dadi/app", state: "failed", reason: "it ended" },
    ]);
    reduceLanguageEvent(client, { type: "code_language", language: "typescript", root: "/home/dadi/app", state: "stopped" });
    expect(client.getQueryData<NasCodeLanguages>(CODE_LANGUAGES_KEY)?.servers.map((server) => server.language)).toEqual(["ruby"]);
  });

  it("is left to others when it is not one, and changes nothing before the box has said what it supports", () => {
    const client = new QueryClient();
    expect(reduceLanguageEvent(client, { type: "fs_changed", path: "/home/dadi/a.ts" })).toBe(false);
    expect(reduceLanguageEvent(client, { type: "code_language", language: "go", root: "/home/dadi/svc", state: "ready" })).toBe(true);
    expect(client.getQueryData(CODE_LANGUAGES_KEY)).toBeUndefined();
  });
});
