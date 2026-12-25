import AppKit

let root = URL(fileURLWithPath:CommandLine.arguments[1])
// Each row describes one horizontal run of the NSDI mark, from top to bottom.
let runs = [
    [18...22], [15...23], [13...24], [12...16, 21...24],
    [11...14, 22...24], [9...13, 22...24], [8...18, 22...24],
    [7...20, 22...24], [6...10, 16...24], [5...8, 11...13, 19...23],
    [4...6, 11...13, 20...22]
]

func drawMark(pixels: Int) {
    if pixels == 16 {
        // Keep the counters open and each colored dot visible at Finder's smallest size.
        let rows = [
            "   GG    ###    ",
            "   GG   ## #    ",
            "       ##  #    ",
            "     #######    ",
            "    ##   ###    ",
            "  ### #   # BB  ",
            "  ### #   # BB  ",
            "    ##   ###    ",
            "     #######    ",
            "       ##  #    ",
            "   RR   ## #    ",
            "   RR    ###    "
        ]
        for (y, row) in rows.enumerated() {
            for (x, cell) in row.enumerated() where cell != " " {
                let color: NSColor
                switch cell {
                case "G": color = .systemGreen
                case "B": color = .systemCyan
                case "R": color = .systemRed
                default: color = .white
                }
                color.setFill()
                NSRect(x: x, y: 13 - y, width: 1, height: 1).fill()
            }
        }
        return
    }
    func pixel(_ x: Int, _ y: Int) {
        let left = (x + 1) * pixels / 36
        let right = (x + 2) * pixels / 36
        let bottom = (33 - y) * pixels / 36
        let top = (34 - y) * pixels / 36
        NSRect(x: left, y: bottom, width: right - left, height: top - bottom).fill()
    }

    NSColor.white.setFill()
    for (row, spans) in runs.enumerated() {
        for span in spans {
            for x in span {
                pixel(x, row + 5)
                pixel(x, 26 - row)
            }
        }
    }

    func dot(_ x: Int, _ y: Int, _ color: NSColor) {
        color.setFill()
        for dx in -2...2 {
            for dy in -2...2 where abs(dx) + abs(dy) < 4 {
                pixel(x + dx, y + dy)
            }
        }
    }

    dot(9, 5, NSColor(srgbRed: 0.43, green: 0.91, blue: 0.33, alpha: 1))
    dot(27, 16, NSColor(srgbRed: 0.18, green: 0.72, blue: 1, alpha: 1))
    dot(9, 26, NSColor(srgbRed: 1, green: 0.35, blue: 0.29, alpha: 1))
}
for size in [16,32,128,256,512] {
    for factor in [1,2] {
        let px = size*factor
        let bitmap = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:px,pixelsHigh:px,bitsPerSample:8,
                                       samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,
                                       bytesPerRow:0,bitsPerPixel:0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:bitmap)
        let inset = CGFloat(px) / 16
        let tile = NSRect(x: inset, y: inset, width: 14 * inset, height: 14 * inset)
        NSColor(srgbRed: 0.04, green: 0.09, blue: 0.15, alpha: 1).setFill()
        NSBezierPath(roundedRect: tile, xRadius: 3 * inset, yRadius: 3 * inset).fill()
        drawMark(pixels: px)
        NSGraphicsContext.restoreGraphicsState()
        let name = "icon_\(size)x\(size)" + (factor == 2 ? "@2x" : "") + ".png"
        try bitmap.representation(using:.png,properties:[:])!.write(to:root.appendingPathComponent(name))
    }
}
