//! Keeps the computer awake while it is joined to dadi and on AC power, so idle sleep does not
//! drop the tunnel but an idle laptop on battery can still sleep.

/// StayAwake prevents idle system sleep for as long as it lives and the Mac is on AC power, and
/// releases the hold when dropped. On battery the hold is released, and it is taken again when
/// AC returns. The display may still sleep and a closed lid still sleeps the computer. Only
/// macOS holds anything today; elsewhere `hold` succeeds without preventing sleep.
pub struct StayAwake {
    #[cfg(target_os = "macos")]
    _watcher: macos::Watcher,
}

/// should_hold reports whether the idle-sleep hold applies for a providing power source name
/// (`IOPSGetProvidingPowerSourceType`). Only "AC Power" holds, which covers a desktop Mac
/// without a battery; "Battery Power" and "UPS Power" do not. When the source cannot be read
/// the hold is kept, as it was before the source mattered.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn should_hold(source: Option<&str>) -> bool {
    source.is_none_or(|s| s == "AC Power")
}

#[cfg(target_os = "macos")]
mod macos {
    use super::should_hold;
    use crate::logutil;
    use std::ffi::{c_char, c_void, CString};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{mpsc, Arc};
    use std::thread::JoinHandle;

    const ASSERTION_LEVEL_ON: u32 = 255;
    const UTF8: u32 = 0x0800_0100;

    #[link(name = "IOKit", kind = "framework")]
    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        static kCFRunLoopDefaultMode: *const c_void;
        fn CFStringCreateWithCString(alloc: *const c_void, c_str: *const c_char, encoding: u32) -> *const c_void;
        fn CFStringGetCString(s: *const c_void, buf: *mut c_char, size: isize, encoding: u32) -> u8;
        fn CFRelease(cf: *const c_void);
        fn CFRetain(cf: *const c_void) -> *const c_void;
        fn CFRunLoopGetCurrent() -> *const c_void;
        fn CFRunLoopAddSource(rl: *const c_void, source: *const c_void, mode: *const c_void);
        fn CFRunLoopRemoveSource(rl: *const c_void, source: *const c_void, mode: *const c_void);
        fn CFRunLoopRunInMode(mode: *const c_void, seconds: f64, return_after_source: u8) -> i32;
        fn CFRunLoopStop(rl: *const c_void);
        fn IOPMAssertionCreateWithName(kind: *const c_void, level: u32, name: *const c_void, id: *mut u32) -> i32;
        fn IOPMAssertionRelease(id: u32) -> i32;
        fn IOPSCopyPowerSourcesInfo() -> *const c_void;
        fn IOPSGetProvidingPowerSourceType(snapshot: *const c_void) -> *const c_void;
        fn IOPSNotificationCreateRunLoopSource(callback: extern "C" fn(*mut c_void), context: *mut c_void) -> *const c_void;
    }

    /// current_source is the providing power source name, or None when it cannot be read.
    pub fn current_source() -> Option<String> {
        unsafe {
            let info = IOPSCopyPowerSourcesInfo();
            if info.is_null() {
                return None;
            }
            let name = IOPSGetProvidingPowerSourceType(info);
            let mut buf = [0 as c_char; 64];
            let ok = !name.is_null() && CStringBuf::read(name, &mut buf);
            CFRelease(info);
            ok.then(|| std::ffi::CStr::from_ptr(buf.as_ptr()).to_string_lossy().into_owned())
        }
    }

    struct CStringBuf;
    impl CStringBuf {
        unsafe fn read(s: *const c_void, buf: &mut [c_char; 64]) -> bool {
            unsafe { CFStringGetCString(s, buf.as_mut_ptr(), buf.len() as isize, UTF8) != 0 }
        }
    }

    /// Holder lives on the watcher thread; the power callback reaches it through the context pointer.
    struct Holder {
        reason: CString,
        assertion: Option<u32>,
        holding: Option<bool>,
    }

    impl Holder {
        fn sync(&mut self) {
            let want = should_hold(current_source().as_deref());
            if self.holding == Some(want) {
                return;
            }
            self.holding = Some(want);
            if want {
                self.take();
            } else {
                self.release();
                logutil::emit_with("info", "sleep hold released: on battery power", Some("sleep_hold_released_battery"));
            }
        }

        fn take(&mut self) {
            let mut id = 0u32;
            let status = unsafe {
                let kind = CString::new("PreventUserIdleSystemSleep").expect("static name");
                let kind = CFStringCreateWithCString(std::ptr::null(), kind.as_ptr(), UTF8);
                let name = CFStringCreateWithCString(std::ptr::null(), self.reason.as_ptr(), UTF8);
                let status = IOPMAssertionCreateWithName(kind, ASSERTION_LEVEL_ON, name, &mut id);
                CFRelease(kind);
                CFRelease(name);
                status
            };
            if status != 0 {
                logutil::emit_with(
                    "error",
                    &format!("the computer may sleep and drop the connection: IOPMAssertionCreateWithName returned {status}"),
                    Some("sleep_assertion_failed"),
                );
                return;
            }
            self.assertion = Some(id);
            logutil::emit_with("info", "sleep hold taken: on AC power", Some("sleep_hold_taken_ac"));
        }

        fn release(&mut self) {
            if let Some(id) = self.assertion.take() {
                unsafe {
                    IOPMAssertionRelease(id);
                }
            }
        }
    }

    extern "C" fn on_power_change(context: *mut c_void) {
        unsafe { (*(context as *mut Holder)).sync() };
    }

    /// Watcher owns the thread whose run loop reacts to power-source changes; dropping it stops
    /// the loop, joins the thread and releases any assertion.
    pub struct Watcher {
        stop: Arc<AtomicBool>,
        run_loop: *const c_void,
        thread: Option<JoinHandle<()>>,
    }

    // The retained run loop is only used for CFRunLoopStop and CFRelease, both thread-safe.
    unsafe impl Send for Watcher {}

    impl Watcher {
        pub fn start(reason: &str) -> Result<Self, String> {
            let reason = CString::new(reason).map_err(|e| format!("invalid_request: {e}"))?;
            let stop = Arc::new(AtomicBool::new(false));
            let (ready_tx, ready_rx) = mpsc::channel::<Result<usize, String>>();
            let stop2 = stop.clone();
            let thread = std::thread::Builder::new()
                .name("thaali-power".into())
                .spawn(move || {
                    let mut holder = Box::new(Holder { reason, assertion: None, holding: None });
                    let source = unsafe {
                        IOPSNotificationCreateRunLoopSource(on_power_change, &mut *holder as *mut Holder as *mut c_void)
                    };
                    if source.is_null() {
                        let _ = ready_tx.send(Err("sleep_assertion_failed: no power source notification".into()));
                        return;
                    }
                    let run_loop = unsafe { CFRunLoopGetCurrent() };
                    unsafe {
                        CFRetain(run_loop);
                        CFRunLoopAddSource(run_loop, source, kCFRunLoopDefaultMode);
                    }
                    holder.sync();
                    let _ = ready_tx.send(Ok(run_loop as usize));
                    // Bounded ticks, so a stop that lands before the loop runs is still seen.
                    while !stop2.load(Ordering::Acquire) {
                        unsafe { CFRunLoopRunInMode(kCFRunLoopDefaultMode, 1.0, 0) };
                    }
                    unsafe {
                        CFRunLoopRemoveSource(run_loop, source, kCFRunLoopDefaultMode);
                        CFRelease(source);
                    }
                    holder.release();
                })
                .map_err(|e| format!("sleep_assertion_failed: {e}"))?;
            match ready_rx.recv() {
                Ok(Ok(run_loop)) => Ok(Self { stop, run_loop: run_loop as *const c_void, thread: Some(thread) }),
                Ok(Err(e)) => Err(e),
                Err(_) => Err("sleep_assertion_failed: power watcher exited".into()),
            }
        }
    }

    impl Drop for Watcher {
        fn drop(&mut self) {
            self.stop.store(true, Ordering::Release);
            unsafe { CFRunLoopStop(self.run_loop) };
            if let Some(t) = self.thread.take() {
                let _ = t.join();
            }
            unsafe { CFRelease(self.run_loop) };
        }
    }
}

#[cfg(target_os = "macos")]
impl StayAwake {
    /// hold asks the system to prevent idle sleep while on AC power, listing `reason` in
    /// `pmset -g assertions`. The hold follows the power source until the value is dropped.
    pub fn hold(reason: &str) -> Result<Self, String> {
        Ok(Self { _watcher: macos::Watcher::start(reason)? })
    }
}

#[cfg(not(target_os = "macos"))]
impl StayAwake {
    /// hold is a no-op on this platform.
    pub fn hold(_reason: &str) -> Result<Self, String> {
        Ok(Self {})
    }
}

#[cfg(test)]
mod decision_tests {
    use super::should_hold;

    #[test]
    fn holds_only_on_ac_or_unknown_source() {
        assert!(should_hold(Some("AC Power")));
        assert!(!should_hold(Some("Battery Power")));
        assert!(!should_hold(Some("UPS Power")));
        assert!(should_hold(None));
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::{macos, should_hold, StayAwake};
    use std::process::Command;

    fn listed(reason: &str) -> bool {
        let out = Command::new("pmset").args(["-g", "assertions"]).output().expect("pmset");
        String::from_utf8_lossy(&out.stdout).contains(reason)
    }

    #[test]
    fn hold_follows_the_current_power_source_and_releases_on_drop() {
        let reason = "thaali power test assertion";
        let expect = should_hold(macos::current_source().as_deref());
        let guard = StayAwake::hold(reason).expect("hold");
        assert_eq!(listed(reason), expect, "assertion should be listed exactly when on AC");
        drop(guard);
        assert!(!listed(reason), "assertion still listed after drop");
    }
}
