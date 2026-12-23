/** How long a repeat of the same window-open request is the same request. */
export const REQUEST_REPEAT_MS = 2_000;

type Seen = { opener: string; url: string; at: number };

/**
 * Makes one window-open request one tab: the engine can report the same request more than once (a script that asks again when it is told no, a chain of the same address), so
 * the opener asking for the same address within {@link REQUEST_REPEAT_MS} of the last time is the first request again.
 */
export function createPopupGate(): (opener: string, url: string, now: number) => boolean {
  let seen: Seen[] = [];
  return (opener, url, now) => {
    seen = seen.filter((entry) => now - entry.at < REQUEST_REPEAT_MS);
    if (seen.some((entry) => entry.opener === opener && entry.url === url)) {
      return false;
    }
    seen.push({ opener, url, at: now });
    return true;
  };
}
