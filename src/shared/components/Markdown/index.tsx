import "katex/dist/katex.min.css";
import { cloneElement, createElement, isValidElement, memo } from "react";
import type { HTMLAttributes, ReactNode } from "react";
import type { ElementContent } from "hast";
import type { Plugin, PluggableList } from "unified";
import type { Components as InlineComponents } from "react-markdown";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { defaultRehypePlugins, Streamdown } from "streamdown";
import type {
  CodeHighlighterPlugin,
  Components,
  ControlsConfig,
  DiagramPlugin,
  ExtraProps,
  PluginConfig,
} from "streamdown";
import type { ThemeInput } from "@streamdown/code";
import { createMathPlugin } from "@streamdown/math";
import type { MermaidConfig, createMermaidPlugin } from "@streamdown/mermaid";
import { normalizeMathDelimiters } from "../../lib/content/math";
import { logLine } from "../../lib/log";
import { parseFileHref } from "../../lib/content/fileLink";
import { FileLink } from "../Files/FileLink";
import { parseAgentHref } from "../../lib/content/agentLink";
import { parseTabHref } from "../../lib/content/tabLink";
import { ChatLink, PreviewLink } from "./ChatLink";
import { AgentLink } from "./AgentLink";
import { TabLink } from "./TabLink";

export interface MarkdownBodyProps {
  /** Markdown source to render. */
  content: string;
  /** Tighter spacing and body-size headings, for small panel text. */
  compact?: boolean;
}

/**
 * Markdown body rendered by Streamdown: GFM prose, KaTeX math (`$…$`, `\(…\)`, `$$…$$`,
 * `\[…\]`), Shiki-colored code with a copy button, Mermaid diagrams, and inline links
 * (favicon before blue text, full URL in a tooltip). Replies reach thaali whole, so it renders in static
 * mode without repairing unterminated syntax.
 */
export const MarkdownBody = memo(function MarkdownBody({ content, compact = false }: MarkdownBodyProps) {
  return (
    <Streamdown
      className={compact ? "chat-md chat-md--compact space-y-0" : "chat-md space-y-0"}
      mode="static"
      parseIncompleteMarkdown={false}
      plugins={plugins}
      rehypePlugins={rehypePlugins}
      components={components}
      controls={controls}
      lineNumbers={false}
      codeBlockMaxHeight={0}
    >
      {normalizeMathDelimiters(content)}
    </Streamdown>
  );
});

const DARK = "(prefers-color-scheme: dark)";

/** A `:root` token's current value. @throws When the token is not defined. */
function token(style: CSSStyleDeclaration, name: string): string {
  const value = style.getPropertyValue(name).trim();
  if (!value) {
    throw new Error(`theme token ${name} is not defined`);
  }
  return value;
}

/** Mermaid's base theme in thaali's current light or dark tokens. */
function mermaidTheme(): MermaidConfig {
  const style = getComputedStyle(document.documentElement);
  const font = '"Inter", sans-serif';
  return {
    theme: "base",
    darkMode: window.matchMedia(DARK).matches,
    fontFamily: font,
    themeVariables: {
      fontFamily: font,
      background: token(style, "--bone"),
      mainBkg: token(style, "--bone-raised"),
      primaryColor: token(style, "--bone-raised"),
      primaryTextColor: token(style, "--ink"),
      primaryBorderColor: token(style, "--sage-line"),
      secondaryColor: token(style, "--bone"),
      tertiaryColor: token(style, "--bone"),
      nodeBorder: token(style, "--sage-line"),
      lineColor: token(style, "--sage-deep"),
      textColor: token(style, "--ink"),
      edgeLabelBackground: token(style, "--bone"),
    },
  };
}

type MermaidPlugin = ReturnType<typeof createMermaidPlugin>;

let mermaidLoad: Promise<MermaidPlugin> | null = null;

/** Streamdown's Mermaid plugin, imported on the first diagram; a failed import is retried next time. */
function loadMermaid(): Promise<MermaidPlugin> {
  mermaidLoad ??= import("@streamdown/mermaid").then(
    (module) => module.createMermaidPlugin(),
    (err: unknown) => {
      mermaidLoad = null;
      throw err;
    },
  );
  return mermaidLoad;
}

/** Mermaid that loads with the first diagram and draws in the theme current at that moment. */
const mermaid: DiagramPlugin = {
  name: "mermaid",
  type: "diagram",
  language: "mermaid",
  getMermaid(initial?: MermaidConfig) {
    let config = initial;
    return {
      initialize(next: MermaidConfig) {
        config = next;
      },
      async render(id: string, source: string) {
        const plugin = await loadMermaid();
        return plugin.getMermaid({ ...config, ...mermaidTheme() }).render(id, source);
      },
    };
  },
};

/** Shiki themes for code, light then dark; the file viewer colors source in the same pair. */
const CODE_THEMES: [ThemeInput, ThemeInput] = ["vitesse-light", "vitesse-dark"];

let codeLoad: Promise<CodeHighlighterPlugin> | null = null;
let codeReady: CodeHighlighterPlugin | null = null;

/** Streamdown's Shiki plugin, imported with the first code block; a failed import is retried next time. */
function loadCode(): Promise<CodeHighlighterPlugin> {
  codeLoad ??= import("@streamdown/code").then(
    (module) => (codeReady = module.createCodePlugin({ themes: CODE_THEMES })),
    (err: unknown) => {
      codeLoad = null;
      throw err;
    },
  );
  return codeLoad;
}

/** The highlighter that has not loaded yet. @throws Always. */
function codeNotLoaded(): never {
  throw new Error("code highlighter is not loaded yet");
}

/**
 * Shiki that loads with the first code block: until then a block shows plain and is
 * colored when the import lands, as it would while a grammar loads.
 */
const code: CodeHighlighterPlugin = {
  name: "shiki",
  type: "code-highlighter",
  getThemes: () => CODE_THEMES,
  getSupportedLanguages: () => (codeReady ?? codeNotLoaded()).getSupportedLanguages(),
  supportsLanguage: (language) => (codeReady ?? codeNotLoaded()).supportsLanguage(language),
  highlight(options, callback) {
    if (codeReady !== null) {
      return codeReady.highlight(options, callback);
    }
    loadCode().then(
      (plugin) => {
        const result = plugin.highlight(options, callback);
        if (result !== null && callback) {
          callback(result);
        }
      },
      (err: unknown) => logLine("error", `code highlighter failed to load: ${String(err)}`, "markdown_code_load_failed"),
    );
    return null;
  },
};

/**
 * Streamdown's rehype chain with `file`, `tab` and `agent` added to the link protocols its sanitizer keeps, and its `harden` step left out:
 * harden blocks `file:` links outright, so a `file://` link would reach the `a` component as blocked text. The sanitizer's protocol
 * list still strips every scheme but http(s), mailto, `file`, `tab` and `agent`, and the `a` component turns a `file://` target into
 * a FileLink button (never an anchor), or plain text when it is not an absolute path.
 */
function withFileLinks(): PluggableList {
  const [sanitize, schema] = defaultRehypePlugins.sanitize as [Plugin, { protocols?: { href?: string[] } }];
  const protocols = { ...schema.protocols, href: [...(schema.protocols?.href ?? []), "file", "tab", "agent"] };
  return [defaultRehypePlugins.raw!, [sanitize, { ...schema, protocols }]];
}

const rehypePlugins = withFileLinks();

const plugins: PluginConfig = {
  code,
  math: createMathPlugin({ singleDollarTextMath: false, errorColor: "var(--error)" }),
  mermaid,
};

const controls: ControlsConfig = {
  code: false,
  table: false,
  image: false,
  mermaid: { copy: false, download: false, fullscreen: true, panZoom: true },
};

/** A tag rendered bare, so `.chat-md` alone styles it instead of Streamdown's defaults. */
function bare(tag: string) {
  return function Bare({ node: _node, ...props }: HTMLAttributes<HTMLElement> & ExtraProps) {
    return createElement(tag, props);
  };
}

const components: Components = {
  h1: bare("h1"),
  h2: bare("h2"),
  h3: bare("h3"),
  h4: bare("h4"),
  h5: bare("h5"),
  h6: bare("h6"),
  ul: bare("ul"),
  ol: bare("ol"),
  li: bare("li"),
  blockquote: bare("blockquote"),
  hr: bare("hr"),
  strong: bare("strong"),
  thead: bare("thead"),
  tbody: bare("tbody"),
  tr: bare("tr"),
  th: bare("th"),
  td: bare("td"),
  sup: bare("sup"),
  sub: bare("sub"),
  inlineCode: bare("code"),
  a({ href, children }) {
    if (!href) {
      return <span>{children}</span>;
    }
    if (parseTabHref(href) !== null) {
      return <TabLink href={href}>{children}</TabLink>;
    }
    if (parseAgentHref(href) !== null) {
      return <AgentLink href={href}>{children}</AgentLink>;
    }
    return parseFileHref(href) === null ? <ChatLink href={href}>{children}</ChatLink> : <FileLink href={href}>{children}</FileLink>;
  },
  table({ node: _node, ...props }) {
    return (
      <div className="chat-md__table">
        <table {...props} />
      </div>
    );
  },
  pre({ node, children }) {
    const block = isValidElement<Record<string, unknown>>(children)
      ? cloneElement(children, { "data-block": "true" })
      : children;
    const code = node!.children[0];
    const language = code?.type === "element" ? code.properties.className : undefined;
    if (Array.isArray(language) && language.includes("language-mermaid")) {
      return block;
    }
    return (
      <div className="chat-md__code relative" data-code-source={hastText(node!.children).replace(/\n$/, "")}>
        {block}
      </div>
    );
  },
};

/** Plain text of parsed markdown nodes and everything under them, e.g. a code block's source. */
function hastText(nodes: ElementContent[]): string {
  return nodes
    .map((n) => (n.type === "text" ? n.value : n.type === "element" ? hastText(n.children) : ""))
    .join("");
}

/** Longest source an inline preview parses; anything past it could never fit on one line. */
const INLINE_MAX = 1200;

export interface InlineMarkdownProps {
  /** Markdown source to preview. */
  content: string;
}

/**
 * One-line markdown preview. Inline marks (bold, italic, code) keep their styling and
 * blocks (paragraphs, headings, lists, code fences) run together as one line, so the
 * parent's CSS `truncate` clips rendered text instead of raw syntax. Renders spans
 * only, so it is safe inside buttons.
 */
export function InlineMarkdown({ content }: InlineMarkdownProps) {
  return (
    <span className="inline-md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={inlineComponents}>
        {content.slice(0, INLINE_MAX)}
      </ReactMarkdown>
    </span>
  );
}

/** A block flattened into the running line, spaced from the block after it. */
function Run({ children }: { children?: ReactNode }) {
  return <span>{children} </span>;
}

/** A container whose children are already runs. */
function Group({ children }: { children?: ReactNode }) {
  return <span>{children}</span>;
}

const inlineComponents: InlineComponents = {
  p: Run,
  h1: Run,
  h2: Run,
  h3: Run,
  h4: Run,
  h5: Run,
  h6: Run,
  li: Run,
  blockquote: Run,
  pre: Run,
  tr: Run,
  th: Run,
  td: Run,
  ul: Group,
  ol: Group,
  table: Group,
  thead: Group,
  tbody: Group,
  a: ({ href, children }) => <PreviewLink href={href}>{children}</PreviewLink>,
  img: ({ alt }) => (alt ? <span>{alt}</span> : null),
  hr: () => null,
  br: () => <span> </span>,
  input: () => null,
};
