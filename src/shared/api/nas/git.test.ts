import { describe, expect, it } from "vitest";
import { ApiError } from "../errors";
import type { Transport } from "../transport";
import { createNasClient } from "./index";
import { NasLink, type LinkDeps } from "./link";

/** A client whose box answers every request with `failure`. */
const failing = (failure: ApiError) => createNasClient({ request: () => Promise.reject(failure) } as unknown as Transport, "http://nas.dadi", new NasLink({} as LinkDeps));

describe("git routes a box may not have yet", () => {
  it("answers null for branches and staging when the box has no such route, so switching and staging are not offered", async () => {
    const older = failing(new ApiError("HTTP 404: 404 page not found", "http://nas.dadi", "r", 404));
    expect(await older.gitBranches("/home/dadi/app")).toBeNull();
    expect(await older.gitStaging("/home/dadi/app/a.ts")).toBeNull();
  });

  it("answers null for a hover when the box has no language servers yet, and keeps a server that is down as a failure", async () => {
    const older = failing(new ApiError("HTTP 404: 404 page not found", "http://nas.dadi", "r", 404));
    expect(await older.codeHover("/home/dadi/app/a.ts", 0, 3)).toBeNull();
    expect(await older.codeLanguages()).toBeNull();
    const down = failing(new ApiError('HTTP 503: {"error":{"type":"language_unavailable","message":"no server"}}', "http://nas.dadi", "r", 503));
    await expect(down.codeHover("/home/dadi/app/a.ts", 0, 3)).rejects.toBeInstanceOf(ApiError);
  });

  it("keeps the box's own refusals as failures", async () => {
    const notRepo = failing(new ApiError('HTTP 404: {"error":{"type":"not_a_repo","message":"not a git repository"}}', "http://nas.dadi", "r", 404));
    await expect(notRepo.gitBranches("/home/dadi/notes")).rejects.toBeInstanceOf(ApiError);
    const forbidden = failing(new ApiError('HTTP 403: {"error":{"type":"forbidden","message":"owner only"}}', "http://nas.dadi", "r", 403));
    await expect(forbidden.gitStaging("/home/dadi/app/a.ts")).rejects.toBeInstanceOf(ApiError);
  });
});
