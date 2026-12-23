import AVFoundation
import UIKit
import UserNotifications

/// Records the microphone and keeps recording while Notula is minimized or the screen is locked.
///
/// Sound is written to disk as plain 16 kHz samples the moment it arrives. A plain file stays
/// readable however the app ends, so a crash or an empty battery loses at most the last second.
/// It becomes a small .m4a when the recording is finished.
final class BackgroundRecorder {
    enum State: String {
        case idle, recording, paused, interrupted
    }

    enum RecorderError: LocalizedError {
        case permissionDenied, alreadyRecording, noInput, notFound, encodingFailed

        var errorDescription: String? {
            switch self {
            case .permissionDenied: return say("Izin mikrofon ditolak. Nyalakan di Pengaturan iPhone atau iPad, bagian Notula, lalu coba lagi.", "Microphone access was denied. Turn it on in the iPhone or iPad Settings, under Notula, then try again.")
            case .alreadyRecording: return say("Rekaman lain masih berjalan.", "Another recording is still running.")
            case .noInput: return say("Mikrofon tidak bisa dipakai saat ini. Tutup panggilan atau aplikasi lain yang memakainya, lalu coba lagi.", "The microphone cannot be used right now. End the call or close the app that is using it, then try again.")
            case .notFound: return say("Rekaman tidak ditemukan.", "The recording was not found.")
            case .encodingFailed: return say("Rekaman gagal diubah menjadi berkas audio.", "The recording could not be turned into an audio file.")
            }
        }
    }

    static let sampleRate = 16_000.0
    private static let bytesPerSample = 2

    private(set) var state: State = .idle
    private(set) var currentID: String?
    private(set) var currentMeta = ""

    private let session = AVAudioSession.sharedInstance()
    private var engine = AVAudioEngine()
    /// Everything that touches the sample file happens here, in order.
    private let fileQueue = DispatchQueue(label: "id.ymd.notula.recorder")
    private var handle: FileHandle?
    private var samples = 0
    private var level: Float = 0
    private var lastSampleAt = Date.distantPast
    private var lastSoundAt = Date.distantPast
    private var watchdog: Timer?
    private let directoryURL: URL

    private let target = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: BackgroundRecorder.sampleRate, channels: 1, interleaved: true)!

    init(directory: URL? = nil) {
        let base = directory ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Recordings", isDirectory: true)
        directoryURL = base
        try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)

        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(interruptionChanged), name: AVAudioSession.interruptionNotification, object: nil)
        center.addObserver(self, selector: #selector(engineReconfigured), name: .AVAudioEngineConfigurationChange, object: nil)
        center.addObserver(self, selector: #selector(servicesReset), name: AVAudioSession.mediaServicesWereResetNotification, object: nil)
        center.addObserver(self, selector: #selector(cameForward), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    // MARK: Control

    @MainActor
    func start(id: String, meta: String) async throws {
        guard state == .idle else { throw RecorderError.alreadyRecording }
        guard await microphoneAllowed() else { throw RecorderError.permissionDenied }
        guard state == .idle else { throw RecorderError.alreadyRecording }

        let raw = url(id, "pcm")
        FileManager.default.createFile(atPath: raw.path, contents: nil)
        try Data(meta.utf8).write(to: url(id, "json"), options: .atomic)
        let file = try FileHandle(forWritingTo: raw)
        fileQueue.sync {
            handle = file
            samples = 0
            level = 0
        }
        currentID = id
        currentMeta = meta
        do {
            try openMicrophone()
        } catch {
            closeFile()
            currentID = nil
            currentMeta = ""
            discard(id: id)
            throw RecorderError.noInput
        }
        state = .recording
        startWatchdog()
        guard !Self.usesTestSound else { return }
        // Used only to say that a recording stopped while Notula was out of sight.
        Task { _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) }
    }

    func pause() {
        guard state == .recording || state == .interrupted else { return }
        state = .paused
        closeMicrophone()
    }

    func resume() throws {
        guard state == .paused || state == .interrupted else { return }
        do {
            try openMicrophone()
            state = .recording
        } catch {
            state = .interrupted
            throw RecorderError.noInput
        }
    }

    /// Ends the recording and returns the finished audio file.
    func stop() throws -> (id: String, seconds: Double, bytes: Int) {
        guard let id = currentID else { throw RecorderError.notFound }
        watchdog?.invalidate()
        watchdog = nil
        closeMicrophone()
        let seconds = closeFile()
        state = .idle
        currentID = nil
        currentMeta = ""
        try? session.setActive(false, options: .notifyOthersOnDeactivation)
        return (id, seconds, try encode(id: id))
    }

    // MARK: Reading back

    func status() -> [String: Any] {
        let (count, loudness, soundAt) = fileQueue.sync { (samples, level, lastSoundAt) }
        // iOS hands a recorder pure silence when another app holds the microphone.
        let muted = state == .recording && count > 0 && Date().timeIntervalSince(soundAt) > 8
        return [
            "state": state.rawValue,
            "id": currentID ?? "",
            "meta": currentMeta,
            "samples": count,
            "seconds": Double(count) / Self.sampleRate,
            "level": state == .recording ? Double(loudness) : 0,
            "muted": muted,
        ]
    }

    /// Raw samples from a position onward, for the live transcript.
    func readSamples(id: String, from: Int, count: Int) throws -> Data {
        try read(url(id, "pcm"), offset: from * Self.bytesPerSample, length: count * Self.bytesPerSample)
    }

    func readAudio(id: String, offset: Int, length: Int) throws -> Data {
        try read(url(id, "m4a"), offset: offset, length: length)
    }

    /// Recordings that were never handed to the app, because it was closed first.
    func leftovers() -> [[String: Any]] {
        let files = (try? FileManager.default.contentsOfDirectory(at: directoryURL, includingPropertiesForKeys: nil)) ?? []
        return files.filter { $0.pathExtension == "json" }.compactMap { file in
            let id = file.deletingPathExtension().lastPathComponent
            guard id != currentID else { return nil }
            let meta = (try? String(contentsOf: file, encoding: .utf8)) ?? ""
            return ["id": id, "meta": meta, "seconds": Double(size(url(id, "pcm")) / Self.bytesPerSample) / Self.sampleRate]
        }
    }

    /// Finishes a leftover recording. Returns the size of its audio file.
    func recover(id: String) throws -> Int {
        guard id != currentID else { throw RecorderError.alreadyRecording }
        return try encode(id: id)
    }

    func discard(id: String) {
        guard id != currentID else { return }
        for ext in ["pcm", "m4a", "json"] { try? FileManager.default.removeItem(at: url(id, ext)) }
    }

    // MARK: Microphone

    private func microphoneAllowed() async -> Bool {
        if Self.usesTestSound { return true }
        return await AVAudioApplication.requestRecordPermission()
    }

    private func openMicrophone() throws {
        #if DEBUG
        if let path = Self.testSound { return try openTestSound(path) }
        #endif
        // Mixing lets a video or a call on the speaker keep playing. The headset microphone is left
        // out on purpose: the built-in one hears the whole room.
        try session.setCategory(.playAndRecord, mode: .default, options: [.mixWithOthers, .defaultToSpeaker, .allowBluetoothA2DP])
        try session.setActive(true)

        engine.stop()
        engine = AVAudioEngine()
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0, let converter = AVAudioConverter(from: format, to: target) else {
            throw RecorderError.noInput
        }
        input.installTap(onBus: 0, bufferSize: 4096, format: format) { [weak self] buffer, _ in
            self?.accept(buffer, through: converter)
        }
        engine.prepare()
        try engine.start()
        fileQueue.sync {
            lastSampleAt = Date()
            lastSoundAt = Date()
        }
    }

    private func closeMicrophone() {
        #if DEBUG
        testFeed?.cancel()
        testFeed = nil
        if Self.usesTestSound { return }
        #endif
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
    }

    private func accept(_ buffer: AVAudioPCMBuffer, through converter: AVAudioConverter) {
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * target.sampleRate / buffer.format.sampleRate) + 64
        guard let output = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: capacity) else { return }
        var handed = false
        var problem: NSError?
        converter.convert(to: output, error: &problem) { _, status in
            if handed {
                status.pointee = .noDataNow
                return nil
            }
            handed = true
            status.pointee = .haveData
            return buffer
        }
        guard problem == nil, output.frameLength > 0, let channel = output.int16ChannelData?[0] else { return }

        let frames = Int(output.frameLength)
        var peak = 0
        for index in 0..<frames { peak = max(peak, abs(Int(channel[index]))) }
        let data = Data(bytes: channel, count: frames * Self.bytesPerSample)
        fileQueue.async { [weak self] in
            guard let self, let handle = self.handle else { return }
            guard (try? handle.write(contentsOf: data)) != nil else { return }
            self.samples += frames
            self.level = min(1, Float(peak) / 24_000)
            self.lastSampleAt = Date()
            if peak > 0 { self.lastSoundAt = Date() }
        }
    }

    // MARK: Test sound

    #if DEBUG
    /// Development builds can play a sound file into the recorder instead of the microphone, at the
    /// speed it would really arrive. Everything after the microphone is the real code.
    private static let testSound = ProcessInfo.processInfo.environment["NOTULA_TEST_SOUND"]
    private static let usesTestSound = testSound != nil
    private var testFeed: DispatchSourceTimer?

    private func openTestSound(_ path: String) throws {
        let file = try AVAudioFile(forReading: URL(fileURLWithPath: path))
        guard let converter = AVAudioConverter(from: file.processingFormat, to: target) else { throw RecorderError.noInput }
        let step = AVAudioFrameCount(file.processingFormat.sampleRate / 10)
        // Picks up where the recording is, so a pause does not restart the sound.
        file.framePosition = min(file.length, AVAudioFramePosition(Double(fileQueue.sync { samples }) / Self.sampleRate * file.processingFormat.sampleRate))
        let feed = DispatchSource.makeTimerSource(queue: DispatchQueue(label: "id.ymd.notula.test-sound"))
        feed.schedule(deadline: .now(), repeating: 0.1)
        feed.setEventHandler { [weak self] in
            if file.framePosition >= file.length { file.framePosition = 0 }
            guard let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: step), (try? file.read(into: buffer, frameCount: step)) != nil else { return }
            self?.accept(buffer, through: converter)
        }
        fileQueue.sync {
            lastSampleAt = Date()
            lastSoundAt = Date()
        }
        testFeed = feed
        feed.resume()
    }
    #else
    private static let usesTestSound = false
    #endif

    // MARK: Staying alive

    /// Another app took the microphone, or gave it back.
    @objc private func interruptionChanged(_ note: Notification) {
        guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt, let kind = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        DispatchQueue.main.async {
            switch kind {
            case .began: self.markInterrupted()
            case .ended: self.recoverMicrophone()
            @unknown default: break
            }
        }
    }

    /// A headset was plugged in or removed, which changes the input format.
    @objc private func engineReconfigured(_ note: Notification) {
        guard let source = note.object as? AVAudioEngine, source === engine else { return }
        DispatchQueue.main.async { self.reopenIfRecording() }
    }

    @objc private func servicesReset() {
        DispatchQueue.main.async { self.reopenIfRecording() }
    }

    @objc private func cameForward() {
        if state == .interrupted { recoverMicrophone() }
    }

    private func reopenIfRecording() {
        guard state == .recording else { return }
        closeMicrophone()
        do { try openMicrophone() } catch { markInterrupted() }
    }

    private func markInterrupted() {
        guard state == .recording else { return }
        state = .interrupted
        closeMicrophone()
        announce(title: say("Rekaman terhenti sementara", "Recording is on hold"), body: say("Mikrofon dipakai aplikasi lain. Buka Notula setelah selesai untuk melanjutkan.", "Another app is using the microphone. Open Notula afterwards to continue."))
    }

    private func recoverMicrophone() {
        guard state == .interrupted else { return }
        do {
            try openMicrophone()
            state = .recording
            UNUserNotificationCenter.current().removeAllDeliveredNotifications()
        } catch {
            // iOS may refuse to start the microphone from the background. Opening Notula tries again.
        }
    }

    /// Catches the case where sound stops arriving without iOS saying why.
    private func startWatchdog() {
        watchdog?.invalidate()
        watchdog = Timer.scheduledTimer(withTimeInterval: 4, repeats: true) { [weak self] _ in
            guard let self else { return }
            if self.state == .interrupted {
                self.recoverMicrophone()
            } else if self.state == .recording, Date().timeIntervalSince(self.fileQueue.sync { self.lastSampleAt }) > 5 {
                self.reopenIfRecording()
            }
        }
    }

    private func announce(title: String, body: String) {
        guard UIApplication.shared.applicationState != .active else { return }
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "recording", content: content, trigger: nil))
    }

    // MARK: Files

    private func url(_ id: String, _ ext: String) -> URL {
        // Only the characters of a generated id, so a name can never point outside the folder.
        let safe = id.filter { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-") }
        return directoryURL.appendingPathComponent(safe.isEmpty ? "unknown" : safe).appendingPathExtension(ext)
    }

    private func size(_ url: URL) -> Int {
        ((try? FileManager.default.attributesOfItem(atPath: url.path))?[.size] as? Int) ?? 0
    }

    private func read(_ url: URL, offset: Int, length: Int) throws -> Data {
        guard offset >= 0, length > 0, let file = try? FileHandle(forReadingFrom: url) else { throw RecorderError.notFound }
        defer { try? file.close() }
        try file.seek(toOffset: UInt64(offset))
        return try file.read(upToCount: min(length, 4_194_304)) ?? Data()
    }

    @discardableResult
    private func closeFile() -> Double {
        fileQueue.sync {
            try? handle?.close()
            handle = nil
            return Double(samples) / Self.sampleRate
        }
    }

    private func encode(id: String) throws -> Int {
        let source = url(id, "pcm"), destination = url(id, "m4a")
        guard size(source) > 0 else {
            if size(destination) > 0 { return size(destination) }
            throw RecorderError.notFound
        }
        try? FileManager.default.removeItem(at: destination)
        let input = try FileHandle(forReadingFrom: source)
        defer { try? input.close() }
        // The file is only complete once the writer is gone, so it lives in its own scope.
        try autoreleasepool {
            let settings: [String: Any] = [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: Self.sampleRate,
                AVNumberOfChannelsKey: 1,
                AVEncoderBitRateKey: 32_000,
            ]
            let writer = try AVAudioFile(forWriting: destination, settings: settings, commonFormat: .pcmFormatInt16, interleaved: true)
            while let block = try input.read(upToCount: 320_000), !block.isEmpty {
                let frames = AVAudioFrameCount(block.count / Self.bytesPerSample)
                guard frames > 0 else { break }
                guard let buffer = AVAudioPCMBuffer(pcmFormat: writer.processingFormat, frameCapacity: frames), let channel = buffer.int16ChannelData?[0] else {
                    throw RecorderError.encodingFailed
                }
                block.withUnsafeBytes { bytes in
                    _ = memcpy(channel, bytes.baseAddress!, Int(frames) * Self.bytesPerSample)
                }
                buffer.frameLength = frames
                try writer.write(from: buffer)
            }
        }
        let bytes = size(destination)
        guard bytes > 0 else { throw RecorderError.encodingFailed }
        return bytes
    }
}
