/** The React Query key of Nas's browsing tree: groups, workspaces and tabs at one `rev`. */
export const WEB_TREE_KEY = ["nas", "web", "tree"] as const;

/** The prompts a tab is waiting on, oldest first. */
export const webPromptsKey = (tab: string) => ["nas", "web", "prompts", tab] as const;

/** Everything the downloads of every tab have reported, by download id. */
export const WEB_DOWNLOADS_KEY = ["nas", "web", "downloads"] as const;

/** The fill offer raised by the last field a tab's user focused. */
export const webFieldKey = (tab: string) => ["nas", "web", "field", tab] as const;
