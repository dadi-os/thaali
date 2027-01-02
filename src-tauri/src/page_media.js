// Two things the engine as embedded gets wrong about a shared screen, put right in the page (every frame), because exam proctoring checks both.
//
// 1. A shared screen's track does not say what it is: `getSettings().displaySurface` is missing, where every browser says "monitor", and a proctor that
//    asks for the entire screen refuses a share it cannot tell is one. The track's own `deviceId` names what is captured (`screen:…`, `window:…`), so the
//    setting is filled in from that.
// 2. A proctoring extension picks the screen itself (`chrome.desktopCapture.chooseDesktopMedia`) and hands the page a source id for
//    `getUserMedia({ video: { mandatory: { chromeMediaSource: "desktop", chromeMediaSourceId } } })`. The engine cannot turn that id back into a source for
//    a view of the app's, and refuses the request. Without the id the same request is a plain screen share, which the app asks the person about and
//    gives the whole screen to (`display.rs`): so the id is left out.
!function () {
  "use strict";
  const track = window.MediaStreamTrack && window.MediaStreamTrack.prototype;
  if (track && typeof track.getSettings === "function") {
    const own = track.getSettings;
    track.getSettings = function getSettings() {
      const settings = own.call(this);
      if (this.kind === "video" && settings.displaySurface === undefined && typeof settings.deviceId === "string") {
        const kind = /^(screen|window):/.exec(settings.deviceId);
        if (kind) settings.displaySurface = kind[1] === "screen" ? "monitor" : "window";
      }
      return settings;
    };
  }
  const devices = window.MediaDevices && window.MediaDevices.prototype;
  if (devices && typeof devices.getUserMedia === "function") {
    const own = devices.getUserMedia;
    devices.getUserMedia = function getUserMedia(constraints) {
      const wanted = constraints && typeof constraints.video === "object" && constraints.video && constraints.video.mandatory;
      if (wanted && wanted.chromeMediaSource === "desktop" && wanted.chromeMediaSourceId !== undefined) {
        const { chromeMediaSourceId, ...rest } = wanted;
        constraints = { ...constraints, video: { ...constraints.video, mandatory: rest } };
      }
      return own.call(this, constraints);
    };
  }
}();
