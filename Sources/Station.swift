import AppKit
import WebKit

// Each remote page has its own WebKit configuration. Only the bundled local
// interface gets the message handler that can create and control shells.
final class Station: NSObject, WKNavigationDelegate, WKUIDelegate {
    static let sites = ["chatgpt":"https://chatgpt.com/", "claude":"https://claude.ai/",
                        "openrouter":"https://openrouter.ai/chat"]
    let container = NSView()
    var pages: [String:WKWebView] = [:]
    var selected = ""
    var update: ((String,String) -> Void)?

    func show(_ key: String, rect: NSRect, parent:NSView) throws {
        guard let address = Self.sites[key], let url = URL(string:address) else { throw Problem("Unknown provider") }
        if container.superview == nil { parent.addSubview(container) }
        container.frame = NSRect(x:rect.minX,y:parent.bounds.height-rect.maxY,width:rect.width,height:rect.height)
        container.isHidden = false
        selected = key
        if pages[key] == nil {
            let config = WKWebViewConfiguration()
            if testing { config.websiteDataStore = .nonPersistent() }
            config.preferences.javaScriptCanOpenWindowsAutomatically = false
            let page = WKWebView(frame:container.bounds, configuration:config)
            page.autoresizingMask = [.width,.height]
            page.navigationDelegate = self
            page.uiDelegate = self
            page.allowsBackForwardNavigationGestures = true
            pages[key] = page
            container.addSubview(page)
            page.load(URLRequest(url:url))
        }
        for (provider,view) in pages { view.isHidden = provider != key }
        update?(key,pages[key]?.url?.host ?? url.host ?? "")
    }

    func command(_ command:String) {
        guard let page = pages[selected], let address = Self.sites[selected], let url = URL(string:address) else { return }
        switch command {
        case "back": page.goBack()
        case "home": page.load(URLRequest(url:url))
        case "reload": page.reload()
        case "external": NSWorkspace.shared.open(url)
        default: break
        }
    }

    func webView(_ view:WKWebView, decidePolicyFor action:WKNavigationAction,
                 decisionHandler:@escaping (WKNavigationActionPolicy)->Void) {
        let url = action.request.url
        let safe = url?.scheme == "https" || url?.absoluteString == "about:blank" ||
            (action.targetFrame?.isMainFrame == false && ["blob","data"].contains(url?.scheme))
        decisionHandler(safe ? .allow : .cancel)
    }

    func webView(_ view:WKWebView, createWebViewWith configuration:WKWebViewConfiguration,
                 for action:WKNavigationAction, windowFeatures:WKWindowFeatures) -> WKWebView? {
        if action.targetFrame == nil && action.request.url?.scheme == "https" { view.load(action.request) }
        return nil
    }

    func webView(_ view:WKWebView, didFinish navigation:WKNavigation!) {
        if testing {
            print("Finished",view.url?.host ?? "",view.title ?? "",Int(view.bounds.width),Int(view.bounds.height))
        }
    }

    func webView(_ view:WKWebView, didCommit navigation:WKNavigation!) {
        if testing { print("Committed",view.url?.host ?? "") }
        if pages[selected] === view { update?(selected,view.url?.host ?? "") }
    }

    func webView(_ view:WKWebView, didFailProvisionalNavigation navigation:WKNavigation!, withError error:Error) {
        if testing { print("Provider load failed",error.localizedDescription) }
        if (error as NSError).code != NSURLErrorCancelled && pages[selected] === view {
            update?(selected,error.localizedDescription)
        }
    }

    func webView(_ view:WKWebView, runOpenPanelWith parameters:WKOpenPanelParameters,
                 initiatedByFrame frame:WKFrameInfo, completionHandler:@escaping ([URL]?)->Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        completionHandler(panel.runModal() == .OK ? panel.urls : nil)
    }
}
