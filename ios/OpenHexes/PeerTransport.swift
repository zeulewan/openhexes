import Foundation
@preconcurrency import WebRTC

@MainActor
final class PeerTransport {
    private struct Socket {
        let task: URLSessionWebSocketTask
        var opened = false
        var heartbeat: Task<Void, Never>?
        var deadline: Task<Void, Never>?
        var outbox: [String] = []
        var sending = false
    }

    private let factory = RTCPeerConnectionFactory()
    private var tokens: [String: String] = [:]
    private var sockets: [String: Socket] = [:]
    private var channels: [String: PeerChannel] = [:]
    private var relays: [RTCIceServer] = []
    var onPeer: ((String, String, Any) -> Void)?
    var onConnection: ((String, String, String) -> Void)?

    // The shared room code handles renewal and filters the ICE URLs on both clients.
    static func requestRelay() async -> String {
        var request = URLRequest(url: URL(string: "https://openhexes.com/api/ice")!,
                                 cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 2.5)
        request.httpMethod = "POST"
        request.httpShouldHandleCookies = false
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              let http = response as? HTTPURLResponse, http.statusCode == 200,
              http.url == request.url, data.count < 16384 else { return "null" }
        return String(decoding: data, as: UTF8.self)
    }

    func configureRelay(_ json: String) {
        struct Server: Decodable {
            let urls: [String]
            let username: String
            let credential: String
        }
        let servers = try? JSONDecoder().decode([Server].self, from: Data(json.utf8))
        relays = (servers ?? []).map { RTCIceServer(urlStrings: $0.urls, username: $0.username, credential: $0.credential) }
    }

    func open(key: String, id: String) {
        if let socket = sockets[key], socket.task.state == .running { return }
        let token = tokens[key] ?? UUID().uuidString
        tokens[key] = token
        var url = URLComponents(string: "wss://0.peerjs.com/peerjs")!
        url.queryItems = [
            URLQueryItem(name: "key", value: "peerjs"),
            URLQueryItem(name: "id", value: id),
            URLQueryItem(name: "token", value: token),
            URLQueryItem(name: "version", value: "1.5.4")
        ]
        let task = URLSession.shared.webSocketTask(with: url.url!)
        task.maximumMessageSize = 256 * 1024
        sockets[key] = Socket(task: task)
        task.resume()
        sockets[key]?.deadline = Task { [weak self, weak task] in
            try? await Task.sleep(for: .seconds(12))
            guard !Task.isCancelled, let task else { return }
            self?.fail(key, task, type: "network", message: "The room service did not respond.")
        }
        Task { [weak self, weak task] in
            guard let task else { return }
            do {
                while !Task.isCancelled {
                    let message = try await task.receive()
                    guard let self, sockets[key]?.task === task else { return }
                    if case let .string(text) = message { received(text, peer: key, task: task) }
                }
            } catch {
                self?.fail(key, task, type: "network", message: error.localizedDescription)
            }
        }
    }

    func close(peer: String) {
        tokens.removeValue(forKey: peer)
        if let socket = sockets.removeValue(forKey: peer) {
            socket.heartbeat?.cancel()
            socket.deadline?.cancel()
            socket.task.cancel(with: .normalClosure, reason: nil)
        }
        let keys = channels.values.filter { $0.peer == peer }.map(\.key)
        for key in keys { close(connection: key) }
    }

    func close(connection: String) {
        guard let channel = channels.removeValue(forKey: connection) else { return }
        channel.close()
        onConnection?(connection, "close", "null")
    }

    func connect(peer: String, connection: String, remote: String) {
        guard let channel = makeChannel(peer: peer, key: connection, remote: remote) else { return }
        channel.makeOffer()
    }

    func send(connection: String, json: String) {
        channels[connection]?.send(json)
    }

    fileprivate func signal(_ type: String, from channel: PeerChannel, payload: [String: Any]) {
        var body = payload
        body["type"] = "data"
        body["connectionId"] = channel.wireID
        write(["type": type, "dst": channel.remote, "payload": body], peer: channel.peer)
    }

    fileprivate func event(_ name: String, key: String, json: String = "null") {
        guard channels[key] != nil else { return }
        onConnection?(key, name, json)
    }

    private func fail(_ key: String, _ task: URLSessionWebSocketTask, type: String, message: String) {
        guard let socket = sockets[key], socket.task === task else { return }
        sockets.removeValue(forKey: key)
        socket.deadline?.cancel()
        socket.heartbeat?.cancel()
        task.cancel()
        if socket.opened {
            onPeer?(key, "disconnected", NSNull())
        } else {
            onPeer?(key, "error", ["type": type, "message": message])
        }
    }

    private func received(_ text: String, peer: String, task: URLSessionWebSocketTask) {
        guard let object = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
              let type = object["type"] as? String else { return }
        let payload = object["payload"] as? [String: Any] ?? [:]
        switch type {
        case "OPEN":
            guard sockets[peer]?.opened == false else { return }
            sockets[peer]?.opened = true
            sockets[peer]?.deadline?.cancel()
            sockets[peer]?.heartbeat = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(5))
                    guard !Task.isCancelled, let self else { return }
                    write(["type": "HEARTBEAT"], peer: peer)
                }
            }
            onPeer?(peer, "open", NSNull())
        case "ID-TAKEN", "INVALID-KEY", "ERROR":
            fail(peer, task, type: type == "ID-TAKEN" ? "unavailable-id" : "server-error",
                 message: payload["msg"] as? String ?? "The room service rejected the connection.")
        case "EXPIRE":
            onPeer?(peer, "error", ["type": "peer-unavailable", "message": "No room has that code."])
        case "OFFER", "ANSWER", "CANDIDATE":
            guard let source = object["src"] as? String,
                  let wireID = payload["connectionId"] as? String, wireID.count <= 128,
                  payload["type"] as? String == "data" else { return }
            let existing = channels.values.first { $0.peer == peer && $0.remote == source && $0.wireID == wireID }
            if type == "OFFER", existing == nil {
                guard (payload["serialization"] as? String ?? "binary") == "binary",
                      channels.values.filter({ $0.peer == peer }).count < 16,
                      let channel = makeChannel(peer: peer, key: UUID().uuidString, remote: source, wireID: wireID) else { return }
                onPeer?(peer, "connection", channel.key)
                channel.accept(payload)
            } else if type == "ANSWER" {
                existing?.accept(payload, answer: true)
            } else if type == "CANDIDATE", let candidate = payload["candidate"] as? [String: Any] {
                existing?.addCandidate(candidate)
            }
        default:
            break
        }
    }

    private func makeChannel(peer: String, key: String, remote: String, wireID: String? = nil) -> PeerChannel? {
        let config = RTCConfiguration()
        config.sdpSemantics = .unifiedPlan
        config.iceServers = [RTCIceServer(urlStrings: [
            "stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"
        ])] + relays
        let constraints = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)
        guard let connection = factory.peerConnection(with: config, constraints: constraints, delegate: nil) else { return nil }
        let channel = PeerChannel(key: key, peer: peer, wireID: wireID ?? key,
                                  remote: remote, rtc: connection, transport: self)
        channels[key] = channel
        return channel
    }

    private func write(_ message: [String: Any], peer: String) {
        guard let socket = sockets[peer], socket.opened, socket.outbox.count < 200,
              let data = try? JSONSerialization.data(withJSONObject: message) else { return }
        sockets[peer]?.outbox.append(String(decoding: data, as: UTF8.self))
        flush(peer)
    }

    private func flush(_ peer: String) {
        guard let socket = sockets[peer], !socket.sending, let message = socket.outbox.first else { return }
        sockets[peer]?.sending = true
        sockets[peer]?.outbox.removeFirst()
        Task { [weak self] in
            do {
                try await socket.task.send(.string(message))
                guard let self, sockets[peer]?.task === socket.task else { return }
                sockets[peer]?.sending = false
                flush(peer)
            } catch {
                self?.fail(peer, socket.task, type: "network", message: error.localizedDescription)
            }
        }
    }
}

@MainActor
private final class PeerChannel: NSObject {
    let key: String
    let peer: String
    let wireID: String
    let remote: String
    private let rtc: RTCPeerConnection
    private weak var transport: PeerTransport?
    private var data: RTCDataChannel?
    private var remoteReady = false
    private var localReady = false
    private var remoteCandidates: [RTCIceCandidate] = []
    private var localCandidates: [[String: Any]] = []
    private var chunkID = 0
    private struct Transfer {
        let total: Int
        var parts: [Int: Data] = [:]
    }
    private var inbound: [Int: Transfer] = [:]
    private var opened = false
    private var deadline: Task<Void, Never>?

    init(key: String, peer: String, wireID: String, remote: String, rtc: RTCPeerConnection, transport: PeerTransport) {
        self.key = key
        self.peer = peer
        self.wireID = wireID
        self.remote = remote
        self.rtc = rtc
        self.transport = transport
        super.init()
        rtc.delegate = self
        deadline = Task { [weak self] in
            try? await Task.sleep(for: .seconds(14))
            guard !Task.isCancelled, let self, !opened else { return }
            transport.close(connection: key)
        }
    }

    func close() {
        deadline?.cancel()
        data?.delegate = nil
        rtc.delegate = nil
        data?.close()
        rtc.close()
    }

    func makeOffer() {
        let config = RTCDataChannelConfiguration()
        config.isOrdered = true
        guard let channel = rtc.dataChannel(forLabel: wireID, configuration: config) else { return failed() }
        attach(channel)
        rtc.offer(for: RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)) { [weak self] sdp, _ in
            DispatchQueue.main.async {
                guard let self, let sdp else { self?.failed(); return }
                self.publish(sdp, type: "OFFER")
            }
        }
    }

    func accept(_ payload: [String: Any], answer: Bool = false) {
        guard let packet = payload["sdp"] as? [String: Any],
              let sdp = packet["sdp"] as? String, sdp.count < 64_000 else { return failed() }
        rtc.setRemoteDescription(RTCSessionDescription(type: answer ? .answer : .offer, sdp: sdp)) { [weak self] error in
            DispatchQueue.main.async {
                guard let self, error == nil else { self?.failed(); return }
                self.remoteReady = true
                for candidate in self.remoteCandidates { self.rtc.add(candidate) { _ in } }
                self.remoteCandidates.removeAll()
                if !answer {
                    self.rtc.answer(for: RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)) { [weak self] sdp, _ in
                        DispatchQueue.main.async {
                            guard let self, let sdp else { self?.failed(); return }
                            self.publish(sdp, type: "ANSWER")
                        }
                    }
                }
            }
        }
    }

    func addCandidate(_ payload: [String: Any]) {
        guard let sdp = payload["candidate"] as? String, sdp.count < 4096,
              let index = payload["sdpMLineIndex"] as? Int32, (0...8).contains(index) else { return }
        let candidate = RTCIceCandidate(sdp: sdp, sdpMLineIndex: index, sdpMid: payload["sdpMid"] as? String)
        if remoteReady { rtc.add(candidate) { _ in } } else if remoteCandidates.count < 64 { remoteCandidates.append(candidate) }
    }

    private func publish(_ sdp: RTCSessionDescription, type: String) {
        rtc.setLocalDescription(sdp) { [weak self] error in
            DispatchQueue.main.async {
                guard let self, error == nil else { self?.failed(); return }
                var payload: [String: Any] = ["sdp": ["type": type.lowercased(), "sdp": sdp.sdp]]
                if type == "OFFER" {
                    payload["label"] = self.wireID
                    payload["reliable"] = true
                    payload["serialization"] = "binary"
                }
                self.transport?.signal(type, from: self, payload: payload)
                self.localReady = true
                for candidate in self.localCandidates { self.transport?.signal("CANDIDATE", from: self, payload: candidate) }
                self.localCandidates.removeAll()
            }
        }
    }

    private func attach(_ channel: RTCDataChannel) {
        data = channel
        channel.delegate = self
        changed(channel.readyState)
    }

    private func changed(_ state: RTCDataChannelState) {
        if state == .open, !opened {
            opened = true
            deadline?.cancel()
            transport?.event("open", key: key)
        } else if state == .closed {
            transport?.close(connection: key)
        }
    }

    private func failed() {
        transport?.event("error", key: key, json: #"{"type":"webrtc","message":"The room connection failed."}"#)
        transport?.close(connection: key)
    }

    func send(_ json: String) {
        guard let data, data.readyState == .open,
              let value = try? JSONSerialization.jsonObject(with: Data(json.utf8)),
              let bytes = try? BinaryPack.encode(value) else { return }
        let mtu = 16_300
        if bytes.count <= mtu {
            if !data.sendData(RTCDataBuffer(data: bytes, isBinary: true)) { failed() }
            return
        }

        chunkID += 1
        let count = (bytes.count + mtu - 1) / mtu
        for index in 0..<count {
            let range = (index * mtu)..<min((index + 1) * mtu, bytes.count)
            guard let chunk = try? BinaryPack.encode([
                "__peerData": chunkID, "n": index, "total": count, "data": bytes.subdata(in: range)
            ]), data.sendData(RTCDataBuffer(data: chunk, isBinary: true)) else { return failed() }
        }
    }

    private func received(_ bytes: Data, allowChunks: Bool = true) {
        guard let decoded = try? BinaryPack.decode(bytes) as? [String: Any] else { return }
        if let marker = decoded["__peerData"] as? [String: Any], marker["type"] as? String == "close" {
            transport?.close(connection: key)
            return
        }
        if let transferID = decoded["__peerData"] as? Int {
            guard allowChunks, let count = decoded["total"] as? Int, (2...129).contains(count),
                  let index = decoded["n"] as? Int, (0..<count).contains(index),
                  let part = decoded["data"] as? Data, part.count <= 16_300,
                  inbound[transferID] != nil || inbound.count < 8 else { return }
            var transfer = inbound[transferID] ?? Transfer(total: count)
            guard transfer.total == count else { return }
            transfer.parts[index] = part
            if transfer.parts.count == count {
                inbound.removeValue(forKey: transferID)
                var joined = Data()
                for i in 0..<count { if let part = transfer.parts[i] { joined.append(part) } }
                received(joined, allowChunks: false)
            } else {
                inbound[transferID] = transfer
            }
            return
        }
        guard let json = try? JSONSerialization.data(withJSONObject: decoded) else { return }
        transport?.event("data", key: key, json: String(decoding: json, as: UTF8.self))
    }
}

extension PeerChannel: RTCPeerConnectionDelegate, RTCDataChannelDelegate {
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didChange stateChanged: RTCSignalingState) {}
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didAdd stream: RTCMediaStream) {}
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didRemove stream: RTCMediaStream) {}
    nonisolated func peerConnectionShouldNegotiate(_ peerConnection: RTCPeerConnection) {}
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceGatheringState) {}
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didRemove candidates: [RTCIceCandidate]) {}

    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceConnectionState) {
        guard newState == .failed else { return }
        DispatchQueue.main.async { [weak self] in self?.failed() }
    }

    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didGenerate candidate: RTCIceCandidate) {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            let body = ["candidate": [
                "candidate": candidate.sdp, "sdpMid": candidate.sdpMid as Any? ?? NSNull(),
                "sdpMLineIndex": candidate.sdpMLineIndex
            ]]
            if localReady { transport?.signal("CANDIDATE", from: self, payload: body) } else { localCandidates.append(body) }
        }
    }

    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didOpen dataChannel: RTCDataChannel) {
        DispatchQueue.main.async { [weak self] in self?.attach(dataChannel) }
    }

    nonisolated func dataChannelDidChangeState(_ dataChannel: RTCDataChannel) {
        let state = dataChannel.readyState
        DispatchQueue.main.async { [weak self] in self?.changed(state) }
    }

    nonisolated func dataChannel(_ dataChannel: RTCDataChannel, didReceiveMessageWith buffer: RTCDataBuffer) {
        let bytes = buffer.data
        DispatchQueue.main.async { [weak self] in self?.received(bytes) }
    }
}
