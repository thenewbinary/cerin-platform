#if canImport(FluidAudio) && !CERIN_SHARE_EXTENSION
import FluidAudio
import Foundation
import Observation

/// NVIDIA Parakeet TDT 0.6B v3 on the Neural Engine through FluidAudio. The
/// model is about 500 MB, downloaded once into Application Support.
actor ParakeetTranscriber {
    static let shared = ParakeetTranscriber()

    private var manager: AsrManager?
    private var loading: Task<Void, Error>?
    /// FluidAudio's decoder state is shared, so one take is transcribed at a time.
    private let inference = SerialInference()

    private nonisolated static let cache = AsrModels.defaultCacheDirectory(for: .v3)

    /// The model files are on disk. Reads the disk only.
    nonisolated var isModelCached: Bool {
        AsrModels.modelsExist(at: Self.cache, version: .v3)
    }

    /// Half a gigabyte of models that can be downloaded again stays out of
    /// iCloud backups (App Review Guideline 2.23).
    private nonisolated static func excludeFromBackup() throws {
        // Application Support/FluidAudio, which holds every FluidAudio model.
        try BackupExclusion.exclude(cache.deletingLastPathComponent().deletingLastPathComponent())
        try BackupExclusion.exclude(cache)
    }

    var isReady: Bool { manager != nil }

    /// Downloads and loads the model once. A call while it loads joins that
    /// load; a call after a failed one starts again.
    func prewarm() async throws {
        if manager != nil { return }
        if let loading { return try await loading.value }
        let task = Task {
            defer { loading = nil }
            if !isModelCached { await OnDeviceSpeechStatus.shared.update(.downloading) }
            do {
                try Self.excludeFromBackup()
                let models = try await AsrModels.downloadAndLoad(version: .v3)
                try Self.excludeFromBackup()
                let manager = AsrManager(config: .default)
                try await manager.initialize(models: models)
                self.manager = manager
                await OnDeviceSpeechStatus.shared.update(.ready)
            } catch {
                await OnDeviceSpeechStatus.shared.update(isModelCached ? .ready : .notDownloaded)
                throw error
            }
        }
        loading = task
        try await task.value
    }

    func transcribe(_ fileURL: URL) async throws -> String {
        try await prewarm()
        return try await inference.run { try await self.infer(fileURL) }
    }

    private func infer(_ fileURL: URL) async throws -> String {
        guard let manager else { throw CancellationError() }
        return try await manager.transcribe(fileURL, source: .microphone).text
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

extension OnDeviceSpeech {
    /// Parakeet, when the device's language is one it hears.
    static var parakeet: OnDeviceSpeech? {
        guard speaks(Locale.preferredLanguages.first) else { return nil }
        let parakeet = ParakeetTranscriber.shared
        return OnDeviceSpeech(
            isAvailableNow: { await parakeet.isReady || parakeet.isModelCached },
            prewarm: { Task { try? await parakeet.prewarm() } },
            transcribe: { try await parakeet.transcribe($0) })
    }
}

/// The on-device model's state, for the row in Account.
@Observable
final class OnDeviceSpeechStatus {
    enum State { case notDownloaded, downloading, ready }

    static let shared = OnDeviceSpeechStatus()

    private(set) var state: State = ParakeetTranscriber.shared.isModelCached ? .ready : .notDownloaded

    func update(_ state: State) { self.state = state }

    func download() {
        state = .downloading
        Task { try? await ParakeetTranscriber.shared.prewarm() }
    }
}
#endif
