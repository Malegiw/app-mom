import WebKit

/// Answers the web app's requests. The page calls
/// `webkit.messageHandlers.notula.postMessage({ command, ... })` and receives a promise.
final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
    static let name = "notula"

    private let recorder: BackgroundRecorder
    private let allowedHost: String
    private let work = DispatchQueue(label: "id.ymd.notula.bridge", qos: .userInitiated)

    init(recorder: BackgroundRecorder, allowedHost: String) {
        self.recorder = recorder
        self.allowedHost = allowedHost
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        // Only Notula's own page may reach the microphone and the recordings.
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == allowedHost,
              let body = message.body as? [String: Any], let command = body["command"] as? String else {
            replyHandler(nil, say("Permintaan tidak dikenal.", "Unknown request."))
            return
        }
        let id = body["id"] as? String ?? ""

        switch command {
        case "language":
            Language.chosen = body["language"] as? String
            replyHandler(true, nil)
        case "start":
            Task { @MainActor in
                do {
                    try await self.recorder.start(id: id, meta: body["meta"] as? String ?? "")
                    replyHandler(self.recorder.status(), nil)
                } catch {
                    replyHandler(nil, error.localizedDescription)
                }
            }
        case "status":
            replyHandler(recorder.status(), nil)
        case "pause":
            recorder.pause()
            replyHandler(recorder.status(), nil)
        case "resume":
            answer(replyHandler) {
                try self.recorder.resume()
                return self.recorder.status()
            }
        case "stop":
            answer(replyHandler) {
                let result = try self.recorder.stop()
                return ["id": result.id, "seconds": result.seconds, "bytes": result.bytes]
            }
        case "leftovers":
            replyHandler(recorder.leftovers(), nil)
        case "discard":
            recorder.discard(id: id)
            replyHandler(true, nil)
        case "recover":
            answerLater(replyHandler) { ["bytes": try self.recorder.recover(id: id)] }
        case "samples":
            let from = body["from"] as? Int ?? 0, count = body["count"] as? Int ?? 0
            answerLater(replyHandler) { try self.recorder.readSamples(id: id, from: from, count: count).base64EncodedString() }
        case "audio":
            let offset = body["offset"] as? Int ?? 0, length = body["length"] as? Int ?? 0
            answerLater(replyHandler) { try self.recorder.readAudio(id: id, offset: offset, length: length).base64EncodedString() }
        default:
            replyHandler(nil, say("Perintah tidak dikenal.", "Unknown command."))
        }
    }

    private func answer(_ reply: @escaping (Any?, String?) -> Void, _ body: () throws -> Any) {
        do { reply(try body(), nil) } catch { reply(nil, error.localizedDescription) }
    }

    private func answerLater(_ reply: @escaping (Any?, String?) -> Void, _ body: @escaping () throws -> Any) {
        work.async {
            do {
                let value = try body()
                DispatchQueue.main.async { reply(value, nil) }
            } catch {
                DispatchQueue.main.async { reply(nil, error.localizedDescription) }
            }
        }
    }
}
