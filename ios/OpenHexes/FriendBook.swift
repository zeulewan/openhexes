import Foundation
import Observation

// A book lives for one sign-in. No contact, invitation or room data is written to disk.
@MainActor @Observable
final class FriendBook {
    enum Action: String, Encodable {
        case count, list, search, request, accept, decline, cancel, remove, block, unblock, invite, dismiss
    }

    struct Player: Decodable, Identifiable {
        let username: String
        var id: String { username }
    }

    struct Invitation: Decodable, Identifiable, Equatable {
        let username: String
        let code: String
        let expires: Int
        var id: String { username }

        static func validCode(_ code: String) -> Bool {
            code.wholeMatch(of: #/[A-HJ-NP-Z2-9]{6}/#) != nil
        }

        func valid(at date: Date = .now) -> Bool {
            date.timeIntervalSince1970 < Double(expires) && Self.validCode(code)
        }
    }

    struct ListResponse: Decodable {
        let friends, incoming, outgoing, blocked: [Player]
        let invites: [Invitation]
    }

    private struct Count: Decodable { let count: Int }
    private struct Request: Encodable {
        let username, generation: String
        let action: Action
        let target, code: String?
    }

    let username: String
    private let generation: String
    private(set) var roster: ListResponse?
    private(set) var match: Player?
    private(set) var pending = 0
    private(set) var updating = false
    private(set) var error: String?
    private var revision = 0
    typealias Send = @MainActor (Data) async throws -> (Data, Int)
    private var send: Send?

    init(username: String, generation: String?, send: @escaping Send) {
        self.username = username
        self.generation = generation ?? ""
        self.send = send
    }

    func signOut() {
        send = nil
        roster = nil
        match = nil
        updating = false
        pending = 0
        error = nil
    }

    var signedIn: Bool { send != nil }

    func validTarget(_ name: String) -> Bool {
        name.wholeMatch(of: #/[A-Za-z0-9_-]{3,24}/#) != nil && name.lowercased() != username.lowercased()
    }

    // A slow account badge refresh must never replace the count from a more recent change.
    @discardableResult
    func update(_ action: Action, target: String? = nil, code: String? = nil) async -> Bool {
        guard let send, !updating, !Task.isCancelled else { return false }
        if action != .count && action != .list {
            guard let target, validTarget(target) else { return false }
        }
        if action == .invite {
            guard let code, Invitation.validCode(code) else { return false }
        }
        revision += 1
        let start = revision
        if action != .count {
            updating = true
            error = nil
            match = nil
        }
        defer { if action != .count { updating = false } }
        do {
            let request = Request(username: username, generation: generation, action: action, target: target, code: code)
            let (bytes, status) = try await send(JSONEncoder().encode(request))
            guard self.send != nil, revision == start, !Task.isCancelled else { return false }
            if action == .count {
                guard status == 200 else { return false }
                pending = try JSONDecoder().decode(Count.self, from: bytes).count
            } else if action == .search && status == 200 {
                let found = try JSONDecoder().decode(Player.self, from: bytes)
                guard validTarget(found.username), found.username.lowercased() == target?.lowercased() else {
                    throw URLError(.badServerResponse)
                }
                match = found
            } else if status == 200 {
                let list = try JSONDecoder().decode(ListResponse.self, from: bytes)
                roster = list
                pending = list.incoming.count + list.invites.filter { $0.valid() }.count
            } else {
                let reason = (try? JSONDecoder().decode([String: String].self, from: bytes))?["error"]
                error = [
                    "invalid": "Enter an exact username.", "unavailable": "That username is unavailable.",
                    "friendLimit": "Too many friends or requests.", "expired": "Please sign in again.",
                    "notFriends": "Your friends list changed. Refresh and try again.",
                    "stale": "Your friends list changed. Refresh and try again.",
                    "slow": "Too many requests. Try again in a minute."
                ][reason ?? ""] ?? "Friends are unavailable. Try again later."
                return false
            }
            return true
        } catch {
            if action != .count, self.send != nil, !Task.isCancelled { self.error = "Friends are unavailable. Try again later." }
            return false
        }
    }
}
