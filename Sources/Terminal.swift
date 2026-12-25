import Foundation

// Called in the spawned process before AppKit starts. The slave is already on
// stdin/stdout/stderr. A controlling tty gives zsh foreground job control.
func enterShell() -> Never {
    guard setsid() >= 0, ioctl(STDIN_FILENO, TIOCSCTTY, 0) == 0 else {
        perror("Cannot attach terminal")
        _exit(1)
    }
    let args = [strdup("-zsh"), strdup("-i"), nil]
    args.withUnsafeBufferPointer { _ = execv("/bin/zsh", $0.baseAddress!) }
    perror("Cannot start zsh")
    _exit(1)
}

final class Shell {
    let processID: pid_t
    private let master: Int32
    private var source: DispatchSourceRead!
    private var pending = Data()
    private var writable: DispatchSourceWrite?
    private var stopped = false
    let onOutput: (Data, @escaping () -> Void) -> Void
    let onExit: () -> Void

    init(pane: Pane, columns: Int, rows: Int,
         output: @escaping (Data, @escaping () -> Void) -> Void, exited: @escaping () -> Void) throws {
        var fd: Int32 = -1
        var slave: Int32 = -1
        var size = Shell.size(columns, rows)
        guard openpty(&fd, &slave, nil, nil, &size) == 0 else { throw Problem("Unable to allocate a terminal.") }
        defer { close(slave) }
        master = fd
        onOutput = output
        onExit = exited
        var actions: posix_spawn_file_actions_t?
        var attrs: posix_spawnattr_t?
        posix_spawn_file_actions_init(&actions)
        posix_spawnattr_init(&attrs)
        defer {
            posix_spawn_file_actions_destroy(&actions)
            posix_spawnattr_destroy(&attrs)
        }
        posix_spawnattr_setflags(&attrs, Int16(POSIX_SPAWN_CLOEXEC_DEFAULT))
        for target in 0...2 { posix_spawn_file_actions_adddup2(&actions, slave, Int32(target)) }
        var env = ProcessInfo.processInfo.environment
        env["TERM"] = "xterm-256color"
        env["COLORTERM"] = "truecolor"
        env["TERM_PROGRAM"] = "NSDI"
        env["LANG"] = env["LANG"] ?? "en_US.UTF-8"
        if let original = env["ZDOTDIR"] { env["NSDI_ORIGINAL_ZDOTDIR"] = original }
        env["ZDOTDIR"] = Bundle.main.resourceURL!.appendingPathComponent("Shell").path
        env["PWD"] = pane.path
        let exe = Bundle.main.executablePath!
        let args = [strdup(exe), strdup("--shell"), nil]
        let vars = env.map { strdup($0.key + "=" + $0.value) } + [nil]
        defer { (args + vars).forEach { free($0) } }
        var child: pid_t = 0
        var result = posix_spawn_file_actions_addchdir(&actions, pane.path)
        if result == 0 {
            result = posix_spawn(&child, exe, &actions, &attrs, args, vars)
        }
        guard result == 0 else {
            close(fd)
            throw Problem(String(cString:strerror(result)))
        }
        processID = child
        _ = fcntl(fd, F_SETFL, O_NONBLOCK)
        source = DispatchSource.makeReadSource(fileDescriptor:fd, queue:.main)
        source.setEventHandler { [weak self] in self?.readOutput() }
        source.setCancelHandler { close(fd) }
        source.activate()
        let processID = child
        DispatchQueue.global().async {
            while waitpid(processID, nil, 0) < 0 && errno == EINTR {}
        }
        if !pane.command.isEmpty {
            let quoted = pane.path.replacingOccurrences(of:"'",with:"'\\''")
            let command = pane.command.replacingOccurrences(of:"'",with:"'\\''")
            send(Data(("builtin cd -- '" + quoted + "' && eval '" + command + "'\r").utf8))
        }
    }

    private static func size(_ cols: Int, _ rows: Int) -> winsize {
        winsize(ws_row:UInt16(clamping:max(1,rows)), ws_col:UInt16(clamping:max(2,cols)),ws_xpixel:0,ws_ypixel:0)
    }

    func resize(_ columns: Int, _ rows: Int) {
        var size = Shell.size(columns, rows)
        _ = ioctl(master, TIOCSWINSZ, &size)
    }

    private func readOutput() {
        guard !stopped else { return }
        var bytes = [UInt8](repeating:0,count:32768)
        let n = read(master, &bytes, bytes.count)
        if n < 0 && (errno == EINTR || errno == EAGAIN) { return }
        if n <= 0 {
            stop()
            onExit()
            return
        }
        // Bound queued output even if a hidden project continuously logs.
        let reader = source!
        reader.suspend()
        onOutput(Data(bytes.prefix(n))) { reader.resume() }
    }

    func send(_ data: Data) {
        guard !stopped else { return }
        pending.append(data)
        flush()
    }

    private func flush() {
        while !pending.isEmpty {
            let n = pending.withUnsafeBytes { write(master, $0.baseAddress, $0.count) }
            if n < 0 && errno == EINTR { continue }
            if n < 0 && errno == EAGAIN {
                if writable == nil {
                    let writer = DispatchSource.makeWriteSource(fileDescriptor:master, queue:.main)
                    writer.setEventHandler { [weak self] in self?.flush() }
                    writable = writer
                    writer.activate()
                }
                return
            }
            if n <= 0 { pending.removeAll(); break }
            pending.removeFirst(n)
        }
        writable?.cancel()
        writable = nil
    }

    func stop() {
        guard !stopped else { return }
        stopped = true
        writable?.cancel()
        let foreground = tcgetpgrp(master)
        if foreground > 1 && foreground != getpgrp() { kill(-foreground, SIGHUP) }
        source.cancel()
    }
}
