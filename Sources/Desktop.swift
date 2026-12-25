import AppKit
import ApplicationServices

// Other apps own their windows. Arrange the two on the same screen only when
// the user explicitly chooses Desktop, and only use AX on that app's window.
final class Desktop {
    static let names = ["chatgpt":"ChatGPT", "claude":"Claude"]
    private var original: NSRect?
    private var minimum: NSSize?
    private var request = UUID()

    func launch(_ provider: String, beside window:NSWindow, reply:@escaping (Any?,String?)->Void) throws {
        guard let name = Self.names[provider] else { throw Problem("Choose a desktop app.") }
        let roots = [URL(fileURLWithPath:"/Applications"),files.homeDirectoryForCurrentUser.appendingPathComponent("Applications")]
        guard let path = roots.map({ $0.appendingPathComponent(name+".app") }).first(where:{files.fileExists(atPath:$0.path)}) else {
            throw Problem("Install \(name) in Applications, or use its web tab.")
        }
        request = UUID()
        let token = request
        let config = NSWorkspace.OpenConfiguration()
        config.activates = !testing
        NSWorkspace.shared.openApplication(at:path,configuration:config) { [weak self] app,error in
            DispatchQueue.main.async {
                guard let self, self.request == token else { return reply("cancelled",nil) }
                guard let app else { return reply(nil,error?.localizedDescription ?? "Could not open \(name)") }
                // Integration checks resolve and open the signed apps without rearranging the user's windows.
                if testing {
                    let label = app.localizedName ?? name
                    return reply(label + (AXIsProcessTrusted() ? " (auto placement available)" : " (manual placement)"),nil)
                }
                guard !window.styleMask.contains(.fullScreen), let screen = window.screen else {
                    return reply("fullscreen",nil)
                }
                let area = screen.visibleFrame
                guard area.width >= 1100 else { return reply("narrow",nil) }
                let rightSize = min(740,max(490,round(area.width*0.4)))
                let left = NSRect(x:area.minX,y:area.minY,width:area.width-rightSize-6,height:area.height)
                if self.original == nil {
                    self.original = window.frame
                    self.minimum = window.minSize
                }
                window.minSize = NSSize(width:min(860,left.width),height:575)
                window.setFrame(left,display:true)
                guard AXIsProcessTrusted() else { return reply("manual",nil) }
                let target = NSRect(x:left.maxX+6,y:(NSScreen.screens.first?.frame.maxY ?? area.maxY)-area.maxY,
                                    width:rightSize,height:area.height)
                self.arrange(app.processIdentifier, target:target, token:token, attempt:0,reply:reply)
            }
        }
    }

    private func arrange(_ pid:pid_t, target:NSRect,token:UUID,attempt:Int,reply:@escaping (Any?,String?)->Void) {
        guard token == request else { return reply("cancelled",nil) }
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app,0.35)
        var value:CFTypeRef?
        guard AXUIElementCopyAttributeValue(app,kAXMainWindowAttribute as CFString,&value) == .success,
              let value, CFGetTypeID(value)==AXUIElementGetTypeID() else {
            if attempt >= 9 { return reply("adjust",nil) }
            DispatchQueue.main.asyncAfter(deadline:.now()+0.25) {
                self.arrange(pid,target:target,token:token,attempt:attempt+1,reply:reply)
            }
            return
        }
        let window = value as! AXUIElement
        var size = target.size
        var point = target.origin
        guard let pos = AXValueCreate(.cgPoint,&point), let bounds = AXValueCreate(.cgSize,&size) else {
            return reply("adjust",nil)
        }
        AXUIElementSetAttributeValue(window,kAXPositionAttribute as CFString,pos)
        let resized = AXUIElementSetAttributeValue(window,kAXSizeAttribute as CFString,bounds)
        let moved = AXUIElementSetAttributeValue(window,kAXPositionAttribute as CFString,pos)
        reply(resized == .success && moved == .success ? "tiled" : "adjust",nil)
    }

    func restore(_ window:NSWindow) {
        request = UUID()
        if let original,let minimum {
            window.minSize = minimum
            window.setFrame(original,display:true)
        }
        original = nil
        minimum = nil
    }
}
