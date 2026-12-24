import { MARK_WORD, type GitMark } from "./status";

const INK: Record<GitMark, string> = { modified: "var(--due-ink)", added: "var(--sage)", deleted: "var(--error)", conflict: "var(--error)" };
const LETTER: Record<GitMark, string> = { modified: "M", added: "A", deleted: "D", conflict: "!" };

/**
 * A git mark: a quiet letter in the mark's ink at the end of a row of the tree or the folder view. A folder shows the loudest mark of what is beneath it as a dot, so a long tree reads at a glance.
 * @param folder the mark is a roll-up for a folder
 */
export function GitMarkView({ mark, folder = false }: { mark: GitMark; folder?: boolean }) {
  return folder ? (
    <span role="img" aria-label={`${MARK_WORD[mark]} inside`} title={`${MARK_WORD[mark]} inside`} className="dot size-1.5 flex-none" style={{ background: INK[mark] }} />
  ) : (
    <span role="img" aria-label={MARK_WORD[mark]} title={MARK_WORD[mark]} className="w-3 flex-none text-center font-numeric text-[11px] font-medium" style={{ color: INK[mark] }}>
      {LETTER[mark]}
    </span>
  );
}
