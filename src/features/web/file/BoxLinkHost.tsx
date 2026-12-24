import { useEffect, useRef } from "react";
import { subscribeOpenBox } from "../../../contexts/files";
import { useOpenBox } from "./useOpenBox";

/** Answers the app's requests to open a box path (see `contexts/files`): mounted once in the app frame. Renders nothing. */
export function BoxLinkHost() {
  const open = useOpenBox();
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => subscribeOpenBox(({ path, folder, background }) => void latest.current(path, folder, { background })), []);
  return null;
}
