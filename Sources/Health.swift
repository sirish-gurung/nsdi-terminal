import Foundation

// Run local queries off the main thread. Do not refresh the index, invoke
// a pager, fetch remote objects, or let a slow repository block the terminal.
func inspect(_ tool:String, _ args:[String], at directory:String, limit:Int=2_000_000, emptyExit:Bool=false) throws -> Data {
    let job = Process()
    job.executableURL = URL(fileURLWithPath:tool)
    job.currentDirectoryURL = URL(fileURLWithPath:directory)
    job.arguments = args
    job.standardInput = FileHandle.nullDevice
    job.standardError = FileHandle.nullDevice
    job.environment = ["PATH":"/usr/bin:/bin:/usr/sbin:/sbin","HOME":files.homeDirectoryForCurrentUser.path,
                       "LANG":"en_US.UTF-8","GIT_TERMINAL_PROMPT":"0","GIT_OPTIONAL_LOCKS":"0","GIT_NO_LAZY_FETCH":"1"]
    let pipe = Pipe()
    job.standardOutput = pipe
    try job.run()
    let timeout = DispatchWorkItem { if job.isRunning { job.terminate() } }
    DispatchQueue.global().asyncAfter(deadline:.now()+12,execute:timeout)
    defer {
        timeout.cancel()
        try? pipe.fileHandleForReading.close()
        if job.isRunning { job.terminate() }
    }
    var data = Data()
    while let block = try pipe.fileHandleForReading.read(upToCount:65536), !block.isEmpty {
        data.append(block)
        guard data.count<=limit else { throw Problem("This result is too large. Inspect it in your terminal.") }
    }
    job.waitUntilExit()
    guard job.terminationStatus==0 || (emptyExit && job.terminationStatus==1 && data.isEmpty) else { throw Problem("Could not read this repository. Check folder access and Git installation, then refresh.") }
    return data
}

struct Repository {
    let root: String

    static func discover(_ project:Workspace) -> [String] {
        let base = URL(fileURLWithPath:project.path)
        var found = Set<String>()
        let count = Workspace.sizes[project.layout] ?? 0
        // A saved pane can be inside a monorepo or point to a separate checkout.
        for path in [project.path] + project.panes.prefix(count).map(\.path) {
            var dir = URL(fileURLWithPath:path).resolvingSymlinksInPath().standardizedFileURL
            guard folder(dir) else { continue }
            while dir.path != "/" {
                if files.fileExists(atPath:dir.appendingPathComponent(".git").path) {
                    found.insert(dir.path)
                    break
                }
                dir.deleteLastPathComponent()
            }
        }
        for dir in children(base) where files.fileExists(atPath:dir.appendingPathComponent(".git").path) {
            found.insert(dir.resolvingSymlinksInPath().standardizedFileURL.path)
        }
        return found.sorted()
    }

    func git(_ args:[String], limit:Int=2_000_000) throws -> String {
        let options = ["--no-pager","--literal-pathspecs","-c","core.fsmonitor=false","-c","core.hooksPath=/dev/null",
                       "-c","color.ui=false","-c","submodule.recurse=false","-c","log.showSignature=false"]
        let bytes = try inspect("/usr/bin/git",options+args,at:root,limit:limit)
        return String(decoding:bytes,as:UTF8.self)
    }

    func status() throws -> [String:Any] {
        let output = try git(["status","--porcelain=v2","--branch","-z","--untracked-files=all"])
        var rows = output.split(separator:"\0").makeIterator()
        var summary:[String:Any] = ["root":root,"ahead":0,"behind":0,"branch":"","upstream":"","oid":""]
        var changes:[[String:String]] = []
        var count = 0
        while let line = rows.next() {
            if line.hasPrefix("# branch.") {
                let parts = line.dropFirst(9).split(separator:" ",maxSplits:1)
                if parts.count==2 {
                    switch parts[0] {
                    case "oid": summary["oid"] = String(parts[1])
                    case "head": summary["branch"] = String(parts[1])
                    case "upstream": summary["upstream"] = String(parts[1])
                    case "ab":
                        let numbers = parts[1].split(separator:" ")
                        if numbers.count==2 {
                            summary["ahead"] = Int(numbers[0].dropFirst()) ?? 0
                            summary["behind"] = Int(numbers[1].dropFirst()) ?? 0
                        }
                    default: break
                    }
                }
                continue
            }
            guard let kind=line.first, let fields = ["1":8,"2":9,"u":10,"?":1][String(kind)] else { continue }
            let columns = line.split(separator:" ",maxSplits:fields,omittingEmptySubsequences:false)
            guard columns.count==fields+1 else { throw Problem("Incomplete Git status. Try refreshing.") }
            let path = String(columns[fields])
            let old = kind=="2" ? String(rows.next() ?? "") : ""
            changes.append(["path":path,"old":old,"xy":kind=="?" ? "??":String(columns[1]),"type":String(kind)])
            count+=1
        }
        summary["count"] = count
        summary["files"] = Array(changes.prefix(1500))
        summary["conflicts"] = changes.filter{$0["type"]=="u"}.count
        if summary["branch"] as? String == "(detached)" {
            summary["branch"]="Detached " + String((summary["oid"] as? String ?? "").prefix(8))
        }
        return summary
    }

    func history(_ rev:String) throws -> [[String:Any]] {
        if rev=="HEAD" && (try? git(["rev-parse","--verify","HEAD"]))==nil { return [] }
        let format = "%H%x00%h%x00%an%x00%ct%x00%s%x00%D"
        let data = try git(["log","--no-show-signature","-n","75","-z","--format="+format,rev,"--"])
        let fields = data.components(separatedBy:"\0")
        return stride(from:0,to:fields.count-1,by:6).compactMap { i -> [String:Any]? in
            guard i+5 < fields.count else { return nil }
            return ["id":fields[i],"short":fields[i+1],"author":fields[i+2],"date":Double(fields[i+3]) ?? 0,
                    "subject":fields[i+4],"refs":fields[i+5]]
        }
    }

    func overview() throws -> [String:Any] {
        var result = try status()
        let directory = try git(["rev-parse","--absolute-git-dir"]).dropLast()
        let gitDir = URL(fileURLWithPath:String(directory))
        let fetch = gitDir.appendingPathComponent("FETCH_HEAD")
        if let date = try? fetch.resourceValues(forKeys:[.contentModificationDateKey]).contentModificationDate {
            result["fetched"] = date.timeIntervalSince1970
        }
        for (file,operation) in [("rebase-merge","Rebase"),("rebase-apply","Rebase / apply"),("MERGE_HEAD","Merge"),("CHERRY_PICK_HEAD","Cherry-pick"),("REVERT_HEAD","Revert"),("BISECT_LOG","Bisect")] where files.fileExists(atPath:gitDir.appendingPathComponent(file).path) {
            result["operation"]=operation
            break
        }
        let lines = try git(["for-each-ref","--sort=-committerdate","--format=%(refname:short)%00%(objectname)%00%(committerdate:unix)%00%(upstream:short)%00%(upstream:track,nobracket)%00%(HEAD)%00%(refname)%00%(symref)","refs/heads","refs/remotes"])
        var branches:[[String:Any]]=[]
        for line in lines.split(separator:"\n") {
            let f = line.split(separator:"\0",omittingEmptySubsequences:false)
            guard f.count==8 && f[7].isEmpty else { continue }
            branches.append(["name":String(f[0]),"id":String(f[1]),"date":Double(f[2]) ?? 0,
                             "upstream":String(f[3]),"track":String(f[4]),"current":f[5]=="*",
                             "remote":f[6].hasPrefix("refs/remotes/")])
        }
        result["branches"] = branches
        result["commits"] = try history("HEAD")
        let stashes = try git(["stash","list","-n","50","--format=%H%x00%gd%x00%ct%x00%s"])
        result["stashes"] = stashes.split(separator:"\n").compactMap { row -> [String:Any]? in
            let f = row.split(separator:"\0",omittingEmptySubsequences:false)
            guard f.count==4 else { return nil }
            return ["id":String(f[0]),"label":String(f[1]),"date":Double(f[2]) ?? 0,"subject":String(f[3])]
        }
        return result
    }

    func details(_ request:[String:Any]) throws -> Any {
        let action = request["kind"] as? String
        if action == "overview" { return try overview() }
        let options = ["--no-ext-diff","--no-textconv","--no-color","--stat","--patch","--unified=3"]
        if action=="file" {
            guard let path = request["file"] as? String, !path.isEmpty, !path.hasPrefix("/"),
                  !path.split(separator:"/").contains(".."), !path.utf8.contains(0) else { throw Problem("Invalid file path.") }
            let name = (path as NSString).lastPathComponent.lowercased()
            if name==".env" || name.hasPrefix(".env.") || ["id_rsa","id_ed25519"].contains(name) || ["key","p12","pem","pfx"].contains((name as NSString).pathExtension) {
                return "Sensitive file. Review its contents directly in your editor."
            }
            if request["mode"] as? String == "untracked" {
                let file = URL(fileURLWithPath:root).appendingPathComponent(path)
                let attrs = try file.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey])
                guard attrs.isRegularFile==true, attrs.isSymbolicLink==false,
                      file.resolvingSymlinksInPath().path.hasPrefix(root+"/") else { throw Problem("Preview is available for regular files inside the repository.") }
                guard (attrs.fileSize ?? 0) <= 450000 else { return "Large file. Open it in your editor." }
                let data = try Data(contentsOf:file)
                guard !data.contains(0), let content=String(data:data,encoding:.utf8) else { return "Binary file" }
                return content
            }
            let cached = request["mode"] as? String=="staged" ? ["--cached"]:[]
            return try git(["diff"]+options+cached+["--",path],limit:500000)
        }
        guard let hash=request["hash"] as? String, [40,64].contains(hash.count),
              hash.allSatisfy({$0.isHexDigit}) else { throw Problem("Invalid revision.") }
        if action=="history" { return try history(hash) }
        if action=="compare" { return try git(["diff"]+options+["HEAD",hash,"--"],limit:500000) }
        if action=="commit" { return try git(["show","--format=fuller","--no-show-signature"]+options+[hash,"--"],limit:500000) }
        if action=="stash" { return try git(["diff"]+options+[hash+"^1",hash,"--"],limit:500000) }
        throw Problem("Unknown Git view.")
    }
}

final class ProjectHealth {
    typealias Reply = (Any?,String?) -> Void
    private var allowed = Set<String>()
    func permits(_ root:String) -> Bool { allowed.contains(root) }
    private let workers: OperationQueue = {
        let q = OperationQueue()
        q.maxConcurrentOperationCount = 3
        q.qualityOfService = .utility
        return q
    }()

    func handle(_ input:[String:Any], projects:[Workspace], shells:[String:Shell], reply:@escaping Reply) throws {
        guard let kind=input["kind"] as? String else { throw Problem("Choose a health view.") }
        if kind=="ports" {
            let ids = shells.mapValues { $0.processID }
            return work(reply) { try Self.ports(ids) }
        }
        if kind=="server" {
            guard let path=input["path"] as? String, path.hasPrefix("/") else { throw Problem("Choose a project folder.") }
            return work(reply) { try DevServer.find(path) }
        }
        if kind=="scan" {
            let path = input["path"] as? String
            let targets = projects.filter { path == nil || $0.path == path }
            guard !targets.isEmpty else { return reply([String:Any](),nil) }
            var rows = [String:Any]()
            var pending = targets.count
            for project in targets {
                workers.addOperation {
                    let roots = Repository.discover(project)
                    let summaries:[[String:Any]] = roots.map { root in
                        do {
                            var state = try Repository(root:root).status()
                            state.removeValue(forKey:"files")
                            return state
                        } catch { return ["root":root,"error":error.localizedDescription] }
                    }
                    DispatchQueue.main.async {
                        self.allowed.formUnion(roots)
                        rows[project.path] = summaries
                        pending -= 1
                        if pending==0 { reply(rows,nil) }
                    }
                }
            }
            return
        }
        guard let root=input["root"] as? String, allowed.contains(root) else { throw Problem("Refresh project health first.") }
        return work(reply) { try Repository(root:root).details(input) }
    }

    private func work(_ reply:@escaping Reply,_ read:@escaping () throws->Any) {
        workers.addOperation {
            do {
                let result = try read()
                DispatchQueue.main.async { reply(result,nil) }
            } catch { DispatchQueue.main.async { reply(nil,error.localizedDescription) } }
        }
    }

    private static func ports(_ shells:[String:pid_t]) throws -> [String:[Int]] {
        guard !shells.isEmpty else { return [:] }
        let text = try inspect("/bin/ps",["-axo","pid=,ppid="],at:"/")
        var owners = Dictionary(uniqueKeysWithValues:shells.map{($1,$0)})
        var children = [pid_t:[pid_t]]()
        for row in String(decoding:text,as:UTF8.self).split(separator:"\n") {
            let pair = row.split(whereSeparator:{ $0.isWhitespace })
            if pair.count==2, let pid = pid_t(pair[0]), let parent = pid_t(pair[1]) {
                children[parent,default:[]].append(pid)
            }
        }
        var todo=Array(owners.keys)
        while let pid=todo.popLast() {
            for child in children[pid] ?? [] where owners[child]==nil {
                owners[child]=owners[pid]
                todo.append(child)
            }
        }
        let list = owners.keys.map(String.init).joined(separator:",")
        let data = try inspect("/usr/sbin/lsof",["-nP","-a","-p",list,"-iTCP","-sTCP:LISTEN","-Fpn"],at:"/",limit:300000,emptyExit:true)
        var ports = [String:Set<Int>]()
        var shell:String?
        for row in String(decoding:data,as:UTF8.self).split(separator:"\n") {
            if row.first=="p", let pid=pid_t(row.dropFirst()) { shell=owners[pid] }
            if row.first=="n", let shell, let end=row.split(separator:":").last,let port=Int(end) {
                ports[shell,default:[]].insert(port)
            }
        }
        return ports.mapValues{$0.sorted()}
    }
}
