import AppKit

// Finds the icon a project ships: its page's favicon, a conventional file, or a squarish logo.
enum ProjectIcon {
    private static let folders = ["","public","static","app","src/app","src","assets","src/assets","assets/images","public/icons","public/images"]
    private static let names = ["favicon.svg","favicon.png","favicon.ico","favicon-dark.png","favicon-light.png","favicon-32x32.png",
                                "icon.svg","icon.png","apple-touch-icon.png","logo.svg","logo.png"]

    static func find(_ project:Workspace) -> String? {
        var seen = Set<String>()
        for path in [project.path] + project.panes.map(\.path) where seen.insert(path).inserted {
            let dir = URL(fileURLWithPath:path)
            let usual = names.flatMap { name in folders.map { dir.appendingPathComponent($0).appendingPathComponent(name) } }
            for file in linked(dir) + usual {
                if let icon = render(file,inside:dir) { return icon }
            }
        }
        return nil
    }

    private static func linked(_ dir:URL) -> [URL] {
        var plain = [URL](), themed = [URL]()
        for page in ["index.html","public/index.html","src/index.html"] {
            let file = dir.appendingPathComponent(page)
            guard let html = try? String(contentsOf:file,encoding:.utf8) else { continue }
            for tag in matches("<link\\b[^>]*>",html) {
                guard let rel = attribute("rel",tag)?.lowercased().split(separator:" "), rel.contains("icon"),
                      var href = attribute("href",tag), !href.hasPrefix("//"), !href.contains(":") else { continue }
                href = href.replacingOccurrences(of:"%PUBLIC_URL%",with:"")
                href = String(href.prefix { $0 != "?" && $0 != "#" })
                href = href.removingPercentEncoding ?? href
                let bases = [file.deletingLastPathComponent(),dir.appendingPathComponent("public"),dir,dir.appendingPathComponent("static")]
                let found = bases.map { $0.appendingPathComponent(href) }
                // Icons limited to a light or dark theme come after the default one.
                if attribute("media",tag) == nil { plain += found } else { themed += found }
            }
        }
        return plain + themed
    }

    private static func matches(_ pattern:String,_ text:String,group:Int = 0) -> [String] {
        guard let regex = try? NSRegularExpression(pattern:pattern,options:.caseInsensitive) else { return [] }
        return regex.matches(in:text,range:NSRange(text.startIndex...,in:text)).compactMap {
            Range($0.range(at:group),in:text).map { String(text[$0]) }
        }
    }

    private static func attribute(_ name:String,_ tag:String) -> String? {
        matches("\\s\(name)\\s*=\\s*[\"']?([^\"'>]+)",tag,group:1).first
    }

    private static func render(_ file:URL,inside dir:URL) -> String? {
        let real = file.resolvingSymlinksInPath()
        guard real.path.hasPrefix(dir.resolvingSymlinksInPath().path + "/"),
              let info = try? real.resourceValues(forKeys:[.isRegularFileKey,.fileSizeKey]),
              info.isRegularFile == true, (1...4_000_000).contains(info.fileSize ?? 0),
              let image = NSImage(contentsOf:real), image.size.width > 0, image.size.height > 0,
              // Wide wordmarks are unreadable at this size.
              max(image.size.width,image.size.height) <= min(image.size.width,image.size.height) * 2.2 else { return nil }
        // The web view supports more of SVG than AppKit does.
        if real.pathExtension.lowercased() == "svg" {
            return (try? Data(contentsOf:real)).map { "data:image/svg+xml;base64," + $0.base64EncodedString() }
        }
        let side = 64
        guard let bitmap = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:side,pixelsHigh:side,bitsPerSample:8,samplesPerPixel:4,
                                            hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0),
              let context = NSGraphicsContext(bitmapImageRep:bitmap) else { return nil }
        let scale = CGFloat(side) / max(image.size.width,image.size.height)
        let size = NSSize(width:image.size.width * scale,height:image.size.height * scale)
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = context
        context.imageInterpolation = .high
        image.draw(in:NSRect(x:(CGFloat(side)-size.width)/2,y:(CGFloat(side)-size.height)/2,width:size.width,height:size.height))
        NSGraphicsContext.restoreGraphicsState()

        guard let png = bitmap.representation(using:.png,properties:[:]) else { return nil }
        return "data:image/png;base64," + png.base64EncodedString()
    }
}
