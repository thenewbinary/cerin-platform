import Foundation

/// A dictation take's route between the on-device model and Whisper through
/// Cerin, with both stood in for.
private final class Calls: @unchecked Sendable {
    private let lock = NSLock()
    private var names: [String] = []
    func add(_ name: String) { lock.withLock { names.append(name) } }
    var all: [String] { lock.withLock { names } }
}

private struct Offline: Error {}

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func router(cached: Bool, localFails: Bool = false, backend: Error? = nil, calls: Calls, onDevice: Bool = true) -> VoiceTranscriptionRouter {
    VoiceTranscriptionRouter(
        onDevice: onDevice ? OnDeviceSpeech(
            isAvailableNow: { cached },
            prewarm: { calls.add("prewarm") },
            transcribe: { _ in
                calls.add("local")
                if localFails { throw Offline() }
                return "on device"
            }) : nil,
        backend: { _ in
            calls.add("backend")
            if let backend { throw backend }
            return "whisper"
        })
}

@main
struct VoiceTranscriptionRouterTests {
    static func main() async throws {
        let file = URL(filePath: "/dev/null")

        var calls = Calls()
        var text = try await router(cached: true, calls: calls).transcribe(file)
        check(text == "on device" && calls.all == ["local"], "a cached model transcribes without Cerin: \(calls.all)")

        calls = Calls()
        text = try await router(cached: true, localFails: true, calls: calls).transcribe(file)
        check(text == "whisper" && calls.all == ["local", "backend"], "a failing model falls back to Whisper: \(calls.all)")

        calls = Calls()
        text = try await router(cached: false, calls: calls).transcribe(file)
        check(text == "whisper" && calls.all == ["prewarm", "backend"], "a missing model downloads while Whisper transcribes: \(calls.all)")

        for failure: Error in [CerinAPI.Failure.http(503, message: "voice_unavailable"), CerinAPI.Failure.http(402, message: nil), URLError(.notConnectedToInternet)] {
            calls = Calls()
            text = try await router(cached: false, backend: failure, calls: calls).transcribe(file)
            check(text == "on device" && calls.all == ["prewarm", "backend", "local"], "\(failure) waits for the model: \(calls.all)")
        }

        calls = Calls()
        do {
            _ = try await router(cached: false, backend: CerinAPI.Failure.unauthorized, calls: calls).transcribe(file)
            check(false, "a signed-out account still transcribed")
        } catch CerinAPI.Failure.unauthorized {
            check(calls.all == ["prewarm", "backend"], "a signed-out account doesn't wait for the model: \(calls.all)")
        }

        calls = Calls()
        text = try await router(cached: false, calls: calls, onDevice: false).transcribe(file)
        check(text == "whisper" && calls.all == ["backend"], "without on-device speech only Whisper runs: \(calls.all)")

        check(OnDeviceSpeech.speaks("en-US") && OnDeviceSpeech.speaks("es-419") && OnDeviceSpeech.speaks("de"), "Parakeet hears European languages")
        check(!OnDeviceSpeech.speaks("zh-Hant-TW") && !OnDeviceSpeech.speaks("ja") && !OnDeviceSpeech.speaks("th") && !OnDeviceSpeech.speaks(nil), "other languages keep to Whisper")

        print("Voice transcription router tests passed")
    }
}
