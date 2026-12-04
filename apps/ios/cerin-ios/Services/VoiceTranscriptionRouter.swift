import Foundation

/// Speech-to-text that runs on this device, in the app only: the extensions
/// don't link the model.
nonisolated struct OnDeviceSpeech: Sendable {
    /// The model is on disk or already loaded, so a take needs no download.
    let isAvailableNow: @Sendable () async -> Bool
    /// Starts the download and load without waiting for it.
    let prewarm: @Sendable () -> Void
    /// Waits for the model, then returns what was said.
    let transcribe: @Sendable (URL) async throws -> String

    /// Parakeet TDT v3 hears these 25 European languages and nothing else, so
    /// a device set to another language keeps to Whisper.
    static let languages: Set = [
        "bg", "hr", "cs", "da", "nl", "en", "et", "fi", "fr", "de", "el", "hu", "it",
        "lv", "lt", "mt", "pl", "pt", "ro", "sk", "sl", "es", "sv", "ru", "uk",
    ]

    static func speaks(_ preferredLanguage: String?) -> Bool {
        guard let preferredLanguage else { return false }
        return languages.contains(Locale(identifier: preferredLanguage).language.languageCode?.identifier ?? "")
    }
}

/// Where a dictation take is transcribed: on the device once its model is
/// there, otherwise by Whisper through Cerin while the model downloads, and
/// on the device after all when Cerin can't transcribe it.
nonisolated struct VoiceTranscriptionRouter: Sendable {
    /// Nil where on-device speech isn't available.
    let onDevice: OnDeviceSpeech?
    let backend: @Sendable (URL) async throws -> String

    func transcribe(_ file: URL) async throws -> String {
        guard let onDevice else { return try await backend(file) }
        if await onDevice.isAvailableNow() {
            do { return try await onDevice.transcribe(file) } catch is CancellationError { throw CancellationError() } catch {}
            return try await backend(file)
        }
        onDevice.prewarm()
        do {
            return try await backend(file)
        } catch let error where Self.isFinal(error) {
            throw error
        } catch {
            return try await onDevice.transcribe(file)
        }
    }

    /// A signed-out account or a cancelled take ends here; any other failure
    /// of Cerin's transcription waits for the on-device model instead.
    private static func isFinal(_ error: Error) -> Bool {
        if error is CancellationError { return true }
        if case CerinAPI.Failure.unauthorized = error { return true }
        return false
    }
}
