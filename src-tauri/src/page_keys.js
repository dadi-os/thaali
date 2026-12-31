(() => {
  if (window.top !== window) return;
  // The browser-level chords, swallowed here and replayed in the app's own window, where the one shortcut table lives. Everything else reaches the page.
  const chords = __CHORDS__;
  // Held only in this closure: the app accepts a chord only when it carries this, so a page that calls the binding itself cannot press one.
  const nonce = __NONCE__;
  const mac = navigator.platform.startsWith("Mac");
  const bind = (payload) => { const f = globalThis[__BINDING__]; if (typeof f === "function") f(payload); };
  // An element shown full screen (a video) is told to the app, which gives this page the whole window for as long; the nonce is why a page cannot claim it by calling the binding.
  document.addEventListener("fullscreenchange", () => bind(JSON.stringify({ t: "fullscreen", on: document.fullscreenElement !== null, n: nonce })));
  window.addEventListener("keydown", (event) => {
    // AltGr reads as Control with Alt on Windows: that is typing, never a chord.
    if (!event.isTrusted || event.isComposing || event.getModifierState("AltGraph")) return;
    // With Alt (Option) held a letter key types another character, so the letter is read from the key's place.
    const key = event.altKey && /^Key[A-Z]$/.test(event.code) ? event.code.slice(3).toLowerCase() : event.key.toLowerCase();
    // Ctrl+Tab is Control on every platform; every other chord is Command on a Mac and Control elsewhere, alone.
    const tabbing = key === "tab" && event.ctrlKey && !event.metaKey;
    const modded = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (!tabbing && !modded) return;
    const combo = (tabbing ? "ctrl+" : "mod+") + (event.altKey ? "alt+" : "") + (event.shiftKey ? "shift+" : "") + key;
    if (!chords.includes(combo)) return;
    // Copy Tab Address is the app's only while no text is selected in a field of the page: with a selection, the page's own copy is wanted.
    if (combo === "mod+shift+c") {
      const a = document.activeElement;
      const field = a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA") && a.selectionStart !== a.selectionEnd;
      const editable = a && a.isContentEditable && String(getSelection()) !== "";
      if (field || editable) return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) {
      pressed = true;
      bind(JSON.stringify({ t: "key", key: combo, n: nonce }));
    }
  }, true);
  // A held key is one press: its repeats are swallowed above and never sent. The app is told when the key of a chord comes up, which is what ends the press.
  let pressed = false;
  window.addEventListener("keyup", (event) => {
    if (!event.isTrusted || !pressed) return;
    pressed = false;
    bind(JSON.stringify({ t: "key", key: "up", n: nonce }));
  }, true);
  // Cmd/Ctrl+Z is the page's: text undo, an editor, a canvas app. It goes to the app, which takes back its own last action, only when nothing in the page
  // could use it: no field that has been typed in or frame has focus (a custom element may hold one in a closed shadow root), and no handler of the page took the key.
  const edited = new WeakSet();
  window.addEventListener("input", (event) => {
    if (event.isTrusted) edited.add(event.composedPath()[0]);
  }, true);
  const typing = () => {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    if (document.designMode === "on") return true;
    if (!a) return false;
    if (/^(IFRAME|FRAME|OBJECT|EMBED)$/.test(a.tagName) || a.tagName.includes("-")) return true;
    return (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) && edited.has(a);
  };
  const handBack = () => bind(JSON.stringify({ t: "key", key: "mod+z", n: nonce }));
  // The app's Edit > Undo while this page has the keyboard: on a Mac the menu takes the chord, so no keydown arrives. The event's name is a secret of its own.
  window.addEventListener(__UNDO__, () => {
    if (typing()) document.execCommand("undo");
    else handBack();
  });
  window.addEventListener("keydown", (event) => {
    if (!event.isTrusted || event.isComposing || event.repeat || event.altKey || event.shiftKey || event.key.toLowerCase() !== "z") return;
    if (!(mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) || typing()) return;
    // After the page's own handlers have had it.
    setTimeout(() => {
      if (!event.defaultPrevented) handBack();
    }, 0);
  });
})();
