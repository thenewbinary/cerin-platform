import Foundation

/// Runs one operation at a time, in the order they arrive. An operation keeps
/// the queue until it returns, even after its caller is cancelled, and one
/// cancelled while it waits never starts.
actor SerialInference {
    private var tail: Task<Void, Never>?

    func run<T: Sendable>(_ operation: @escaping @Sendable () async throws -> T) async throws -> T {
        let previous = tail
        let task = Task<T, Error> {
            await previous?.value
            try Task.checkCancellation()
            return try await operation()
        }
        tail = Task { _ = try? await task.value }
        return try await withTaskCancellationHandler { try await task.value } onCancel: { task.cancel() }
    }
}

nonisolated enum BackupExclusion {
    /// Creates `directory` if needed and keeps it, and everything in it, out
    /// of iCloud and device backups.
    static func exclude(_ directory: URL) throws {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        var directory = directory
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try directory.setResourceValues(values)
    }
}
