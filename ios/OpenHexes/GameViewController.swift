import UIKit
import WebKit

final class GameViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private static let gameURL = URL(string: "https://zeulewan.github.io/katanittes/")!
    private let progress = UIActivityIndicatorView(style: .medium)
    private let status = UILabel()
    private let retry = UIButton(type: .system)
    private let loadingView = UIView()
    private var downloadFiles: [WKDownload: URL] = [:]
    private lazy var webView: WKWebView = {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = self
        view.uiDelegate = self
        view.scrollView.contentInsetAdjustmentBehavior = .never
        #if DEBUG
        view.isInspectable = true
        #endif
        return view
    }()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        webView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webView)

        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: safe.topAnchor),
            webView.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
        ])
        installLoadingView()
        loadGame()
    }

    private func installLoadingView() {
        let stack = UIStackView(arrangedSubviews: [progress, status, retry])
        stack.translatesAutoresizingMaskIntoConstraints = false
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 16

        status.font = .preferredFont(forTextStyle: .body)
        status.adjustsFontForContentSizeCategory = true
        status.textAlignment = .center
        status.numberOfLines = 0

        var configuration = UIButton.Configuration.filled()
        configuration.title = String(localized: "Try Again")
        retry.configuration = configuration
        retry.addAction(UIAction { [weak self] _ in self?.loadGame() }, for: .touchUpInside)

        loadingView.backgroundColor = .systemBackground
        loadingView.translatesAutoresizingMaskIntoConstraints = false
        loadingView.addSubview(stack)
        view.addSubview(loadingView)
        NSLayoutConstraint.activate([
            loadingView.topAnchor.constraint(equalTo: webView.topAnchor),
            loadingView.bottomAnchor.constraint(equalTo: webView.bottomAnchor),
            loadingView.leadingAnchor.constraint(equalTo: webView.leadingAnchor),
            loadingView.trailingAnchor.constraint(equalTo: webView.trailingAnchor),
            stack.centerXAnchor.constraint(equalTo: loadingView.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: loadingView.centerYAnchor),
            stack.leadingAnchor.constraint(greaterThanOrEqualTo: loadingView.leadingAnchor, constant: 20),
            stack.trailingAnchor.constraint(lessThanOrEqualTo: loadingView.trailingAnchor, constant: -20),
        ])
    }

    private func loadGame() {
        loadingView.isHidden = false
        retry.isHidden = true
        status.text = String(localized: "Loading OpenHexes…")
        progress.startAnimating()
        webView.load(URLRequest(url: Self.gameURL, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30))
    }

    private func showLoadError() {
        progress.stopAnimating()
        status.text = String(localized: "OpenHexes couldn’t load. Check your connection and try again.")
        retry.isHidden = false
        loadingView.isHidden = false
    }

    private func isGameURL(_ url: URL?) -> Bool {
        guard let url, url.scheme == "https", let host = url.host,
              url.user == nil, url.password == nil, url.port == nil || url.port == 443 else { return false }
        if host == "openhexes.com" || host == "www.openhexes.com" { return true }
        guard host == Self.gameURL.host else { return false }
        let path = url.standardized.path
        return path == "/katanittes" || path.hasPrefix("/katanittes/")
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else {
            decisionHandler(.cancel)
            return
        }
        if action.shouldPerformDownload && isGameURL(action.sourceFrame.request.url)
            && (url.scheme == "blob" || isGameURL(url)) {
            decisionHandler(.download)
        } else if isGameURL(url) {
            if action.targetFrame == nil {
                decisionHandler(.cancel)
                webView.load(action.request)
            } else {
                decisionHandler(.allow)
            }
        } else {
            decisionHandler(.cancel)
            let isUserLink = action.navigationType == .linkActivated
                && isGameURL(action.sourceFrame.request.url)
                && action.sourceFrame.isMainFrame
            if isUserLink && url.scheme == "https" {
                UIApplication.shared.open(url)
            }
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if response.isForMainFrame {
            guard isGameURL(response.response.url) else {
                decisionHandler(.cancel)
                showLoadError()
                return
            }
            if let response = response.response as? HTTPURLResponse, response.statusCode >= 400 {
                decisionHandler(.cancel)
                showLoadError()
                return
            }
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        progress.stopAnimating()
        loadingView.isHidden = true
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { showLoadError() }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { showLoadError() }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        showLoadError()
    }

    private func webAlert(_ message: String) -> UIAlertController {
        UIAlertController(title: "openhexes", message: message, preferredStyle: .alert)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        guard isGameURL(frame.request.url), presentedViewController == nil else {
            completionHandler()
            return
        }
        let alert = webAlert(message)
        alert.addAction(UIAlertAction(title: String(localized: "OK"), style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard isGameURL(frame.request.url), presentedViewController == nil else {
            completionHandler(false)
            return
        }
        let alert = webAlert(message)
        alert.addAction(UIAlertAction(title: String(localized: "Cancel"), style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: String(localized: "OK"), style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
                 defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (String?) -> Void) {
        guard isGameURL(frame.request.url), presentedViewController == nil else {
            completionHandler(nil)
            return
        }
        let alert = webAlert(prompt)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: String(localized: "Cancel"), style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: String(localized: "OK"), style: .default) { [weak alert] _ in
            completionHandler(alert?.textFields?.first?.text)
        })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let filename = (suggestedFilename as NSString).lastPathComponent
        guard !filename.isEmpty, filename != ".", filename != "..",
              (try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)) != nil else {
            completionHandler(nil)
            return
        }
        let file = directory.appendingPathComponent(filename)
        downloadFiles[download] = file
        completionHandler(file)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let file = downloadFiles.removeValue(forKey: download) else { return }
        let directory = file.deletingLastPathComponent()
        guard presentedViewController == nil else {
            try? FileManager.default.removeItem(at: directory)
            return
        }
        let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        share.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: directory) }
        present(share, animated: true)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let file = downloadFiles.removeValue(forKey: download) {
            try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
        }
        guard presentedViewController == nil else { return }
        let alert = webAlert(String(localized: "The export couldn’t be saved. Try exporting again."))
        alert.addAction(UIAlertAction(title: String(localized: "OK"), style: .default))
        present(alert, animated: true)
    }
}
