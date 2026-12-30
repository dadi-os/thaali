import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { patchOptimistic } from "./optimistic";

const KEY = ["list"] as const;
type Row = { id: string; done: boolean };

/** A write that is answered only when the test says so. */
function held() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const tick = (id: string) => (rows: Row[]) => rows.map((row) => (row.id === id ? { ...row, done: true } : row));
const done = (client: QueryClient) => client.getQueryData<Row[]>(KEY)!.map((row) => row.done);
const shown = () => new Promise((settled) => setTimeout(settled, 0));

function seeded(): QueryClient {
  const client = new QueryClient();
  client.setQueryData<Row[]>(KEY, [
    { id: "a", done: false },
    { id: "b", done: false },
  ]);
  return client;
}

describe("patchOptimistic", () => {
  it("takes back only the change that failed when a second was made meanwhile", async () => {
    const client = seeded();
    const [first, second] = [held(), held()];
    const one = patchOptimistic(client, KEY, tick("a"), () => first.promise);
    const two = patchOptimistic(client, KEY, tick("b"), () => second.promise);
    await shown();
    expect(done(client)).toEqual([true, true]);
    first.reject(new Error("HTTP 422"));
    await expect(one).rejects.toThrow("422");
    expect(done(client)).toEqual([false, true]);
    second.resolve();
    await two;
    expect(done(client)).toEqual([false, true]);
  });

  it("keeps a change shown over a read that lands before its write, and goes back to that read when the write fails", async () => {
    const client = seeded();
    const write = held();
    const pending = patchOptimistic(client, KEY, tick("a"), () => write.promise);
    await shown();
    // The service has not taken the tick yet, and says b is done now.
    await client.fetchQuery({
      queryKey: KEY,
      queryFn: () => [
        { id: "a", done: false },
        { id: "b", done: true },
      ],
    });
    expect(done(client)).toEqual([true, true]);
    write.reject(new Error("HTTP 502"));
    await expect(pending).rejects.toThrow("502");
    expect(done(client)).toEqual([false, true]);
  });

  it("stops applying a change once its write has settled", async () => {
    const client = seeded();
    await patchOptimistic(client, KEY, tick("a"), () => Promise.resolve());
    expect(done(client)).toEqual([true, false]);
    await client.fetchQuery({ queryKey: KEY, queryFn: () => [{ id: "a", done: false }] });
    expect(done(client)).toEqual([false]);
  });
});
