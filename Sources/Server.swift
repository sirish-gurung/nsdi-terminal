import Foundation

// Finds the development server for a folder, and whether one is already up.
enum DevServer {
    static func command(_ dir:URL) -> String? {
        func has(_ file:String) -> Bool { files.fileExists(atPath:dir.appendingPathComponent(file).path) }
        func runs(_ file:String) -> Bool { files.isExecutableFile(atPath:dir.appendingPathComponent(file).path) }
        if let data = try? Data(contentsOf:dir.appendingPathComponent("package.json")),
           let package = try? JSONSerialization.jsonObject(with:data) as? [String:Any],
           let scripts = package["scripts"] as? [String:Any],
           let script = ["dev","start","serve"].first(where:{ !((scripts[$0] as? String) ?? "").isEmpty }) {
            return manager(dir,package["packageManager"] as? String) + " run " + script
        }
        if has("bin/rails") { return runs("bin/dev") ? "bin/dev" : "bin/rails server" }
        if has("manage.py") {
            let python = [".venv/bin/python","venv/bin/python"].first(where:runs) ?? "python3"
            return python + " manage.py runserver"
        }
        return nil
    }

    // A package inside a monorepo keeps its lockfile in a parent folder.
    private static func manager(_ start:URL,_ declared:String?) -> String {
        let known = ["pnpm","yarn","bun","npm"]
        if let name = declared?.split(separator:"@").first.map(String.init), known.contains(name) { return name }
        let locks = [("pnpm-lock.yaml","pnpm"),("yarn.lock","yarn"),("bun.lock","bun"),("bun.lockb","bun"),("package-lock.json","npm")]
        var dir = start.standardizedFileURL
        while dir.path != "/" {
            for (file,name) in locks where files.fileExists(atPath:dir.appendingPathComponent(file).path) { return name }
            if files.fileExists(atPath:dir.appendingPathComponent(".git").path) { break }
            dir.deleteLastPathComponent()
        }
        return "npm"
    }

    // Includes servers started outside this app. Editors and AI tools also listen
    // from project folders, so only count the usual server runtimes.
    static func ports(_ dir:URL) throws -> [Int] {
        // Foundation drops /private from resolved paths, but lsof reports it.
        guard let real = realpath(dir.path,nil) else { return [] }
        defer { free(real) }
        let root = String(cString:real)
        let data = try inspect("/usr/sbin/lsof",["-nP","-iTCP","-sTCP:LISTEN","-d","cwd","-Fpcfn"],at:"/",emptyExit:true)
        var found = Set<Int>(), listening = [Int]()
        var runtime = false, inside = false, field = ""
        func finish() { if runtime && inside { found.formUnion(listening) } }
        for row in String(decoding:data,as:UTF8.self).split(separator:"\n") {
            let value = String(row.dropFirst())
            switch row.first {
            case "p":
                finish()
                listening = []; runtime = false; inside = false
            case "c":
                runtime = ["node","bun","deno","python","ruby","php"].contains { value.lowercased().hasPrefix($0) }
            case "f": field = value
            case "n":
                if field == "cwd" { inside = value == root || value.hasPrefix(root + "/") }
                else if let port = value.split(separator:":").last.flatMap({ Int($0) }) { listening.append(port) }
            default: break
            }
        }
        finish()
        return found.sorted()
    }

    static func find(_ path:String) throws -> [String:Any] {
        let dir = URL(fileURLWithPath:path)
        guard let command = command(dir) else { return [:] }
        return ["command":command,"ports":try ports(dir)]
    }
}
