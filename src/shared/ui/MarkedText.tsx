/** Props of {@link MarkedText}. */
export type MarkedTextProps = {
  text: string;
  /** Indices of `text` that matched what was typed, as `fuzzyMatch` reports them. */
  at: readonly number[];
};

/** `text` with the characters a search matched in full ink and heavier, and the rest as they were. */
export function MarkedText({ text, at }: MarkedTextProps) {
  if (at.length === 0) {
    return <>{text}</>;
  }
  const hit = new Set(at);
  const runs: Array<{ text: string; hit: boolean }> = [];
  [...text].forEach((char, index) => {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.hit === hit.has(index)) {
      last.text += char;
    } else {
      runs.push({ text: char, hit: hit.has(index) });
    }
  });
  return (
    <>
      {runs.map((run, index) => (run.hit ? <span key={index} className="font-semibold text-ink">{run.text}</span> : run.text))}
    </>
  );
}
