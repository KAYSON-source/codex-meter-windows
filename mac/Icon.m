#import <Cocoa/Cocoa.h>
int main(void) {
    @autoreleasepool {
        for (int s=16;s<=512;s*=2) for(int k=1;k<=2;k++) {
            int n=s*k;
            NSBitmapImageRep *b=[[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:n pixelsHigh:n bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
            [NSGraphicsContext setCurrentContext:[NSGraphicsContext graphicsContextWithBitmapImageRep:b]];
            CGContextScaleCTM(NSGraphicsContext.currentContext.CGContext,n/1024.,n/1024.);
            [[NSColor colorWithRed:.06 green:.24 blue:.22 alpha:1] setFill];
            [[NSBezierPath bezierPathWithRoundedRect:NSMakeRect(95,95,834,834) xRadius:190 yRadius:190] fill];
            [[NSColor colorWithRed:.69 green:.97 blue:.75 alpha:1] setFill];
            for(int i=0;i<3;i++)
                [[NSBezierPath bezierPathWithRoundedRect:NSMakeRect(260+i*190,258,125,190+i*155) xRadius:42 yRadius:42] fill];
            [NSGraphicsContext setCurrentContext:nil];
            [[b representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:[NSString stringWithFormat:@"Meter.iconset/icon_%dx%d%@.png",s,s,k==1?@"":@"@2x"] atomically:YES];
        }
    }
}
