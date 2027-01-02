#import <Cocoa/Cocoa.h>
#import <QuartzCore/QuartzCore.h>
#import <objc/runtime.h>
#include <dlfcn.h>
#include <stdatomic.h>
#include <stddef.h>

/** Fades a page view in, from see-through to solid, with the interface's own easing. The view ends solid whatever interrupts the fade. */
void thaali_view_fade_in(void *webview, double seconds) {
  NSView *view = (__bridge NSView *)webview;
  if (view == nil || seconds <= 0) {
    return;
  }
  view.alphaValue = 0;
  [NSAnimationContext
      runAnimationGroup:^(NSAnimationContext *context) {
        context.duration = seconds;
        context.timingFunction = [CAMediaTimingFunction functionWithControlPoints:0.22:0.61:0.36:1.0];
        view.animator.alphaValue = 1;
      }
      completionHandler:^{
        view.alphaValue = 1;
      }];
}

/** The shadow of an overlay's cards: a view just under the overlay's, the same size, that takes no clicks. */
@interface DadiShadowView : NSView
@end

@implementation DadiShadowView
- (NSView *)hitTest:(NSPoint)point {
  return nil;
}
@end

static const char shadowKey = 0;

static CGColorRef solid(void) {
  static CGColorRef color = NULL;
  if (color == NULL) {
    color = CGColorCreateGenericGray(0, 1);
  }
  return color;
}

/**
 * Development builds: writes the window `webview` is in, as it is composited on screen (page views and overlays included), to a PNG at `path`. A window of
 * the app itself needs no permission. The function is looked up at run time: the SDK marks it unavailable, the system still has it.
 */
bool thaali_window_png(void *webview, const char *path) {
  NSView *view = (__bridge NSView *)webview;
  typedef CGImageRef (*CaptureFn)(CGRect, uint32_t, uint32_t, uint32_t);
  CaptureFn capture = (CaptureFn)dlsym(RTLD_DEFAULT, "CGWindowListCreateImage");
  if (view.window == nil || capture == NULL || path == NULL) {
    return false;
  }
  CGImageRef image = capture(CGRectNull, 1u << 3, (uint32_t)view.window.windowNumber, 1u << 0);
  if (image == NULL) {
    return false;
  }
  NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithCGImage:image];
  CGImageRelease(image);
  NSData *png = [rep representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
  return [png writeToFile:[NSString stringWithUTF8String:path] atomically:YES];
}

/**
 * Rounds the two bottom corners of a page's view by `radius` points (0: a plain rectangle again), so a page in a pane keeps the pane's shape. The layer
 * clips what is drawn in it, and the corners hold through every later move and resize of the view.
 */
void thaali_view_round(void *webview, double radius) {
  NSView *view = (__bridge NSView *)webview;
  if (view == nil) {
    return;
  }
  [CATransaction begin];
  [CATransaction setDisableActions:YES];
  view.wantsLayer = YES;
  view.layer.cornerRadius = MAX(0, radius);
  // A layer's own coordinates start at the bottom left unless its view is flipped.
  view.layer.maskedCorners = view.isFlipped ? (kCALayerMinXMaxYCorner | kCALayerMaxXMaxYCorner) : (kCALayerMinXMinYCorner | kCALayerMaxXMinYCorner);
  view.layer.masksToBounds = radius > 0;
  [CATransaction commit];
}

/**
 * Cuts an overlay's view to the cards it draws and casts their shadow. shapes: `count` groups of 6 (x, y, width, height, corner radius, opacity) in the view's
 * own coordinates, origin top left. A count of 0 makes the view a plain rectangle again and removes the shadow.
 */
void thaali_overlay_shape(void *webview, const double *shapes, size_t count, double shadowOpacity, double shadowBlur, double shadowDrop) {
  NSView *view = (__bridge NSView *)webview;
  if (view == nil) {
    return;
  }
  DadiShadowView *shadow = objc_getAssociatedObject(view, &shadowKey);
  [CATransaction begin];
  [CATransaction setDisableActions:YES];
  if (count == 0 || shapes == NULL) {
    view.layer.mask = nil;
    [shadow removeFromSuperview];
    objc_setAssociatedObject(view, &shadowKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    [CATransaction commit];
    return;
  }
  view.wantsLayer = YES;
  NSView *parent = view.superview;
  if (shadow == nil && parent != nil && shadowOpacity > 0) {
    shadow = [[DadiShadowView alloc] initWithFrame:view.frame];
    shadow.wantsLayer = YES;
    shadow.layer.masksToBounds = NO;
    objc_setAssociatedObject(view, &shadowKey, shadow, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  }
  CGRect bounds = view.bounds;
  CGFloat height = bounds.size.height;
  CALayer *mask = [CALayer layer];
  mask.frame = bounds;
  NSMutableArray<CALayer *> *casts = [NSMutableArray array];
  for (size_t i = 0; i < count; i++) {
    const double *s = shapes + i * 6;
    if (s[2] < 1 || s[3] < 1) {
      continue;
    }
    CGFloat radius = MAX(0, MIN(s[4], MIN(s[2], s[3]) / 2));
    float opacity = (float)MAX(0, MIN(1, s[5]));
    // A layer's own coordinates start at the bottom left unless its view is flipped.
    CGRect inView = CGRectMake(s[0], view.isFlipped ? s[1] : height - s[1] - s[3], s[2], s[3]);
    CGPathRef path = CGPathCreateWithRoundedRect(inView, radius, radius, NULL);
    CAShapeLayer *piece = [CAShapeLayer layer];
    piece.frame = bounds;
    piece.path = path;
    piece.fillColor = solid();
    piece.opacity = opacity;
    [mask addSublayer:piece];
    CGPathRelease(path);
    if (shadow != nil) {
      CGRect below = CGRectMake(s[0], height - s[1] - s[3], s[2], s[3]);
      CGPathRef outline = CGPathCreateWithRoundedRect(below, radius, radius, NULL);
      CALayer *cast = [CALayer layer];
      cast.frame = bounds;
      cast.shadowPath = outline;
      cast.shadowColor = solid();
      cast.shadowOpacity = (float)(shadowOpacity * opacity);
      cast.shadowRadius = shadowBlur;
      cast.shadowOffset = CGSizeMake(0, -shadowDrop);
      [casts addObject:cast];
      CGPathRelease(outline);
    }
  }
  view.layer.mask = mask;
  if (shadow != nil && parent != nil) {
    shadow.frame = view.frame;
    shadow.hidden = view.hidden;
    shadow.layer.sublayers = casts;
    [parent addSubview:shadow positioned:NSWindowBelow relativeTo:view];
  }
  [CATransaction commit];
}

/**
 * Sends `undo:` down the responder chain when the key window is not `mainWindow`, so the engine view of a sign-in popup or DevTools undoes its own text.
 * Answers whether it did; with no key window it does not.
 */
bool thaali_undo_outside(void *mainWindow) {
  NSWindow *key = NSApp.keyWindow;
  if (key == nil || key == (__bridge NSWindow *)mainWindow) {
    return false;
  }
  [NSApp sendAction:@selector(undo:) to:nil from:nil];
  return true;
}

static _Atomic uint64_t presses = 0;

/**
 * Counts presses for `thaali_presses`: a key going down that is not a held key repeating, and a menu being opened. A menu item's key equivalent fires again for every repeat of a held key
 * and the action it sends says nothing of that; the count read with the action does, since it only moves when something was pressed afresh.
 */
void thaali_watch_presses(void) {
  [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskKeyDown handler:^NSEvent *(NSEvent *event) {
    if (!event.isARepeat) {
      presses++;
    }
    return event;
  }];
  [NSNotificationCenter.defaultCenter addObserverForName:NSMenuDidBeginTrackingNotification object:nil queue:nil usingBlock:^(__unused NSNotification *note) {
    presses++;
  }];
}

uint64_t thaali_presses(void) {
  return presses;
}
