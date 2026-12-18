// usage: node cdp.mjs <target url substring|first> <js expression | --shot file>
const [,, match, ...rest] = process.argv;
const list = await (await fetch("http://127.0.0.1:9333/json/list")).json();
const t = list.find(x => x.type==="page" && (match==="first" || x.url.includes(match)));
if (!t) { console.log("no target", list.map(x=>x.url)); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id=0; const pending=new Map();
ws.onmessage = m => { const d=JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id);} };
const send=(method,params={})=>new Promise(r=>{const i=++id;pending.set(i,r);ws.send(JSON.stringify({id:i,method,params}));});
await new Promise(r=>ws.onopen=r);
if (rest[0]==="--shot") {
  const r = await send("Page.captureScreenshot",{format:"png"});
  (await import("node:fs")).writeFileSync(rest[1], Buffer.from(r.result.data,"base64")); console.log("saved", rest[1]);
} else {
  const r = await send("Runtime.evaluate",{expression:rest.join(" "),awaitPromise:true,returnByValue:true});
  console.log(JSON.stringify(r.result?.result?.value ?? r.result ?? r.error));
}
process.exit(0);
