import Cocoa
import WebKit
import Carbon

if CommandLine.arguments.contains("--shell") { enterShell() }
let app = NSApplication.shared
let testing = CommandLine.arguments.contains("--check")
let ui = Bundle.main.resourceURL!.appendingPathComponent("UI")

final class Controller: NSObject, NSApplicationDelegate, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    var window: NSWindow!
    var browser: WKWebView!
    var library = Library()
    let station = Station()
    let alarm = FocusAlarm()
    let health = ProjectHealth()
    var workspaces: [Workspace] = []
    let desktop = Desktop()
    var shells: [String:Shell] = [:]
    var hotkey: EventHotKeyRef?
    var headerClick: HeaderClick!
    var ready = false
    var cachedSymbols: [String:String] = [:]

    func symbols() -> [String:String] {
        if !cachedSymbols.isEmpty { return cachedSymbols }
        var result: [String:String] = [:]
        for name in ["magnifyingglass","plus","arrow.clockwise","ellipsis","play.fill","star","star.fill",
                     "chevron.left.forwardslash.chevron.right","plus.rectangle","folder","terminal","pencil",
                     "rectangle","rectangle.split.2x1","rectangle.split.1x2","rectangle.split.2x2",
                     "square.grid.2x2.fill","note.text","sparkles","clock","arrow.right","arrow.up.right","arrow.counterclockwise","pause.fill","speaker.wave.2.fill","speaker.slash.fill","chevron.down","checkmark","pin.fill","trash","chevron.left","house","square.and.arrow.up","cpu","sidebar.left","xmark","arrow.up.left.and.arrow.down.right","arrow.down.right.and.arrow.up.left","slider.horizontal.3","sidebar.leading","plus.square","paintpalette","point.3.connected.trianglepath.dotted","point.topleft.down.to.point.bottomright.curvepath","arrow.triangle.branch","waveform.path.ecg","doc.on.doc","chevron.right","stop.fill","bubble.left.fill","asterisk"] {
            guard let image = NSImage(systemSymbolName:name, accessibilityDescription:nil) else { continue }
            let picture = NSImage(size:NSSize(width:64,height:64))
            picture.lockFocus()
            let scale = 60 / max(image.size.width, image.size.height)
            let size = NSSize(width:image.size.width * scale,height:image.size.height * scale)
            image.draw(in:NSRect(x:32-size.width/2,y:32-size.height/2,width:size.width,height:size.height))
            picture.unlockFocus()
            if let data = picture.tiffRepresentation, let png = NSBitmapImageRep(data:data)?.representation(using:.png,properties:[:]) {
                result[name] = png.base64EncodedString()
            }
        }
        cachedSymbols = result
        return result
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        for (title, items) in [
            ("NSDI Terminal", [("Hide NSDI Terminal","hide:","h"),("Quit NSDI Terminal","terminate:","q")]),
            ("Edit", [("Undo","undo:","z"),("Redo","redo:","Z"),("Cut","cut:","x"),
                      ("Copy","copy:","c"),("Paste","paste:","v"),("Select All","selectAll:","a")]),
            ("Window", [("Minimize","performMiniaturize:","m"),("Close","performClose:","w")])
        ] {
            let submenu = NSMenu(title:title)
            for (name, action, key) in items {
                submenu.addItem(withTitle:name, action:NSSelectorFromString(action), keyEquivalent:key)
            }
            menu.addItem(withTitle:title, action:nil, keyEquivalent:"").submenu = submenu
        }
        // The provider tabs have separate first responders. Keep the app's
        // navigation shortcuts available when an AI page has keyboard focus.
        let workspace = NSMenu(title:"Workspace")
        for (title,key) in [("Dashboard","1"),("Sticky notes","2"),("AI station","3"),("Project health","4"),
                            ("New sticky","n"),("Find project","k"),("Toggle sidebar","b")] {
            let command = workspace.addItem(withTitle:title,action:#selector(navigate(_:)),keyEquivalent:key)
            command.target = self
        }
        menu.addItem(withTitle:"Workspace",action:nil,keyEquivalent:"").submenu = workspace
        app.mainMenu = menu
        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(self, contentWorld:.page, name:"nsdi")
        browser = WKWebView(frame:.zero, configuration:config)
        browser.navigationDelegate = self
        browser.setValue(false, forKey:"drawsBackground")
        window = NSWindow(contentRect:NSRect(x:0,y:0,width:1100,height:740),
                          styleMask:[.titled,.closable,.miniaturizable,.resizable,.fullSizeContentView],
                          backing:.buffered, defer:false)
        window.title = "NSDI Terminal"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.appearance = NSAppearance(named:.darkAqua)
        window.backgroundColor = NSColor(calibratedRed:0.03,green:0.06,blue:0.09,alpha:1)
        window.minSize = NSSize(width:860,height:575)
        if let frame = NSScreen.main?.visibleFrame, !testing {
            window.setContentSize(NSSize(width:min(1520,frame.width * 0.94),height:min(980,frame.height * 0.92)))
        }
        window.isReleasedWhenClosed = false
        let root = NSView(frame:window.contentView!.bounds)
        browser.frame = root.bounds
        browser.autoresizingMask = [.width,.height]
        root.addSubview(browser)
        window.contentView = root
        headerClick = HeaderClick(window:window,browser:browser)
        station.update = { [weak self] key, host in
            self?.browser.callAsyncJavaScript("stationStatus(key,host)",arguments:["key":key,"host":host],in:nil,in:.page)
        }
        window.center()
        if !testing { window.setFrameAutosaveName("NSDIWindow") }
        if !testing {
            installShortcut()
            show()
        }
        browser.loadFileURL(ui.appendingPathComponent("index.html"), allowingReadAccessTo:ui)
    }

    @objc func navigate(_ item:NSMenuItem) {
        guard ready else { return }
        browser.callAsyncJavaScript("studioShortcut(key)",arguments:["key":item.keyEquivalent],in:nil,in:.page)
    }

    func installShortcut() {
        var spec = EventTypeSpec(eventClass:OSType(kEventClassKeyboard), eventKind:UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _,_,_ in
            (NSApp.delegate as? Controller)?.show()
            return noErr
        }, 1, &spec, nil, nil)
        RegisterEventHotKey(UInt32(kVK_ANSI_T), UInt32(controlKey | optionKey),
                            EventHotKeyID(signature:0x41524354,id:1), GetApplicationEventTarget(), 0, &hotkey)
    }

    func show() {
        app.activate(ignoringOtherApps:true)
        window.makeKeyAndOrderFront(nil)
        if ready { window.makeFirstResponder(browser); browser.evaluateJavaScript("focusSearch()") }
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard !shells.isEmpty else { return .terminateNow }
        let alert = NSAlert()
        alert.messageText = "Quit NSDI Terminal and end \(shells.count) live terminal(s)?"
        alert.informativeText = "Close the window with ⌘W to keep shells and servers running in the background."
        alert.addButton(withTitle:"Keep running")
        alert.addButton(withTitle:"Quit and stop terminals")
        return alert.runModal() == .alertSecondButtonReturn ? .terminateNow : .terminateCancel
    }

    func applicationWillTerminate(_ notification: Notification) {
        stopAll()
    }

    func stopAll() {
        for shell in shells.values { shell.stop() }
        shells.removeAll()
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        station.container.isHidden = true
        stopAll()
        ready = false
        webView.reload()
    }

    func start(_ input: [String:Any]) throws -> String {
        let data = try JSONSerialization.data(withJSONObject:input["pane"] as Any)
        let pane = try JSONDecoder().decode(Pane.self, from:data)
        let check = Workspace(path:pane.path,name:pane.name,layout:"single",panes:[pane])
        try check.validate()
        let id = UUID().uuidString
        shells[id] = try Shell(pane:pane, columns:input["cols"] as? Int ?? 80, rows:input["rows"] as? Int ?? 24,
            output: { [weak self] data, done in
                guard let self, self.shells[id] != nil else { return done() }
                self.browser.callAsyncJavaScript("return await receive(id, bytes)",
                    arguments:["id":id,"bytes":data.base64EncodedString()], in:nil, in:.page) { _ in done() }
            }, exited: { [weak self] in
                self?.shells[id] = nil
                self?.browser.callAsyncJavaScript("shellEnded(id)",arguments:["id":id],in:nil,in:.page)
            })
        return id
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        show()
        return false
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.isFileURL == true && action.request.url?.path == ui.appendingPathComponent("index.html").path ? .allow : .cancel)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler reply: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let input = message.body as? [String:Any],
              let action = input["action"] as? String else { return reply(nil,"Unknown request") }
        do {
            if action == "load" {
                // Checks never write to disk, so keep their changes in memory.
                if !testing || !ready { library = try Library.load() }
                ready = true
                workspaces = library.projects()
                if testing && (CommandLine.arguments.contains("--health") || CommandLine.arguments.contains("--server") || CommandLine.arguments.contains("--sidebar")),let testFolder = ProcessInfo.processInfo.environment["NSDI_FIXTURE"] {
                    let folder = URL(fileURLWithPath:testFolder)
                    workspaces = ([suggested(folder)] + children(folder).map(suggested)).filter { !library.hidden.contains($0.path) }
                }
                let data = try JSONEncoder().encode(workspaces)
                reply(["testing":testing,"projects":try JSONSerialization.jsonObject(with:data),"removed":library.removed(),"order":library.order ?? [],
                       "home":files.homeDirectoryForCurrentUser.path, "shortcut":hotkey != nil, "symbols": symbols()],nil)
                return
            }
            if action == "drag" {
                headerClick.drag()
                return reply(true,nil)
            }
            let id = input["id"] as? String ?? ""
            switch action {
            case "health":
                try health.handle(input,projects:workspaces,shells:shells,reply:reply)
                return
            case "icons":
                let projects = workspaces
                DispatchQueue.global(qos:.userInitiated).async {
                    var icons: [String:String] = [:]
                    for project in projects { icons[project.path] = ProjectIcon.find(project) }
                    DispatchQueue.main.async { reply(icons,nil) }
                }
                return
            case "revealGit":
                guard let root = input["root"] as? String,let file = input["file"] as? String,
                      health.permits(root), !file.isEmpty, !file.hasPrefix("/"), !file.split(separator:"/").contains("..") else {
                    throw Problem("Refresh Git and select a file first.")
                }
                NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath:root).appendingPathComponent(file)])
                return reply(true,nil)
            case "copyGit":
                guard let value = input["value"] as? String, !value.isEmpty else { throw Problem("Select a value to copy.") }
                NSPasteboard.general.clearContents()
                return reply(NSPasteboard.general.setString(value,forType:.string),nil)
            case "link":
                guard let text = input["url"] as? String, let url = URL(string:text),
                      ["http","https"].contains(url.scheme?.lowercased() ?? ""), url.host != nil else {
                    throw Problem("That link can't be opened.")
                }
                if testing { return reply(url.absoluteString,nil) }
                guard NSWorkspace.shared.open(url) else { throw Problem("Could not open your default browser.") }
                return reply(true,nil)
            case "preferences":
                return reply(try Preferences.read(),nil)
            case "customize":
                try Preferences.write(input["preferences"] as Any)
                return reply(true,nil)
            case "picture":
                return reply(try Preferences.choosePicture(),nil)
            case "desktop":
                try desktop.launch(input["provider"] as? String ?? "",beside:window,reply:reply)
                return
            case "restoreWindow":
                desktop.restore(window)
                return reply(true,nil)
            case "tilingPermission":
                NSWorkspace.shared.open(URL(string:"x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")!)
                return reply(true,nil)
            case "board":
                let state = try Board.load()
                alarm.sync(state)
                let data = try JSONEncoder().encode(state)
                return reply(try JSONSerialization.jsonObject(with:data),nil)
            case "storeBoard":
                let data = try JSONSerialization.data(withJSONObject:input["board"] as Any)
                let state = try JSONDecoder().decode(Board.self,from:data)
                try state.save()
                alarm.sync(state)
                return reply(true,nil)
            case "chimes":
                return reply(FocusAlarm.sounds.filter { NSSound(named:NSSound.Name($0)) != nil },nil)
            case "previewChime":
                return reply(alarm.play(input["name"] as? String ?? ""), nil)
            case "alarmStatus" where testing:
                return reply(["completed":alarm.completions,"alerts":alarm.alerts,"started":alarm.started],nil)
            case "clickHeader" where testing:
                guard let x = input["x"] as? Double, let y = input["y"] as? Double else { throw Problem("Missing click position.") }
                headerClick.simulate(from:NSPoint(x:x,y:y),to:NSPoint(x:x+(input["drag"] as? Double ?? 0),y:y),
                                     clicks:input["clicks"] as? Int ?? 1)
                return reply(true,nil)
            case "headerToggles" where testing:
                return reply(headerClick.toggles,nil)
            case "headerDrags" where testing:
                return reply(headerClick.drags,nil)
            case "station":
                guard let key = input["provider"] as? String, !key.isEmpty else {
                    if !station.container.isHidden {
                        station.container.isHidden = true
                        window.makeFirstResponder(browser)
                    }
                    return reply(true,nil)
                }
                guard let x = input["x"] as? Double, let y = input["y"] as? Double,
                      let width = input["width"] as? Double, let height = input["height"] as? Double else {
                    throw Problem("Missing station size.")
                }
                try station.show(key,rect:NSRect(x:x,y:y,width:width,height:height),parent:window.contentView!)
                return reply(true,nil)
            case "provider":
                station.command(input["command"] as? String ?? "")
                return reply(true,nil)
            case "start": return reply(try start(input),nil)
            case "input":
                if let text = input["text"] as? String { shells[id]?.send(Data(text.utf8)) }
                return reply(true,nil)
            case "resize":
                if let cols = input["cols"] as? Int, let rows = input["rows"] as? Int { shells[id]?.resize(cols,rows) }
                return reply(true,nil)
            case "stop":
                shells.removeValue(forKey:id)?.stop()
                return reply(true,nil)
            default: break
            }
            let path = input["path"] as? String ?? codes.path
            let url = URL(fileURLWithPath:path)
            var next = library
            switch action {
            case "add","choose":
                let panel = NSOpenPanel()
                panel.canChooseDirectories = true
                panel.canChooseFiles = false
                panel.directoryURL = url
                guard panel.runModal() == .OK, let picked = panel.url else { return reply(nil,nil) }
                if action == "choose" { return reply(picked.path,nil) }
                next.hidden.removeAll { $0 == picked.path }
                if !next.added.contains(picked.path) { next.added.append(picked.path) }
                try next.persist()
                library = next
                return reply(picked.path,nil)
            case "reveal":
                NSWorkspace.shared.activateFileViewerSelecting([url])
                return reply(true,nil)
            case "code":
                NSWorkspace.shared.open([url], withApplicationAt:URL(fileURLWithPath:"/Applications/Visual Studio Code.app"),
                                            configuration:NSWorkspace.OpenConfiguration()) { _,error in
                    DispatchQueue.main.async { reply(true,error?.localizedDescription) }
                }
                return
            case "hide":
                if !next.hidden.contains(path) { next.hidden.append(path) }
            case "restore":
                if let path = input["path"] as? String { next.hidden.removeAll { $0 == path } }
                else { next.hidden.removeAll() }
            case "order":
                guard let paths = input["paths"] as? [String] else { throw Problem("Missing project order.") }
                next.order = paths
            case "reset":
                let defaults = suggested(url)
                next.saved[path]?.panes = defaults.panes
                next.saved[path]?.layout = defaults.layout
            case "save","open":
                let data = try JSONSerialization.data(withJSONObject:input["workspace"] as Any)
                var project = try JSONDecoder().decode(Workspace.self, from:data)
                try project.validate()
                if action == "open" { project.lastUsed = Date().timeIntervalSince1970 }
                next.saved[project.path] = project
            default: throw Problem("Unknown action")
            }
            try next.persist()
            library = next
            if let item = next.saved[path], let i=workspaces.firstIndex(where:{$0.path==path}) { workspaces[i]=item }
            reply(true,nil)
        } catch { reply(nil,error.localizedDescription) }
    }
}

let controller = Controller()
app.delegate = controller
app.setActivationPolicy(testing ? .accessory : .regular)
if testing {
    DispatchQueue.main.asyncAfter(deadline:.now()+46) { controller.stopAll(); print("Check timed out"); exit(2) }
    DispatchQueue.main.asyncAfter(deadline:.now()+3) {
        controller.browser.callAsyncJavaScript("""
            if (typeof checkUI === 'undefined') throw new Error(location.href + ' ' + document.body?.innerText)
            if (native) {
                await studioReady
                const result = []
                for (const provider of ['chatgpt','claude']) result.push(await bridge('desktop',{provider}))
                return result.join(', ')
            }
            if (panel) { await studioReady; openStyle(); await new Promise(r=>setTimeout(r,250)); return document.querySelector("dialog[open]")?.innerText }
            if (allHealth) {
                await studioReady
                await scanHealth()
                openHealth(null)
                await new Promise(r=>setTimeout(r,350))
                return document.querySelector("#healthOverview")?.innerText
            }
            if (gitTest) return await verifyHealth()
            if (links) return await verifyLinks()
            if (sidebar) return await verifySidebar()
            if (header) return await verifyHeader()
            if (panes) return await verifyPanes()
            if (server) return await verifyServer()
            if (greeting) return await verifyGreeting()
            if (timer) return await verifyTimer()
            if (custom) return await verifyCustom(web)
            if (studio) return await verifyStudio(web)
            return homePreview ? await loaded.then(()=>projects.length) : await checkUI()
            """, arguments:["allHealth":CommandLine.arguments.contains("--all-health"),"gitTest":CommandLine.arguments.contains("--health"),"greeting":CommandLine.arguments.contains("--greeting"),"server":CommandLine.arguments.contains("--server"),"panes":CommandLine.arguments.contains("--panes"),"header":CommandLine.arguments.contains("--header"),"sidebar":CommandLine.arguments.contains("--sidebar"),"links":CommandLine.arguments.contains("--links"),"timer":CommandLine.arguments.contains("--timer"),"native":CommandLine.arguments.contains("--desktop"),"panel":CommandLine.arguments.contains("--panel"),"custom":CommandLine.arguments.contains("--custom"),"web":CommandLine.arguments.contains("--web"),"studio":CommandLine.arguments.contains("--studio"),"homePreview":CommandLine.arguments.contains("--home")], in:nil, in:.page) { result in
            switch result {
            case .success(let value):
                try? files.removeItem(at:Preferences.file)
                try? files.removeItem(at:Board.file)
                if CommandLine.arguments.contains("--custom") {
                    do {
                        let photo = try Preferences.picture(ui.appendingPathComponent("summit.png"))
                        guard photo.hasPrefix("data:image/jpeg;base64,"), photo.count > 2048 else { exit(1) }
                        print("JPEG import OK")
                    } catch { print(error); exit(1) }
                    if CommandLine.arguments.contains("--web") {
                        let remote = controller.station
                        guard remote.pages.count==3, !remote.container.isHidden,
                              remote.container.bounds.width >= 300, let page = remote.pages[remote.selected], !page.isHidden,
                              let parent=remote.container.superview else { exit(1) }
                        let point=CGPoint(x:remote.container.frame.midX,y:remote.container.frame.midY)
                        guard let hit=parent.hitTest(point), hit===page || hit.isDescendant(of:page) else {
                            print("AI panel failed hit test"); exit(1)
                        }
                        print("Verified native AI view placement and interaction")
                    }
                }
                print(value as Any)
                controller.stopAll()
                controller.browser.takeSnapshot(with:nil) { image, error in
                    if let path = ProcessInfo.processInfo.environment["NSDI_PREVIEW"], let data = image?.tiffRepresentation {
                        let png = NSBitmapImageRep(data:data)?.representation(using:.png,properties:[:])
                        try? png?.write(to: URL(fileURLWithPath:path))
                    }
                    exit(error == nil ? 0 : 1)
                }
            case .failure(let error): try? files.removeItem(at:Board.file); controller.stopAll(); print(error); exit(1)
            }
        }
    }
}
app.run()
