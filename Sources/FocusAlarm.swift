import AppKit

// The web renderer can be throttled while NSDI is hidden. Keep the alarm on
// the main run loop and use the same wall-clock deadline as the countdown.
final class FocusAlarm {
    static let sounds = ["Glass", "Ping", "Tink", "Hero", "Pop"]
    private var timer: Timer?
    private var deadline: Date?
    private var chime = "Glass"
    private var sound: NSSound?
    private(set) var completions = 0
    private(set) var alerts = 0
    private(set) var started = 0

    init() {
        NSWorkspace.shared.notificationCenter.addObserver(self, selector:#selector(checkDeadline),
                                                          name:NSWorkspace.didWakeNotification, object:nil)
    }

    func sync(_ board: Board) {
        // The JS countdown may reach zero just before the timer fires.
        checkDeadline()
        chime = board.chime ?? "Glass"
        let end = Date(timeIntervalSince1970:board.until / 1000)
        guard end != deadline else { return }
        timer?.invalidate()
        timer = nil
        deadline = nil
        guard board.until > 0, end > Date() else { return }
        deadline = end
        let alarm = Timer(fire:end,interval:0,repeats:false) { [weak self] _ in
            self?.checkDeadline()
        }
        timer = alarm
        RunLoop.main.add(alarm,forMode:.common)
    }

    @objc private func checkDeadline() {
        guard let end = deadline, end <= Date() else { return }
        deadline = nil
        timer?.invalidate()
        timer = nil
        completions += 1
        if chime != "Off" {
            alerts += 1
            if play(chime) { started += 1 }
        }
    }

    @discardableResult
    func play(_ name:String) -> Bool {
        guard Self.sounds.contains(name) else { return false }
        sound?.stop()
        sound = NSSound(named:NSSound.Name(name))
        if testing { sound?.volume = 0 }
        if sound?.play() == true { return true }
        if !testing { NSSound.beep() }
        return false
    }
}
