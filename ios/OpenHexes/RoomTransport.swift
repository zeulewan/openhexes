import Foundation

/// The server-room transport has no account credentials or access to the peer broker.
/// The shared room client owns rejoining and resynchronizing after a lock.
@MainActor
final class RoomTransport {
    private final class Socket {
        let task: URLSessionWebSocketTask
        var messages: [String] = []
        var sending = false
        var closing = false

        init(task: URLSessionWebSocketTask) { self.task = task }
    }

    private var sockets: [String: Socket] = [:]
    var onEvent: ((String, String, String, Int) -> Void)?
    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.urlCredentialStorage = nil
        config.urlCache = nil
        let delegate = RoomEvents { [weak self] task in
            guard let self, let key = task.taskDescription, let socket = sockets[key],
                  socket.task === task, !socket.closing else { return }
            onEvent?(key, "open", "", 0)
        }
        return URLSession(configuration: config, delegate: delegate, delegateQueue: .main)
    }()

    // Construct the URL here. JavaScript can supply only an ASCII room code.
    static func endpoint(_ code: String) -> URL? {
        guard code.utf8.count == 6, code.utf8.allSatisfy({ (65...90).contains($0) || (48...57).contains($0) }) else { return nil }
        return URL(string: "wss://openhexes.com/api/rooms/v1/" + code)
    }

    func open(_ key: String, code: String) -> Bool {
        guard let url = Self.endpoint(code), sockets[key] == nil, sockets.count < 8 else { return false }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.httpShouldHandleCookies = false
        let task = session.webSocketTask(with: request)
        task.taskDescription = key
        task.maximumMessageSize = 2 * 1024 * 1024
        sockets[key] = Socket(task: task)
        task.resume()
        Task { [weak self] in
            do {
                while !Task.isCancelled {
                    let message = try await task.receive()
                    guard let self, let socket = sockets[key], socket.task === task else { return }
                    if socket.closing { continue }
                    guard case let .string(text) = message else { break }
                    onEvent?(key, "message", text, 0)
                }
            } catch {
                // A failed handshake, network change and remote close all end the read loop.
            }
            self?.finish(key, task: task)
        }
        return true
    }

    func send(_ key: String, text: String) {
        guard let socket = sockets[key], !socket.closing else { return }
        guard socket.messages.count < 32, text.utf8.count <= 512 * 1024 else {
            finish(key, task: socket.task)
            return
        }
        socket.messages.append(text)
        if socket.sending { return }
        socket.sending = true
        // One writer per socket. A leave or lobby update must follow the last action.
        Task { [weak self] in
            do {
                while self?.sockets[key] === socket, !socket.messages.isEmpty {
                    try await socket.task.send(.string(socket.messages.removeFirst()))
                }
                socket.sending = false
            } catch {
                self?.finish(key, task: socket.task)
            }
        }
    }

    func close(_ key: String) {
        guard let socket = sockets[key], !socket.closing else { return }
        socket.closing = true
        if !socket.sending { return finish(key, task: socket.task) }
        // URLSession can still drop a buffered bye or close after send() returns.
        // Allow the server to close first, with a timeout for broken connections.
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(2))
            self?.finish(key, task: socket.task)
        }
    }

    private func finish(_ key: String, task: URLSessionWebSocketTask) {
        guard let socket = sockets[key], socket.task === task else { return }
        sockets.removeValue(forKey: key)
        let code = task.closeCode == .invalid ? 1006 : task.closeCode.rawValue
        let reason = task.closeReason.flatMap { String(data: $0, encoding: .utf8) } ?? ""
        task.cancel(with: socket.closing ? .normalClosure : .goingAway, reason: nil)
        if !socket.closing { onEvent?(key, "close", reason, code) }
    }
}

private final class RoomEvents: NSObject, URLSessionWebSocketDelegate {
    let opened: @MainActor @Sendable (URLSessionWebSocketTask) -> Void

    init(opened: @escaping @MainActor @Sendable (URLSessionWebSocketTask) -> Void) { self.opened = opened }

    func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol protocol: String?) {
        MainActor.assumeIsolated { opened(webSocketTask) }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
