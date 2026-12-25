import Cocoa
import WebKit

/// Clicking empty header space enters full screen; clicking it again restores the window.
/// Handled natively because the header sits under the title bar, where a press can also drag the window.
final class HeaderClick {
    private final class Press {
        let start: NSPoint
        let time: TimeInterval
        var empty = false
        var released = false
        init(start: NSPoint, time: TimeInterval) { self.start = start; self.time = time }
    }
    private let window: NSWindow
    private let browser: WKWebView
    private var press: Press?
    private var monitor: Any?
    private var focus: Any?
    private var focused: TimeInterval = 0
    private var toggled: TimeInterval = 0
    private var lastDown: NSEvent?
    private(set) var toggles = 0
    private(set) var drags = 0

    init(window: NSWindow, browser: WKWebView) {
        self.window = window
        self.browser = browser
        focus = NotificationCenter.default.addObserver(forName:NSWindow.didBecomeKeyNotification,object:window,queue:nil) { [weak self] _ in
            self?.focused = ProcessInfo.processInfo.systemUptime
        }
        monitor = NSEvent.addLocalMonitorForEvents(matching:[.leftMouseDown,.leftMouseUp]) { [weak self] event in
            guard let self, event.window === self.window else { return event }
            return self.handle(event)
        }
    }

    private func handle(_ event: NSEvent) -> NSEvent? {
        let now = ProcessInfo.processInfo.systemUptime
        let place = browser.convert(event.locationInWindow,from:nil)
        let y = browser.isFlipped ? place.y : browser.bounds.height - place.y
        let screen = window.convertPoint(toScreen:event.locationInWindow)
        if event.type == .leftMouseUp {
            guard let press else { return event }
            guard now - press.time < 0.5, hypot(screen.x-press.start.x,screen.y-press.start.y) < 4 else {
                self.press = nil
                return event
            }
            press.released = true
            finish(press)
            return event
        }
        press = nil
        lastDown = event
        guard (0...80).contains(y) else { return event }
        // The rest of a double-click must not zoom the window or undo the first click.
        if event.clickCount > 1 { return now - toggled < 1.5 ? nil : event }
        // A click that only brings the window forward should not resize it.
        guard testing || (window.isKeyWindow && now - focused > 0.3) else { return event }
        let press = Press(start:screen,time:now)
        self.press = press
        browser.callAsyncJavaScript("return headerEmptyAt(x,y)",arguments:["x":Double(place.x),"y":Double(y)],in:nil,in:.page) { [weak self] result in
            guard case .success(let value) = result, value as? Bool == true else { return }
            press.empty = true
            self?.finish(press)
        }
        return event
    }

    /// The page calls this once the pointer has moved, so a plain click still gets its mouse-up.
    func drag() {
        press = nil
        drags += 1
        if !testing, let event = lastDown, NSEvent.pressedMouseButtons & 1 == 1 { window.performDrag(with:event) }
    }

    private func finish(_ press: Press) {
        guard press === self.press, press.empty, press.released else { return }
        self.press = nil
        toggled = ProcessInfo.processInfo.systemUptime
        toggles += 1
        if !testing { window.toggleFullScreen(nil) }
    }

    /// Sends a real mouse press through the event queue for the self-test.
    func simulate(from: NSPoint, to: NSPoint, clicks: Int) {
        for (type,point) in [(NSEvent.EventType.leftMouseDown,from),(.leftMouseUp,to)] {
            let place = NSPoint(x:point.x,y:browser.bounds.height-point.y)
            if let event = NSEvent.mouseEvent(with:type,location:place,modifierFlags:[],timestamp:ProcessInfo.processInfo.systemUptime,
                                              windowNumber:window.windowNumber,context:nil,eventNumber:0,clickCount:clicks,pressure:1) {
                app.postEvent(event,atStart:false)
            }
        }
    }
}
