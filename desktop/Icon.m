#import <Cocoa/Cocoa.h>

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 2) return 1;
        NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc]
            initWithBitmapDataPlanes:NULL pixelsWide:1024 pixelsHigh:1024
            bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSCalibratedRGBColorSpace
            bytesPerRow:0 bitsPerPixel:0];
        [NSGraphicsContext saveGraphicsState];
        NSGraphicsContext.currentContext = [NSGraphicsContext graphicsContextWithBitmapImageRep:bitmap];

        NSBezierPath *frame = [NSBezierPath bezierPathWithRoundedRect:NSMakeRect(91, 91, 842, 842) xRadius:180 yRadius:180];
        NSColor *navy = [NSColor colorWithSRGBRed:0.086 green:0.110 blue:0.173 alpha:1];
        NSColor *copper = [NSColor colorWithSRGBRed:0.953 green:0.682 blue:0.475 alpha:1];
        [navy setFill];
        [frame fill];

        NSBezierPath *wing = [NSBezierPath bezierPath];
        [wing moveToPoint:NSMakePoint(230, 351)];
        [wing lineToPoint:NSMakePoint(793, 749)];
        [wing lineToPoint:NSMakePoint(663, 445)];
        [wing lineToPoint:NSMakePoint(507, 433)];
        [wing lineToPoint:NSMakePoint(429, 267)];
        [wing lineToPoint:NSMakePoint(387, 403)];
        [wing closePath];
        [copper setFill];
        [wing fill];

        [NSGraphicsContext restoreGraphicsState];
        NSData *png = [bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
        return [png writeToFile:[NSString stringWithUTF8String:argv[1]] atomically:YES] ? 0 : 1;
    }
}
