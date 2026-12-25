import Foundation

struct Sticky: Codable {
    struct Task: Codable {
        let text: String
        let done: Bool
    }
    let id: String
    let title: String
    let text: String
    let color: String
    let project: String
    let pinned: Bool
    let tasks: [Task]
}

struct Board: Codable {
    var notes: [Sticky] = []
    var until: Double = 0
    var remaining: Int = 1500
    var chime: String?

    static let file = testing ? files.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".json")
                              : support.appendingPathComponent("board.json")

    static func load() throws -> Board {
        if !files.fileExists(atPath:file.path) { return Board() }
        return try JSONDecoder().decode(Board.self,from:Data(contentsOf:file))
    }
    func save() throws {
        if testing { return try JSONEncoder().encode(self).write(to:Self.file,options:.atomic) }
        try files.createDirectory(at:support,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        try JSONEncoder().encode(self).write(to:Self.file,options:.atomic)
    }
}
