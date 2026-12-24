#import <AppKit/AppKit.h>
#import <CoreServices/CoreServices.h>
#import <Foundation/Foundation.h>
#import <objc/message.h>

// Whether this app is the default handler for https links: 1 yes, 0 no.
int thaali_is_default_browser(void) {
    @autoreleasepool {
        CFStringRef handler = LSCopyDefaultHandlerForURLScheme(CFSTR("https"));
        if (handler == NULL) {
            return 0;
        }
        NSString *mine = [[NSBundle mainBundle] bundleIdentifier];
        int is_default = [mine caseInsensitiveCompare:(__bridge NSString *)handler] == NSOrderedSame;
        CFRelease(handler);
        return is_default;
    }
}

// Asks Launch Services to make this app the handler of http and https; macOS shows its own confirmation.
// Returns 0 on success, else the OSStatus.
int thaali_set_default_browser(void) {
    @autoreleasepool {
        CFStringRef mine = (__bridge CFStringRef)[[NSBundle mainBundle] bundleIdentifier];
        OSStatus http = LSSetDefaultHandlerForURLScheme(CFSTR("http"), mine);
        OSStatus https = LSSetDefaultHandlerForURLScheme(CFSTR("https"), mine);
        return http != noErr ? (int)http : (int)https;
    }
}

// Makes this app the active one with `window` (an NSWindow, or NULL for the app's main window) in front and key. Activating the app is what
// brings it over the app that was in use and moves to the Space its window is on; ordering a window front does neither.
void thaali_bring_forward(void *window) {
    NSWindow *given = (__bridge NSWindow *)window;
    dispatch_async(dispatch_get_main_queue(), ^{
        NSApplication *app = [NSApplication sharedApplication];
        NSWindow *target = given;
        if (target == nil) {
            target = app.mainWindow;
        }
        if (target == nil) {
            for (NSWindow *candidate in app.windows) {
                if (candidate.canBecomeMainWindow) {
                    target = candidate;
                    break;
                }
            }
        }
        if (app.isHidden) {
            [app unhide:nil];
        }
        if (target.isMiniaturized) {
            [target deminiaturize:nil];
        }
        [target makeKeyAndOrderFront:nil];
        // macOS 14 replaced activateIgnoringOtherApps: with activate. `@available` would pull in a compiler-rt symbol this build does not link,
        // so the newer call is found at run time. The call that brought this here (a link opened from another app, a click on the Dock or
        // tray) is the user's, so the system grants it.
        SEL activate = NSSelectorFromString(@"activate");
        if ([app respondsToSelector:activate]) {
            ((void (*)(id, SEL))objc_msgSend)(app, activate);
        } else {
            [app activateIgnoringOtherApps:YES];
        }
    });
}
