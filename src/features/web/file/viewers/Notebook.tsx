import { MarkdownBody } from "../../../../shared/components/Markdown";
import { ViewerNotice } from "./Notice";
import type { FileSource } from "./source";

type Output = {
  output_type?: string;
  text?: string | string[];
  data?: Record<string, string | string[]>;
  ename?: string;
  evalue?: string;
};
type Cell = {
  cell_type?: string;
  source?: string | string[];
  outputs?: Output[];
  execution_count?: number | null;
};

const joined = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? value.join("") : (value ?? "");

/** One output of a code cell: its text, an error, or a PNG/JPEG picture. Other rich outputs show their plain-text form. */
function OutputView({ output }: { output: Output }) {
  const png = output.data?.["image/png"];
  const jpeg = output.data?.["image/jpeg"];
  if (png !== undefined || jpeg !== undefined) {
    return (
      <img
        alt=""
        className="max-w-full"
        src={`data:image/${png !== undefined ? "png" : "jpeg"};base64,${joined(png ?? jpeg).replace(/\s/g, "")}`}
      />
    );
  }
  const text =
    output.output_type === "error"
      ? `${output.ename ?? "Error"}: ${output.evalue ?? ""}`
      : joined(output.text ?? output.data?.["text/plain"]);
  return (
    <pre
      className={`code-view__plain font-mono ${output.output_type === "error" ? "text-error" : "text-ink-muted"}`}
    >
      {text}
    </pre>
  );
}

/** A Jupyter notebook: Markdown cells rendered, code cells as source with their outputs. The notebook is read as data, so none of it runs. */
export default function NotebookView({
  source,
  text,
}: {
  source: FileSource;
  text: string;
}) {
  let cells: Cell[];
  try {
    const parsed = JSON.parse(text) as { cells?: Cell[] };
    if (!Array.isArray(parsed.cells)) {
      throw new Error("it has no cells");
    }
    cells = parsed.cells;
  } catch (error) {
    return (
      <ViewerNotice
        source={source}
        title="Could not read this notebook"
        detail={error instanceof Error ? error.message : String(error)}
      />
    );
  }
  return (
    <div
      data-selectable
      className="mx-auto flex max-w-[860px] flex-col gap-4 px-6 py-6"
    >
      {cells.map((cell, i) =>
        cell.cell_type === "markdown" ? (
          <div key={i} className="text-[15px] leading-[1.65] text-ink">
            <MarkdownBody content={joined(cell.source)} />
          </div>
        ) : (
          <div key={i} className="flex flex-col gap-1.5">
            <pre className="code-view__plain rounded-md bg-sage-fill font-mono">
              {joined(cell.source)}
            </pre>
            {(cell.outputs ?? []).map((output, j) => (
              <OutputView key={j} output={output} />
            ))}
          </div>
        ),
      )}
    </div>
  );
}
