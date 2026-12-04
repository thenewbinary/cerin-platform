import Foundation

/// The on-device model's queue: takes never overlap, a cancelled take keeps
/// the model until it returns, and a queued one cancelled never runs. Also
/// that the model cache stays out of backups.
private final class Model: @unchecked Sendable {
    private let lock = NSLock()
    private var running = 0
    private var open: Set<String> = []
    private(set) var overlapped = false
    private(set) var started: [String] = []
    private(set) var finished: [String] = []

    func release(_ name: String) { lock.withLock { _ = open.insert(name) } }
    var log: (started: [String], finished: [String]) { lock.withLock { (started, finished) } }

    /// Holds the model until released, ignoring cancellation as FluidAudio does.
    func transcribe(_ name: String) async -> String {
        lock.withLock {
            running += 1
            if running > 1 { overlapped = true }
            started.append(name)
        }
        while !lock.withLock({ open.contains(name) }) { try? await Task.sleep(for: .milliseconds(2)) }
        lock.withLock {
            running -= 1
            finished.append(name)
        }
        return name
    }
}

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func settle() async { try? await Task.sleep(for: .milliseconds(50)) }

@main
struct SerialInferenceTests {
    static func main() async throws {
        // Two takes at once run one after the other, in order.
        var queue = SerialInference()
        var model = Model()
        let a = Task { [queue, model] in try await queue.run { await model.transcribe("a") } }
        await settle()
        let b = Task { [queue, model] in try await queue.run { await model.transcribe("b") } }
        await settle()
        check(model.log.started == ["a"], "b waits for a: \(model.log)")
        model.release("a")
        model.release("b")
        let results = try await [a.value, b.value]
        check(results == ["a", "b"] && !model.overlapped && model.log.started == ["a", "b"], "takes run in order without overlap: \(model.log)")

        // A take cancelled mid-inference keeps the model until it returns;
        // a queued take cancelled never starts; a retry waits its turn.
        queue = SerialInference()
        model = Model()
        let held = Task { [queue, model] in try await queue.run { await model.transcribe("held") } }
        await settle()
        let queued = Task { [queue, model] in try await queue.run { await model.transcribe("queued") } }
        await settle()
        held.cancel()
        queued.cancel()
        let retry = Task { [queue, model] in try await queue.run { await model.transcribe("retry") } }
        await settle()
        check(model.log.started == ["held"], "nothing starts while the cancelled take holds the model: \(model.log)")
        model.release("held")
        model.release("queued")
        model.release("retry")
        do {
            _ = try await queued.value
            check(false, "a cancelled queued take still ran")
        } catch is CancellationError {}
        check(try await retry.value == "retry", "the retry transcribes")
        _ = try? await held.value
        check(!model.overlapped && model.log.started == ["held", "retry"] && model.log.finished == ["held", "retry"],
              "the retry starts only after the cancelled take returns: \(model.log)")

        // The model cache is created and kept out of backups, again when it already exists.
        let root = FileManager.default.temporaryDirectory.appending(path: "backup-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let cache = root.appending(path: "FluidAudio/Models/parakeet")
        for _ in 0..<2 {
            try BackupExclusion.exclude(cache)
            let fresh = URL(filePath: cache.path)
            check(try fresh.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true, "the model cache is excluded from backups")
        }

        print("Serial inference and backup exclusion passed")
    }
}
