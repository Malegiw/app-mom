import AppIntents
import UIKit

/// Minutes through the Claude app on this device, under the person's own Claude plan.
///
/// An app may not sign in with someone's Claude subscription. The Claude app does offer its "Ask
/// Claude" action to the Shortcuts app, though, so one shortcut connects the two:
///   1. "Get transcript for Claude" (Notula) hands over the waiting request,
///   2. "Ask Claude" (Claude) answers it,
///   3. "Save minutes from Claude" (Notula) brings the answer back.
/// Both sides are kept on disk, because iOS may close Notula while Claude is writing.
enum ClaudeExchange {
    /// The shortcut must carry this name, so Notula can start it.
    static let shortcutName = "Notula"

    private struct Request: Codable {
        var id: String
        var prompt: String
    }

    private struct Outcome: Codable {
        var id: String
        var answer: String?
        var error: String?
    }

    private static var folder: URL {
        let url = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Claude", isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    private static var requestFile: URL { folder.appendingPathComponent("request.json") }
    private static var outcomeFile: URL { folder.appendingPathComponent("outcome.json") }

    private static func read<T: Decodable>(_ file: URL) -> T? {
        (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(T.self, from: $0) }
    }

    // MARK: From the page

    /// Stores the request and starts the shortcut. Returns false when Shortcuts could not be opened.
    @MainActor
    static func ask(id: String, prompt: String) async throws -> Bool {
        try? FileManager.default.removeItem(at: outcomeFile)
        try JSONEncoder().encode(Request(id: id, prompt: prompt)).write(to: requestFile, options: .atomic)
        var link = URLComponents(string: "shortcuts://x-callback-url/run-shortcut")!
        link.queryItems = [
            URLQueryItem(name: "name", value: shortcutName),
            URLQueryItem(name: "x-success", value: "notula://claude/selesai/\(id)"),
            URLQueryItem(name: "x-cancel", value: "notula://claude/batal/\(id)"),
            URLQueryItem(name: "x-error", value: "notula://claude/gagal/\(id)"),
        ]
        guard let url = link.url else { return false }
        return await UIApplication.shared.open(url)
    }

    /// What became of the last request: still waiting, an answer, or a problem.
    static func status() -> [String: Any] {
        if let outcome: Outcome = read(outcomeFile) {
            var reply: [String: Any] = ["id": outcome.id]
            if let answer = outcome.answer { reply["answer"] = answer }
            if let error = outcome.error { reply["error"] = error }
            return reply
        }
        let request: Request? = read(requestFile)
        return ["id": request?.id ?? "", "waiting": request != nil]
    }

    static func clear() {
        try? FileManager.default.removeItem(at: requestFile)
        dropOutcome()
    }

    /// Lets go of an answer that belonged to an earlier request, and keeps waiting for the right one.
    static func dropOutcome() {
        try? FileManager.default.removeItem(at: outcomeFile)
    }

    /// The names of the three steps as the Shortcuts app shows them on this device.
    static func steps() -> [String: String] {
        let indonesian = Locale.preferredLanguages.first?.hasPrefix("id") ?? true
        return [
            "get": String(localized: GetTranscriptIntent.title),
            "ask": indonesian ? "Tanya Claude" : "Ask Claude",
            "save": String(localized: SaveMinutesIntent.title),
        ]
    }

    /// Shortcuts reports back through a `notula://claude/...` link when it stops.
    static func returned(_ link: URL) {
        // notula://claude/<what happened>/<request>. A shortcut from an earlier request has no say here.
        let path = link.pathComponents
        guard let request: Request = read(requestFile), path.count == 3, path[2] == request.id, (read(outcomeFile) as Outcome?) == nil else { return }
        let detail = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "errorMessage" }?.value
        switch path[1] {
        case "batal": store(Outcome(id: request.id, error: say("Pintasan dihentikan sebelum Claude selesai.", "The shortcut was stopped before Claude finished.")))
        case "gagal": store(Outcome(id: request.id, error: [say("Pintasan Notula gagal dijalankan.", "The Notula shortcut failed."), detail].compactMap { $0 }.joined(separator: " ")))
        default: store(Outcome(id: request.id, error: say("Pintasan selesai tanpa menyimpan jawaban. Periksa langkah ketiganya di Pengaturan Notula.", "The shortcut finished without saving an answer. Check its third step in Notula's Settings.")))
        }
    }

    private static func store(_ outcome: Outcome) {
        try? JSONEncoder().encode(outcome).write(to: outcomeFile, options: .atomic)
    }

    // MARK: From the shortcut

    static func waitingPrompt() throws -> String {
        guard let request: Request = read(requestFile) else { throw ExchangeError.nothingWaiting }
        return request.prompt
    }

    static func save(answer: String) throws {
        guard let request: Request = read(requestFile) else { throw ExchangeError.nothingWaiting }
        store(Outcome(id: request.id, answer: answer))
    }
}

enum ExchangeError: Error, CustomLocalizedStringResourceConvertible {
    case nothingWaiting

    var localizedStringResource: LocalizedStringResource { "Tidak ada rapat yang menunggu. Mulai dari tombol Buat notulen di Notula." }
}

struct GetTranscriptIntent: AppIntent {
    static let title: LocalizedStringResource = "Ambil transkrip untuk Claude"
    static let description = IntentDescription("Memberikan transkrip rapat yang menunggu notulen, lengkap dengan petunjuk untuk Claude.")

    func perform() async throws -> some IntentResult & ReturnsValue<String> {
        .result(value: try ClaudeExchange.waitingPrompt())
    }
}

struct SaveMinutesIntent: AppIntent {
    static let title: LocalizedStringResource = "Simpan notulen dari Claude"
    static let description = IntentDescription("Membuka Notula dan menyusun notulen dari jawaban Claude.")
    static let openAppWhenRun = true

    /// Fills itself with the result of the step before it, which is Claude's answer.
    @Parameter(title: "Jawaban Claude", inputConnectionBehavior: .connectToPreviousIntentResult)
    var answer: String

    static var parameterSummary: some ParameterSummary {
        Summary("Simpan \(\.$answer) ke Notula")
    }

    func perform() async throws -> some IntentResult {
        try ClaudeExchange.save(answer: answer)
        return .result()
    }
}
