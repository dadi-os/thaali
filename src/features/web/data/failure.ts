import { webErrorType } from "../../../shared/api/nas/web";

/** The words of a failure that a person can read: Nas's own message when it sent one, with its code. */
export function failureWords(error: unknown): string {
  const code = webErrorType(error);
  const message = error instanceof Error ? error.message.replace(/^HTTP \d+: /, "") : String(error);
  const text = /"message"\s*:\s*"([^"]*)"/.exec(message)?.[1] ?? message;
  return code === null ? text : `${text} (${code})`;
}

