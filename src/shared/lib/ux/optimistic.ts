import { hashKey, matchQuery, type QueryClient, type QueryKey } from "@tanstack/react-query";

/** The changes shown under one query key that their service has not answered for, and what each query under it last held without them. */
type Showing = { applies: Array<(held: never) => unknown>; base: Map<string, unknown>; stop: () => void };

const showings = new WeakMap<QueryClient, Map<string, Showing>>();

/**
 * Shows a change in every cached query under `queryKey` at once, and keeps it shown over whatever is read from the service while its write is on its way: a read
 * that lands meanwhile has every change still waiting applied to it again, so `apply` must be safe to run twice. `apply` is given each value that has loaded, and returns it changed.
 * @returns what ends it, once the write has settled: `taken` false takes back this change and no other (what was last read, with the changes still waiting applied), and the queries are read again either way
 */
export async function showOptimistic<T>(client: QueryClient, queryKey: QueryKey, apply: (held: T) => T): Promise<(taken: boolean) => void> {
  await client.cancelQueries({ queryKey });
  const byKey = showings.get(client) ?? new Map<string, Showing>();
  showings.set(client, byKey);
  const hash = hashKey(queryKey);
  const applied = (showing: Showing, base: unknown) => showing.applies.reduce<unknown>((held, one) => one(held as never), base);
  let showing = byKey.get(hash);
  if (showing === undefined) {
    const made: Showing = {
      applies: [],
      base: new Map(),
      stop: client.getQueryCache().subscribe((event) => {
        // A read from the service, not a value set here: it is what the queries hold without the waiting changes.
        if (event.type !== "updated" || event.action.type !== "success" || event.action.manual === true || !matchQuery({ queryKey }, event.query)) {
          return;
        }
        made.base.set(event.query.queryHash, event.action.data);
        client.setQueryData(event.query.queryKey, applied(made, event.action.data));
      }),
    };
    byKey.set(hash, made);
    showing = made;
  }
  const mine = showing;
  for (const [key, held] of client.getQueriesData<T>({ queryKey })) {
    if (held !== undefined && !mine.base.has(hashKey(key))) {
      mine.base.set(hashKey(key), held);
    }
  }
  const change = apply as (held: never) => unknown;
  mine.applies.push(change);
  client.setQueriesData<T>({ queryKey }, (held) => (held === undefined ? held : apply(held)));
  let ended = false;
  return (taken) => {
    if (ended) {
      return;
    }
    ended = true;
    mine.applies.splice(mine.applies.indexOf(change), 1);
    if (!taken) {
      for (const query of client.getQueryCache().findAll({ queryKey })) {
        if (mine.base.has(query.queryHash)) {
          client.setQueryData(query.queryKey, applied(mine, mine.base.get(query.queryHash)));
        }
      }
    }
    if (mine.applies.length === 0) {
      mine.stop();
      byKey.delete(hash);
    }
    void client.invalidateQueries({ queryKey });
  };
}

/**
 * Shows a change in every cached query under `queryKey` at once (see {@link showOptimistic}), then runs `write` and resolves with its answer. A failed write takes
 * back that change alone and rethrows, so the caller can say why; the queries are read again afterwards either way.
 */
export async function patchOptimistic<T, R = unknown>(client: QueryClient, queryKey: QueryKey, apply: (held: T) => T, write: () => Promise<R>): Promise<R> {
  const settle = await showOptimistic(client, queryKey, apply);
  try {
    const answer = await write();
    settle(true);
    return answer;
  } catch (error) {
    settle(false);
    throw error;
  }
}
