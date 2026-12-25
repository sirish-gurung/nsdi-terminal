import AppKit
import ImageIO
import UniformTypeIdentifiers

struct Preferences: Codable {
    var theme: String
    var banner: String
    var photo: String
    var position: Int
    var greeting: String
    var name: String?
    var size: Int
    var compact: Bool
    var widgets: [String]
    var metrics: [String]
    var width: Int
    var clocks: [String]
    var duration: Int

    static let file = testing ? files.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".json")
                              : support.appendingPathComponent("appearance.json")
    static func read() throws -> Any {
        if !files.fileExists(atPath:file.path) { return [String:Any]() }
        return try JSONSerialization.jsonObject(with:Data(contentsOf:file))
    }
    static func write(_ input:Any) throws {
        let data = try JSONSerialization.data(withJSONObject:input)
        let prefs = try JSONDecoder().decode(Self.self,from:data)
        guard (prefs.photo.isEmpty || prefs.photo.hasPrefix("data:image/jpeg;base64,")),
              (10...24).contains(prefs.size), (1...120).contains(prefs.duration) else {
            throw Problem("Check the image, font size and focus duration.")
        }
        guard (prefs.name ?? "").count <= 40 else { throw Problem("Use a name of up to 40 characters.") }
        if !testing {
            try files.createDirectory(at:support,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        }
        try data.write(to:file,options:.atomic)
    }

    static func choosePicture() throws -> String? {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.image]
        panel.prompt = "Use banner"
        guard panel.runModal() == .OK, let path = panel.url else { return nil }
        return try picture(path)
    }

    static func picture(_ url:URL) throws -> String {
        let options = [kCGImageSourceCreateThumbnailFromImageAlways:true,
                       kCGImageSourceCreateThumbnailWithTransform:true,
                       kCGImageSourceThumbnailMaxPixelSize:2800] as CFDictionary
        guard let source = CGImageSourceCreateWithURL(url as CFURL,nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source,0,options),
              let data = NSBitmapImageRep(cgImage:image).representation(using:.jpeg,properties:[.compressionFactor:0.9])
        else { throw Problem("Choose a readable picture, such as a JPEG or PNG.") }
        return "data:image/jpeg;base64," + data.base64EncodedString()
    }
}
