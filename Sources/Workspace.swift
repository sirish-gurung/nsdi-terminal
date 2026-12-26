import Foundation

let files = FileManager.default
let codes = files.homeDirectoryForCurrentUser.appendingPathComponent("Documents/codes")
let dataRoot = files.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
let support = dataRoot.appendingPathComponent("NSDITerminal")
let settings = support.appendingPathComponent("workspaces.json")

struct Pane: Codable, Equatable {
    var name: String
    var path: String
    var command = ""
}

struct Workspace: Codable {
    var path: String
    var name: String
    var layout: String
    var panes: [Pane]
    var pinned = false
    var lastUsed: Double = 0

    static let sizes = ["single": 1, "columns": 2, "rows": 2, "trio": 3, "grid": 4]

    func validate() throws {
        guard let count = Self.sizes[layout], panes.count >= count, panes.count <= 4,
              !name.isEmpty else { throw Problem("Choose a layout and name your workspace.") }
        for pane in panes.prefix(count) {
            guard !pane.name.isEmpty, pane.path.hasPrefix("/"), folder(URL(fileURLWithPath: pane.path)) else {
                throw Problem("Choose an available folder for \(pane.name).")
            }
            guard ![pane.name, pane.command, pane.path].contains(where: {
                $0.unicodeScalars.contains(where: CharacterSet.controlCharacters.contains)
            }) else { throw Problem("Use one line per pane and command.") }
        }
    }
}

struct Problem: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

func folder(_ url: URL) -> Bool {
    var directory: ObjCBool = false
    return files.fileExists(atPath: url.path, isDirectory: &directory) && directory.boolValue
}

func children(_ root: URL) -> [URL] {
    let entries = (try? files.contentsOfDirectory(at: root, includingPropertiesForKeys: [.isDirectoryKey],
                                                 options: [.skipsHiddenFiles])) ?? []
    return entries.filter { folder($0) && !["node_modules","dist","build","vendor","coverage"].contains($0.lastPathComponent) }
        .sorted { $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent) == .orderedAscending }
}

func suggested(_ root: URL) -> Workspace {
    let dirs = children(root)
    func has(_ dir: URL, _ file: String) -> Bool {
        files.fileExists(atPath: dir.appendingPathComponent(file).path)
    }
    func project(_ dir: URL) -> Bool {
        ["package.json","Gemfile","requirements.txt","pyproject.toml","go.mod","Cargo.toml","index.html"].contains { has(dir, $0) }
    }
    let apps = dirs.filter(project)
    let base = !project(root) && apps.count == 1 ? apps[0] : root
    let candidates = base == root ? dirs : children(base)
    func find(_ names: [String]) -> URL? {
        for name in names {
            if let match = candidates.first(where: {
                let part = $0.lastPathComponent.lowercased()
                return part == name || part.hasSuffix("-" + name)
            }) { return match }
        }
        return nil
    }
    let front = find(["frontend","web","client","ui","website"])
    let back = find(["backend","api","server"])
    var panes = [Pane(name:"Development", path:base.path), Pane(name:"Shell", path:base.path)]
    if let backend = back, let frontend = front ?? (project(base) ? base : nil) {
        panes = [Pane(name:"Frontend", path:frontend.path), Pane(name:"Backend", path:backend.path)]
    } else if apps.count == 2 && !project(root) {
        panes = apps.map { Pane(name:$0.lastPathComponent, path:$0.path) }
    }
    return Workspace(path:root.path, name:root.lastPathComponent, layout:"columns", panes:panes)
}

struct Library: Codable {
    var saved: [String: Workspace] = [:]
    var added: [String] = []
    var hidden: [String] = []
    var order: [String]? // Optional so settings saved before ordering still load.

    static func load() throws -> Library {
        if !files.fileExists(atPath: settings.path) {
            let legacy = dataRoot.appendingPathComponent("ArcTerminal/workspaces.json")
            guard files.fileExists(atPath: legacy.path) else { return Library() }
            let imported = try JSONDecoder().decode(Self.self, from: Data(contentsOf: legacy))
            if !testing { try imported.persist() }
            return imported
        }
        return try JSONDecoder().decode(Self.self, from: Data(contentsOf: settings))
    }

    func persist() throws {
        if testing { return }
        try files.createDirectory(at: support, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        try encoder.encode(self).write(to: settings, options: .atomic)
    }

    func projects() -> [Workspace] {
        let scanned = children(codes).map(\.path)
        return Set(scanned + added + Array(saved.keys)).subtracting(hidden).sorted().map {
            saved[$0] ?? suggested(URL(fileURLWithPath: $0))
        }
    }

    // Removed projects that can be added back. Deleted folders are left out.
    func removed() -> [[String: String]] {
        hidden.map { URL(fileURLWithPath: $0) }.filter(folder).map {
            ["path": $0.path, "name": saved[$0.path]?.name ?? $0.lastPathComponent]
        }
    }
}
