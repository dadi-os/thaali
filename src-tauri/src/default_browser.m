#import <CoreServices/CoreServices.h>
#import <Foundation/Foundation.h>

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
