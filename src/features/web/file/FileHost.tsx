import { useEffect, useRef } from "react";
import { subscribeOpenBox } from "../../../contexts/files";
import { QuickOpen } from "./QuickOpen";
import { useOpenBox } from "./useOpenBox";

/** What the file tabs need from the app frame, mounted once: it answers requests to open a box path (see `contexts/files`) and hosts quick open. */
export function FileHost() {
  const open = useOpenBox();
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => subscribeOpenBox(({ path, folder, background }) => void latest.current(path, folder, { background })), []);
  return <QuickOpen />;
}
