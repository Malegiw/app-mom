import UIKit
import WebKit

/// Shows the published Notula web app, so the app updates itself whenever the site does.
final class WebViewController: UIViewController {
    static let published = URL(string: "https://malegiw.github.io/app-mom/")!

    private let recorder: BackgroundRecorder
    private let transcriber: DeviceTranscriber
    private let home: URL
    private var webView: WKWebView!
    private let offline = UIStackView()
    private var downloads: [ObjectIdentifier: URL] = [:]

    init(recorder: BackgroundRecorder, transcriber: DeviceTranscriber) {
        self.recorder = recorder
        self.transcriber = transcriber
        var address = Self.published
        #if DEBUG
        // Lets a development build show a local copy of the app.
        if let override = ProcessInfo.processInfo.environment["NOTULA_URL"], let url = URL(string: override) { address = url }
        #endif
        home = address
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground

        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        // App-bound pages keep their storage for good and work offline through the service worker.
        configuration.limitsNavigationsToAppBoundDomains = home == Self.published
        configuration.userContentController.addScriptMessageHandler(Bridge(recorder: recorder, transcriber: transcriber, allowedHost: home.host ?? ""), contentWorld: .page, name: Bridge.name)

        webView = WKWebView(frame: view.bounds, configuration: configuration)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.allowsBackForwardNavigationGestures = true
        webView.isOpaque = false
        webView.backgroundColor = .systemBackground
        webView.navigationDelegate = self
        webView.uiDelegate = self
        #if DEBUG
        webView.isInspectable = true
        #endif
        view.addSubview(webView)
        buildOfflineNotice()
        webView.load(URLRequest(url: home))
    }

    /// Opens a page inside the app from a `notula://` link, such as the one that connects the engine.
    func open(link: URL) {
        // Shortcuts came back. The page notices by itself and picks up the outcome.
        if link.scheme == "notula", link.host == "claude" { return ClaudeExchange.returned(link) }
        guard link.scheme == "notula", let parts = URLComponents(url: link, resolvingAgainstBaseURL: false) else { return }
        let page = (parts.host ?? "") + parts.path
        let query = parts.percentEncodedQuery.map { "?\($0)" } ?? ""
        guard let target = URL(string: "\(home.absoluteString)#/\(page)\(query)") else { return }
        if webView?.url == nil {
            webView?.load(URLRequest(url: target))
        } else {
            webView?.callAsyncJavaScript("location.hash = hash", arguments: ["hash": "#/\(page)\(query)"], in: nil, in: .page)
        }
    }

    private func buildOfflineNotice() {
        let label = UILabel()
        label.text = say("Notula belum bisa dibuka. Periksa koneksi internet, lalu coba lagi.", "Notula cannot be opened yet. Check the internet connection, then try again.")
        label.numberOfLines = 0
        label.textAlignment = .center
        label.font = .preferredFont(forTextStyle: .body)
        label.adjustsFontForContentSizeCategory = true
        let button = UIButton(configuration: .filled(), primaryAction: UIAction(title: say("Coba lagi", "Try again")) { [weak self] _ in
            guard let self else { return }
            self.offline.isHidden = true
            self.webView.load(URLRequest(url: self.home))
        })
        offline.axis = .vertical
        offline.spacing = 16
        offline.alignment = .center
        offline.addArrangedSubview(label)
        offline.addArrangedSubview(button)
        offline.isHidden = true
        offline.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(offline)
        NSLayoutConstraint.activate([
            offline.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            offline.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            offline.widthAnchor.constraint(lessThanOrEqualToConstant: 320),
            offline.leadingAnchor.constraint(greaterThanOrEqualTo: view.leadingAnchor, constant: 24),
        ])
    }
}

extension WebViewController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.shouldPerformDownload { return decisionHandler(.download) }
        guard let url = action.request.url, action.targetFrame?.isMainFrame ?? true else { return decisionHandler(.allow) }
        if url.scheme == "blob" || url.scheme == "about" || url.host == home.host { return decisionHandler(.allow) }
        UIApplication.shared.open(url)
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard (error as NSError).code != NSURLErrorCancelled else { return }
        offline.isHidden = false
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        offline.isHidden = true
    }

    /// iOS may clear the page from memory while Notula is minimized. The recording is not part of the
    /// page, so it carries on, and the reloaded page picks it up again.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }
}

extension WebViewController: WKUIDelegate {
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { UIApplication.shared.open(url) }
        return nil
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(origin.host == home.host ? .grant : .deny)
    }
}

extension WebViewController: WKDownloadDelegate {
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let file = folder.appendingPathComponent(suggestedFilename)
        downloads[ObjectIdentifier(download)] = file
        completionHandler(file)
    }

    /// Exported Word, Excel, and PowerPoint files go to the share sheet: Files, Mail, Teams, and so on.
    func downloadDidFinish(_ download: WKDownload) {
        guard let file = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        sheet.popoverPresentationController?.permittedArrowDirections = []
        present(sheet, animated: true)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        downloads.removeValue(forKey: ObjectIdentifier(download))
    }
}
