/** What a rendered HTML file may load: nothing from the network, only what the file itself carries. */
const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; media-src data: blob:; font-src data:; style-src 'unsafe-inline'"><base target="_blank">`;

/**
 * An HTML file's text as the document its rendered view draws, in a frame with no script, no form, no origin and no popups (`sandbox=""`): a policy that keeps it off the network and a base that sends
 * every link to a window the sandbox refuses, so a press on one goes nowhere. They go right after the doctype, where there is one, so a standards page stays one.
 */
export function pageDocument(html: string): string {
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  return doctype === null ? `${POLICY}${html}` : `${doctype[0]}${POLICY}${html.slice(doctype[0].length)}`;
}
