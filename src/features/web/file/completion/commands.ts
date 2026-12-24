import type { Completion } from "@codemirror/autocomplete";

const COMMANDS = [
  "alpha", "beta", "gamma", "delta", "epsilon", "theta", "lambda", "mu", "pi", "sigma", "phi", "omega",
  "begin{", "end{", "section{", "subsection{", "subsubsection{", "paragraph{", "label{", "ref{", "cite{", "caption{", "item", "textbf{", "textit{", "emph{", "underline{", "texttt{",
  "frac{", "sqrt{", "sum", "prod", "int", "lim", "infty", "partial", "nabla", "cdot", "times", "leq", "geq", "neq", "approx", "in", "subset", "cup", "cap", "to", "rightarrow", "Rightarrow", "leftrightarrow",
  "mathbb{", "mathcal{", "mathrm{", "mathbf{", "left(", "right)", "text{", "hat{", "bar{", "vec{", "dots", "ldots", "cdots",
  "usepackage{", "documentclass{", "title{", "author{", "date{", "maketitle", "tableofcontents", "includegraphics{", "input{", "newcommand{", "footnote{", "bibliography{", "hline", "newline", "quad", "qquad",
];

const ENVIRONMENTS = ["itemize", "enumerate", "equation", "align", "figure", "table", "tabular", "document", "abstract", "theorem", "proof", "verbatim", "center", "minipage"];

/** The backslash commands of LaTeX that are offered after `\`; a small fixed list, not a package index. */
export const LATEX_COMMANDS: readonly Completion[] = COMMANDS.map((name) => ({ label: `\\${name}`, type: "keyword" }));

/** `\begin{…}` for each common environment, closing itself with the matching `\end`. */
export const LATEX_ENVIRONMENTS: readonly Completion[] = ENVIRONMENTS.map((name) => ({ label: `\\begin{${name}}`, apply: `\\begin{${name}}\n\t\n\\end{${name}}`, type: "keyword", boost: 2 }));
