import Foundation

// Run with swiftc ios/OpenHexes/FriendBook.swift tests/FriendBookTests.swift -o /tmp/test-friends && /tmp/test-friends
@main @MainActor
enum FriendBookTests {
    static func main() async throws {
        let now = Int(Date.now.timeIntervalSince1970)
        let roster = Data("""
        {"friends":[{"username":"Fern"}],"incoming":[{"username":"North"}],
         "outgoing":[{"username":"West"}],"blocked":[{"username":"East"}],
         "invites":[{"username":"Fern","code":"ABCD23","expires":\(now + 900)}]}
        """.utf8)
        let count = Data(#"{"count":3}"#.utf8)
        var sent: [[String: String]] = []
        var response = (count, 200)
        let book = FriendBook(username: "River", generation: "76") { body in
            sent.append(try JSONDecoder().decode([String: String].self, from: body))
            return response
        }
        let counted = await book.update(.count)
        precondition(counted && book.pending == 3 && book.roster == nil)
        precondition(sent.last == ["username": "River", "generation": "76", "action": "count"])
        response = (roster, 200)
        let listed = await book.update(.list)
        precondition(listed && book.pending == 2)
        precondition(sent.last == ["username": "River", "generation": "76", "action": "list"])
        let list = book.roster!
        precondition(list.friends.first?.username == "Fern" && list.incoming.first?.username == "North")
        precondition(list.outgoing.first?.username == "West" && list.blocked.first?.username == "East")
        let invite = list.invites.first!
        precondition(invite.valid(at: Date(timeIntervalSince1970: Double(now + 899))))
        precondition(!invite.valid(at: Date(timeIntervalSince1970: Double(now + 900))))
        for code in ["ABCDE", "ABC2345", "ABC12I", "abcd23"] {
            precondition(!FriendBook.Invitation(username: "Fern", code: code, expires: now + 900).valid())
        }
        // Invalid targets, self-requests and invalid codes must never be sent.
        let initialCount = sent.count
        for target in ["ab", "a b", "a*b", "rIVER", "fern\n", String(repeating: "x", count: 25)] {
            let found = await book.update(.search, target: target)
            precondition(!found && book.match == nil)
        }
        let badCode = await book.update(.invite, target: "Fern", code: "ABC0IO")
        precondition(!badCode && sent.count == initialCount)
        precondition(book.validTarget(String(repeating: "_", count: 24)) && book.validTarget("1_-"))

        // Search only reads the exact canonical username. A response for another account is unusable.
        response = (Data(#"{"username":"Holly"}"#.utf8), 200)
        let found = await book.update(.search, target: "hoLLy")
        precondition(found && book.match?.username == "Holly" && book.pending == 2 && book.roster?.invites == [invite])
        precondition(sent.last == ["username": "River", "generation": "76", "action": "search", "target": "hoLLy"])
        precondition(sent.count == initialCount + 1)
        let mismatched = await book.update(.search, target: "Other")
        precondition(!mismatched && book.match == nil && book.error != nil)
        response = (Data(#"{"error":"unavailable"}"#.utf8), 404)
        let hidden = await book.update(.search, target: "Unknown")
        precondition(!hidden && book.match == nil && book.error == "That username is unavailable.")
        response = (Data(#"{"error":"slow"}"#.utf8), 429)
        let throttled = await book.update(.search, target: "Other")
        precondition(!throttled && book.error == "Too many requests. Try again in a minute.")
        response = (roster, 200)
        let invited = await book.update(.invite, target: "Fern", code: "ABCD23")
        precondition(invited)
        precondition(sent.last == ["username": "River", "generation": "76", "action": "invite", "target": "Fern", "code": "ABCD23"])
        for action in [FriendBook.Action.request, .accept, .decline, .cancel, .block, .unblock, .remove, .dismiss] {
            let updated = await book.update(action, target: "Fern")
            precondition(updated)
            precondition(sent.last == ["username": "River", "generation": "76", "action": action.rawValue, "target": "Fern"])
        }

        response = (Data(#"{"error":"unavailable"}"#.utf8), 404)
        let unknown = await book.update(.request, target: "Unknown")
        precondition(!unknown && book.error != nil && !book.updating && book.roster?.invites == [invite])

        // A count that began before a change must not replace the updated badge.
        var pending: CheckedContinuation<(Data, Int), Never>?
        let other = FriendBook(username: "Fern", generation: nil) { body in
            let fields = try JSONDecoder().decode([String: String].self, from: body)
            precondition(fields["generation"] == "")
            if fields["action"] == "accept" { return (roster, 200) }
            return await withCheckedContinuation { pending = $0 }
        }
        let badge = Task { await other.update(.count) }
        while pending == nil { await Task.yield() }
        let accepted = await other.update(.accept, target: "North")
        precondition(accepted && other.pending == 2)
        pending?.resume(returning: (count, 200))
        let stale = await badge.value
        precondition(!stale && other.pending == 2)
        pending = nil

        // A late response must neither restore signed-out contacts nor allow the old panel to write.
        let loading = Task { await other.update(.list) }
        while pending == nil { await Task.yield() }
        let duplicate = await other.update(.request, target: "North")
        precondition(!duplicate)
        other.signOut()
        pending?.resume(returning: (roster, 200))
        let late = await loading.value
        let signedOut = await other.update(.request, target: "North")
        precondition(!late && !signedOut && other.roster == nil && other.pending == 0 && other.error == nil)
        precondition(!other.signedIn && !other.updating)

        // A late search from the previous account must not expose a result after sign-out.
        pending = nil
        let previous = FriendBook(username: "South", generation: "12") { _ in
            await withCheckedContinuation { pending = $0 }
        }
        let searching = Task { await previous.update(.search, target: "Fern") }
        while pending == nil { await Task.yield() }
        previous.signOut()
        pending?.resume(returning: (Data(#"{"username":"Fern"}"#.utf8), 200))
        let leaked = await searching.value
        precondition(!leaked && previous.match == nil && !previous.signedIn)
        print("Exact searches, requests, invitations, badge races and sign-out passed.")
    }
}
