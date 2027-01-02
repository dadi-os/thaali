import { browserEngine } from "../../../shared/desktop/browser";

/** How far a page is scrolled, as Nas keeps it for a local tab. */
export type PageScroll = { x: number; y: number };

/** Where the page of the lit tab `tab` is scrolled now, or undefined when the page cannot say (it is gone, or will not run a script). */
export async function scrollOf(tab: string): Promise<PageScroll | undefined> {
  try {
    const at: unknown = JSON.parse(await browserEngine().evaluate(tab, "JSON.stringify({ x: Math.max(0, Math.round(scrollX)), y: Math.max(0, Math.round(scrollY)) })"));
    const { x, y } = (typeof at === "string" ? JSON.parse(at) : at) as Partial<PageScroll>;
    return typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
  } catch {
    return undefined;
  }
}

/** The script that puts a page just opened at `url` back where it was scrolled, once it has loaded; a page that went somewhere else (a redirect) is left at its top. */
export function restoreScript(url: string, scroll: PageScroll): string {
  return `(() => { const go = () => location.href === ${JSON.stringify(url)} && scrollTo(${Math.round(scroll.x)}, ${Math.round(scroll.y)}); document.readyState === "complete" ? go() : addEventListener("load", go, { once: true }); })()`;
}
