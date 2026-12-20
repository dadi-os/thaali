#import <Cocoa/Cocoa.h>
#import <QuartzCore/QuartzCore.h>
#include <dlfcn.h>
#include <stdbool.h>
#include <stdio.h>
#include <stddef.h>

/** Implemented in layering.rs: whether a point (window coordinates, origin top left) belongs to the app's webview rather than to the page below it. */
extern bool thaali_layering_hit(double x, double y);

/** NSView.tag of the two views the page views must stay below (the vendored runtime reads it, see vendor/README.md item 5). */
#define THAALI_LAYER_TAG 0x44414449
#define THAALI_SCRIM_TAG 0x44414453

/** The container of the app's webview. Its mask shows the app everywhere except over the page's slot, and a click in the hole goes to the page below. */
@interface DadiUILayerView : NSView
@property(nonatomic) BOOL flippedLikeWindow;
@end

@implementation DadiUILayerView
- (NSInteger)tag {
  return THAALI_LAYER_TAG;
}
- (BOOL)isFlipped {
  return self.flippedLikeWindow;
}
- (NSView *)hitTest:(NSPoint)point {
  NSPoint local = [self convertPoint:point fromView:self.superview];
  double y = self.isFlipped ? local.y : self.bounds.size.height - local.y;
  if (!thaali_layering_hit(local.x, y)) {
    return nil;
  }
  return [super hitTest:point];
}
@end

/** Dims the live page under a modal. It takes no clicks. */
@interface DadiScrimView : NSView
@end

@implementation DadiScrimView
- (NSInteger)tag {
  return THAALI_SCRIM_TAG;
}
- (NSView *)hitTest:(NSPoint)point {
  return nil;
}
@end

static CGColorRef black(void) {
  static CGColorRef color = NULL;
  if (color == NULL) {
    color = CGColorCreateGenericGray(0, 1);
  }
  return color;
}

static DadiUILayerView *layerView = nil;
static DadiScrimView *scrimView = nil;

bool thaali_layering_install(void *webview) {
  NSView *view = (__bridge NSView *)webview;
  NSView *content = view.superview;
  if (content == nil) {
    return false;
  }
  if ([content isKindOfClass:[DadiUILayerView class]]) {
    return true;
  }
  NSRect frame = view.frame;
  scrimView = [[DadiScrimView alloc] initWithFrame:content.bounds];
  scrimView.wantsLayer = YES;
  scrimView.layer.backgroundColor = black();
  scrimView.hidden = YES;
  layerView = [[DadiUILayerView alloc] initWithFrame:content.bounds];
  layerView.flippedLikeWindow = content.isFlipped;
  layerView.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  layerView.wantsLayer = YES;
  [content addSubview:scrimView positioned:NSWindowAbove relativeTo:nil];
  [content addSubview:layerView positioned:NSWindowAbove relativeTo:nil];
  [view removeFromSuperview];
  [layerView addSubview:view];
  view.frame = frame;
  return true;
}

/** slot: 5 doubles (x, y, width, height, radius, origin top left) or NULL; shapes: `count` groups of 5; scrim: the dim, or below 0 for none. */
void thaali_layering_apply(const double *slot, const double *shapes, size_t count, double scrim, bool transparent) {
  if (layerView == nil) {
    return;
  }
  if (transparent) {
    // The app's webview is see-through: nothing is cut out or dimmed natively, the regions only decide where a click goes.
    layerView.layer.mask = nil;
    scrimView.hidden = YES;
    return;
  }
  [CATransaction begin];
  [CATransaction setDisableActions:YES];
  CGRect bounds = layerView.bounds;
  CGFloat height = bounds.size.height;
  // Paths are drawn with the origin at the bottom left, so a rectangle from the top is turned over.
  CGRect (^rectOf)(const double *) = ^CGRect(const double *s) {
    return CGRectMake(s[0], height - s[1] - s[3], s[2], s[3]);
  };

  CAShapeLayer *outside = [CAShapeLayer layer];
  outside.frame = bounds;
  outside.fillColor = black();
  outside.fillRule = kCAFillRuleEvenOdd;
  CGMutablePathRef outer = CGPathCreateMutable();
  CGPathAddRect(outer, NULL, CGRectMake(0, 0, bounds.size.width, height));
  if (slot != NULL) {
    CGPathAddRect(outer, NULL, rectOf(slot));
  }
  outside.path = outer;
  CGPathRelease(outer);

  CAShapeLayer *over = [CAShapeLayer layer];
  over.frame = bounds;
  over.fillColor = black();
  CGMutablePathRef inner = CGPathCreateMutable();
  for (size_t i = 0; i < count; i++) {
    const double *s = shapes + i * 5;
    CGRect r = rectOf(s);
    CGFloat radius = MIN(s[4], MIN(r.size.width, r.size.height) / 2);
    CGPathAddRoundedRect(inner, NULL, r, radius, radius);
  }
  over.path = inner;
  CGPathRelease(inner);

  CALayer *mask = [CALayer layer];
  mask.frame = bounds;
  [mask addSublayer:outside];
  [mask addSublayer:over];
  layerView.layer.mask = mask;

  if (scrim > 0 && slot != NULL) {
    CGRect r = rectOf(slot);
    scrimView.frame = r;
    scrimView.layer.opacity = (float)scrim;
    scrimView.hidden = NO;
  } else {
    scrimView.hidden = YES;
  }
  [CATransaction commit];
}

static CGColorRef savedBackground = NULL;

static void describe(CALayer *layer, int depth, NSMutableString *out) {
  CGFloat alpha = layer.backgroundColor == NULL ? 0 : CGColorGetAlpha(layer.backgroundColor);
  [out appendFormat:@"%s%s:%s:bg%.0f", depth == 0 ? "" : ",", object_getClassName(layer), layer.opaque ? "opaque" : "clear", alpha];
  if (depth < 4) {
    for (CALayer *sub in layer.sublayers) {
      describe(sub, depth + 1, out);
    }
  }
}

/** Makes the webview's own layer and the layer view see-through (or puts the webview's background back). Writes the layer tree it found into `out`. */
void thaali_layering_transparent(void *webview, bool on, char *out, size_t out_len) {
  NSView *view = (__bridge NSView *)webview;
  CALayer *layer = view.layer;
  if (layer == nil || layerView == nil) {
    snprintf(out, out_len, "no layer");
    return;
  }
  if (on) {
    if (savedBackground == NULL && layer.backgroundColor != NULL) {
      savedBackground = CGColorRetain(layer.backgroundColor);
    }
    layer.backgroundColor = NULL;
    layer.opaque = NO;
    layerView.layer.opaque = NO;
    layerView.layer.backgroundColor = NULL;
    layerView.layer.mask = nil;
  } else if (savedBackground != NULL) {
    layer.backgroundColor = savedBackground;
  }
  NSMutableString *tree = [NSMutableString string];
  describe(layer, 0, tree);
  snprintf(out, out_len, "%s", tree.UTF8String);
}

/** Puts a black scrim under the (transparent, empty) app view over the whole window, for `thaali_layering_probe_read` to look through to. */
void thaali_layering_probe_begin(void) {
  if (layerView == nil) {
    return;
  }
  scrimView.frame = layerView.bounds;
  scrimView.layer.opacity = 1;
  scrimView.hidden = NO;
}

/** Reads the window's centre pixel as "r,g,b,a" (0-255) and removes the probe scrim. Black means the app's webview let the scrim show through. */
bool thaali_layering_probe_read(char *out, size_t out_len) {
  scrimView.hidden = YES;
  NSWindow *window = layerView.window;
  typedef CGImageRef (*CaptureFn)(CGRect, uint32_t, uint32_t, uint32_t);
  // Looked up at run time: the SDK marks the function unavailable, the system still has it, and a window of the app itself needs no permission.
  CaptureFn capture = (CaptureFn)dlsym(RTLD_DEFAULT, "CGWindowListCreateImage");
  if (window == nil || capture == NULL) {
    snprintf(out, out_len, "no capture");
    return false;
  }
  CGImageRef image = capture(CGRectNull, 1u << 3, (uint32_t)window.windowNumber, 1u << 0);
  if (image == NULL) {
    snprintf(out, out_len, "no image");
    return false;
  }
  size_t w = CGImageGetWidth(image), h = CGImageGetHeight(image);
  unsigned char px[4] = {0, 0, 0, 0};
  CGColorSpaceRef space = CGColorSpaceCreateDeviceRGB();
  CGContextRef ctx = CGBitmapContextCreate(px, 1, 1, 8, 4, space, kCGImageAlphaPremultipliedLast);
  CGContextDrawImage(ctx, CGRectMake(-(CGFloat)(w / 2), -(CGFloat)(h / 2), (CGFloat)w, (CGFloat)h), image);
  CGContextRelease(ctx);
  CGColorSpaceRelease(space);
  CGImageRelease(image);
  snprintf(out, out_len, "%u,%u,%u,%u", px[0], px[1], px[2], px[3]);
  return true;
}
