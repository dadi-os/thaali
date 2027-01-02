// macOS's own gate on the camera and the microphone, asked for the app before a page is given either.
#import <AVFoundation/AVFoundation.h>

// 1 when macOS lets the app use the microphone (`video` 0) or the camera (`video` 1), 0 when it refuses. When the app has never been asked, macOS
// asks now, with its own prompt, and this waits for the answer. Never on the main thread.
int thaali_media_access(int video) {
    AVMediaType type = video ? AVMediaTypeVideo : AVMediaTypeAudio;
    AVAuthorizationStatus status = [AVCaptureDevice authorizationStatusForMediaType:type];
    if (status == AVAuthorizationStatusAuthorized) {
        return 1;
    }
    if (status != AVAuthorizationStatusNotDetermined) {
        return 0;
    }
    dispatch_semaphore_t answered = dispatch_semaphore_create(0);
    __block BOOL granted = NO;
    [AVCaptureDevice requestAccessForMediaType:type completionHandler:^(BOOL ok) {
        granted = ok;
        dispatch_semaphore_signal(answered);
    }];
    dispatch_semaphore_wait(answered, DISPATCH_TIME_FOREVER);
    return granted ? 1 : 0;
}
