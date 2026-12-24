import AVFoundation
import Speech
import UIKit

/// Turns sound into text on the iPhone or iPad itself, with Apple's own speech model. Nothing is
/// sent anywhere and no computer is needed. The page hands over a file in pieces, starts the job,
/// and asks for its progress until the words are ready.
@MainActor
final class DeviceTranscriber {
    enum Trouble: LocalizedError {
        case tooOld, languageMissing, unreadable, unknownJob

        var errorDescription: String? {
            switch self {
            case .tooOld: return say("Transkripsi di perangkat ini perlu iOS atau iPadOS 26 ke atas.", "Transcribing on this device needs iOS or iPadOS 26 or later.")
            case .languageMissing: return say("Bahasa ini belum diunduh. Unduh di Pengaturan Notula.", "This language has not been downloaded yet. Download it in Notula's Settings.")
            case .unreadable: return say("Jenis berkas suara ini tidak bisa dibaca di iPhone atau iPad.", "This type of sound file cannot be read on an iPhone or iPad.")
            case .unknownJob: return say("Transkripsi ini sudah tidak ada. Mulai lagi.", "This transcription is gone. Start it again.")
            }
        }
    }

    private final class Job {
        let file: URL
        var task: Task<Void, Never>?
        var percent = 0
        var seconds = 0.0
        /// Every word with its start and end, in seconds.
        var words: [[Any]] = []
        var done = false
        var error: String?

        init(file: URL) { self.file = file }
    }

    private var jobs: [String: Job] = [:]
    private var downloads: [String: Progress] = [:]
    private var downloadErrors: [String: String] = [:]

    // MARK: Languages

    /// "ready", "missing" (can be downloaded), "downloading", or "unsupported".
    func state(of language: String) async -> [String: Any] {
        guard #available(iOS 26.0, *) else { return ["state": "unsupported", "percent": 0, "error": Trouble.tooOld.localizedDescription] }
        if let progress = downloads[language] { return ["state": "downloading", "percent": Int(progress.fractionCompleted * 100)] }
        guard let module = await Self.module(for: language) else { return ["state": "unsupported", "percent": 0] }
        var reply: [String: Any] = ["percent": 0]
        // A language counts as installed only once this app has claimed it.
        reply["state"] = await Self.claim(module) ? "ready" : "missing"
        if let error = downloadErrors[language] { reply["error"] = error }
        return reply
    }

    func download(_ language: String) async {
        guard #available(iOS 26.0, *), downloads[language] == nil, let module = await Self.module(for: language) else { return }
        downloadErrors[language] = nil
        downloads[language] = Progress(totalUnitCount: 100)
        Task {
            do {
                if let request = try await AssetInventory.assetInstallationRequest(supporting: [module]) {
                    downloads[language] = request.progress
                    try await request.downloadAndInstall()
                }
            } catch {
                downloadErrors[language] = say("Bahasa gagal diunduh. Periksa koneksi internet, lalu coba lagi.", "The language could not be downloaded. Check the internet connection, then try again.")
            }
            downloads[language] = nil
        }
    }

    @available(iOS 26.0, *)
    private static func module(for language: String) async -> DictationTranscriber? {
        guard let locale = await DictationTranscriber.supportedLocale(equivalentTo: Locale(identifier: language == "en" ? "en-US" : "id-ID")) else { return nil }
        // Far-field: a phone on the table hears people across the room.
        return DictationTranscriber(locale: locale, contentHints: [.farField], transcriptionOptions: [.punctuation], reportingOptions: [], attributeOptions: [.audioTimeRange])
    }

    @available(iOS 26.0, *)
    private static func claim(_ module: DictationTranscriber) async -> Bool {
        for locale in module.selectedLocales { _ = try? await AssetInventory.reserve(locale: locale) }
        return await AssetInventory.status(forModules: [module]) == .installed
    }

    // MARK: Jobs

    func open(kind: String) throws -> String {
        let id = UUID().uuidString
        let known = ["wav", "m4a", "mp3", "mp4", "mov", "aac", "caf", "flac"]
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("speech-\(id)").appendingPathExtension(known.contains(kind) ? kind : "m4a")
        guard FileManager.default.createFile(atPath: file.path, contents: nil) else { throw Trouble.unreadable }
        jobs[id] = Job(file: file)
        return id
    }

    func append(_ id: String, _ data: Data) throws {
        guard let job = jobs[id] else { throw Trouble.unknownJob }
        let handle = try FileHandle(forWritingTo: job.file)
        defer { try? handle.close() }
        try handle.seekToEnd()
        try handle.write(contentsOf: data)
    }

    /// `names` are people and terms from the meeting, which the model would otherwise misspell.
    func run(_ id: String, language: String, names: [String]) throws {
        guard let job = jobs[id] else { throw Trouble.unknownJob }
        guard #available(iOS 26.0, *) else { throw Trouble.tooOld }
        job.task = Task {
            // Gives a job that is nearly done the time to finish when Notula is minimized. iOS closes
            // an app that keeps this time for too long, so it is handed back when it runs out.
            var grace = UIBackgroundTaskIdentifier.invalid
            let release = {
                guard grace != .invalid else { return }
                UIApplication.shared.endBackgroundTask(grace)
                grace = .invalid
            }
            grace = UIApplication.shared.beginBackgroundTask(withName: "speech") { MainActor.assumeIsolated { release() } }
            defer {
                release()
                try? FileManager.default.removeItem(at: job.file)
            }
            do {
                try await self.transcribe(job, language: language, names: names)
            } catch is CancellationError {
                job.error = say("Dibatalkan", "Cancelled")
            } catch {
                job.error = error is Trouble ? error.localizedDescription : say("Transkripsi di perangkat ini gagal. Coba lagi.", "Transcribing on this device failed. Try again.")
            }
            job.done = true
        }
    }

    func status(_ id: String) throws -> [String: Any] {
        guard let job = jobs[id] else { throw Trouble.unknownJob }
        guard job.done else { return ["done": false, "percent": job.percent] }
        jobs[id] = nil
        if let error = job.error { return ["done": true, "percent": job.percent, "error": error] }
        return ["done": true, "percent": 100, "seconds": job.seconds, "words": job.words]
    }

    func cancel(_ id: String) {
        guard let job = jobs.removeValue(forKey: id) else { return }
        job.task?.cancel()
        try? FileManager.default.removeItem(at: job.file)
    }

    @available(iOS 26.0, *)
    private func transcribe(_ job: Job, language: String, names: [String]) async throws {
        guard let module = await Self.module(for: language), await Self.claim(module) else { throw Trouble.languageMissing }
        guard let file = try? AVAudioFile(forReading: job.file), file.length > 0 else { throw Trouble.unreadable }
        let seconds = Double(file.length) / file.processingFormat.sampleRate
        job.seconds = seconds

        let context = AnalysisContext()
        context.contextualStrings[.general] = names
        // The model stays loaded between the short pieces of a live transcript.
        let analyzer = SpeechAnalyzer(modules: [module], options: .init(priority: .userInitiated, modelRetention: .lingering))
        try await analyzer.setContext(context)

        let reader = Task { @MainActor in
            for try await result in module.results {
                for run in result.text.runs {
                    let text = String(result.text[run.range].characters)
                    let range = run.audioTimeRange
                    let start = range?.start.seconds ?? result.range.start.seconds
                    let end = range?.end.seconds ?? start
                    job.words.append([start.isFinite ? start : 0, end.isFinite ? end : 0, text])
                }
                let reached = result.range.end.seconds
                if reached.isFinite, seconds > 0 { job.percent = min(99, Int(reached / seconds * 100)) }
            }
        }
        do {
            try await withTaskCancellationHandler {
                if let last = try await analyzer.analyzeSequence(from: file) {
                    try await analyzer.finalizeAndFinish(through: last)
                } else {
                    await analyzer.cancelAndFinishNow()
                }
            } onCancel: {
                Task { await analyzer.cancelAndFinishNow() }
            }
            try await reader.value
            try Task.checkCancellation()
        } catch {
            reader.cancel()
            await analyzer.cancelAndFinishNow()
            throw error
        }
    }
}
