import { useEffect, useRef } from "react";
import { subscribeOpenFile } from "../../../contexts/files";
import { QuickOpen } from "./QuickOpen";
import { useOpenFile } from "./useOpenFile";

/** What the file tabs need from the app frame, mounted once: it answers requests to open a box path (see `contexts/files`) and hosts quick open. */
export function FileHost() {
  const open = useOpenFile();
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => subscribeOpenFile(({ path, folder, line, background }) => void latest.current(path, folder, { background, line })), []);
  return <QuickOpen />;
}
