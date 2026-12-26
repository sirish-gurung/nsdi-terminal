import AppKit

let root = URL(fileURLWithPath:CommandLine.arguments[1])
let logo = NSImage(contentsOfFile:"UI/nsdi.png")!
for size in [16,32,128,256,512] {
    for factor in [1,2] {
        let px = size*factor
        let bitmap = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:px,pixelsHigh:px,bitsPerSample:8,
                                       samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,
                                       bytesPerRow:0,bitsPerPixel:0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:bitmap)
        NSGraphicsContext.current?.imageInterpolation = .high
        let scale = CGFloat(px)/1024
        NSGraphicsContext.current?.cgContext.scaleBy(x:scale,y:scale)
        let tile = NSBezierPath(roundedRect:NSRect(x:52,y:52,width:920,height:920),xRadius:212,yRadius:212)
        NSGradient(starting:NSColor(srgbRed:0.09,green:0.19,blue:0.28,alpha:1),
                   ending:NSColor(srgbRed:0.01,green:0.04,blue:0.09,alpha:1))!.draw(in:tile,angle:-60)
        logo.draw(in:NSRect(x:48,y:48,width:928,height:928))
        NSGraphicsContext.restoreGraphicsState()
        let name = "icon_\(size)x\(size)" + (factor == 2 ? "@2x" : "") + ".png"
        try bitmap.representation(using:.png,properties:[:])!.write(to:root.appendingPathComponent(name))
    }
}
