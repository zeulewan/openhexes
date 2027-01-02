import SwiftUI

struct FriendsPanel: View {
    let store: GameStore
    let book: FriendBook
    var roomCode: String?
    var join: ((FriendBook.Invitation, Bool) -> Void)?
    @Environment(\.scenePhase) private var scene
    @State private var invited = Set<String>()
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        Form {
            if let roomCode {
                Section {
                    LabeledContent(store.t("Room code"), value: roomCode)
                } footer: {
                    Text(store.friendText("Invitations expire in 15 minutes."))
                }
            }
            if book.updating && book.roster == nil { ProgressView() }
            if let error = book.error {
                Section {
                    Text(store.friendText(error)).foregroundStyle(.red)
                    Button(store.t("Try again")) { Task { await book.update(.list) } }
                }
            }
            if book.signedIn && (roomCode == nil || book.roster?.friends.isEmpty == true) {
                FriendSearch(store: store, book: book)
            }
            if let list = book.roster, roomCode == nil {
                invitations(list.invites)
                people(list.incoming, section: .incoming)
            }
            if let list = book.roster {
                people(list.friends, section: .friends)
                if roomCode == nil {
                    people(list.outgoing, section: .outgoing)
                    people(list.blocked, section: .blocked)
                }
            }
        }
        .navigationTitle(roomCode == nil ? store.friendText("Friends") : store.friendText("Invite friends"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { Task { await book.update(.list) } } label: {
                    Label(store.friendText("Refresh"), systemImage: "arrow.clockwise")
                }
                .accessibilityIdentifier("friends-refresh")
            }
        }
        .disabled(book.updating || !book.signedIn)
        .onChange(of: book.signedIn) { _, active in
            if !active { dismiss() }
        }
        .task(id: scene) {
            if scene == .active { await book.update(.list) }
        }
        .refreshable { await book.update(.list) }
    }

    @ViewBuilder private func invitations(_ invites: [FriendBook.Invitation]) -> some View {
        if !invites.isEmpty, let join {
            Section(store.friendText("Invitations")) {
                if !store.snapshot.canJoinInvitation {
                    Text(store.friendText("Leave your current game or room before joining another."))
                        .font(.footnote).foregroundStyle(.secondary)
                }
                ForEach(invites) { invite in
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text(invite.username).font(.headline)
                            Spacer()
                            Text(invite.code).font(.body.monospaced())
                        }
                        TimelineView(.periodic(from: .now, by: 10)) { context in
                            if invite.valid(at: context.date) {
                                VStack(spacing: 8) {
                                    joinButtons(invite, join: join)
                                }
                                .controlSize(.large)
                                .disabled(!store.snapshot.canJoinInvitation)
                            } else {
                                Text(store.friendText("Invitation expired.")).foregroundStyle(.secondary)
                            }
                        }
                        Button(store.friendText("Dismiss")) { Task { await book.update(.dismiss, target: invite.username) } }
                            .accessibilityIdentifier("friend-dismiss-\(invite.username)")
                    }
                    .buttonStyle(.borderless)
                    .padding(.vertical, 4)
                }
            }
        }
    }

    @ViewBuilder private func joinButtons(_ invite: FriendBook.Invitation, join: @escaping (FriendBook.Invitation, Bool) -> Void) -> some View {
        Button { join(invite, false) } label: {
            Text(store.friendText("Join")).frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent)
        .accessibilityIdentifier("friend-join-\(invite.username)")
        Button { join(invite, true) } label: {
            Text(store.t("Watch as spectator")).frame(maxWidth: .infinity)
        }
        .buttonStyle(.bordered)
        .accessibilityIdentifier("friend-watch-\(invite.username)")
    }

    private enum GroupKind: String {
        case incoming = "Friend requests", friends = "Friends", outgoing = "Sent requests", blocked = "Blocked players"
    }

    @ViewBuilder private func people(_ players: [FriendBook.Player], section: GroupKind) -> some View {
        if !players.isEmpty || section == .friends {
            Section(store.friendText(section.rawValue)) {
                if players.isEmpty { Text(store.friendText("No friends yet.")).foregroundStyle(.secondary) }
                ForEach(players) { player in
                    let name = player.username
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(name).font(.headline)
                            Spacer()
                            if let roomCode {
                                inviteButton(name, roomCode: roomCode)
                            } else if section == .blocked {
                                Button(store.friendText("Unblock")) { Task { await book.update(.unblock, target: name) } }
                                    .accessibilityIdentifier("friend-unblock-\(name)")
                            } else {
                                FriendMenu(store: store, book: book, name: name, isFriend: section == .friends)
                            }
                        }
                        if section == .incoming {
                            HStack {
                                Button(store.t("Accept")) { Task { await book.update(.accept, target: name) } }
                                    .buttonStyle(.borderedProminent)
                                    .accessibilityIdentifier("friend-accept-\(name)")
                                Button(store.t("Decline")) { Task { await book.update(.decline, target: name) } }
                                    .buttonStyle(.bordered)
                                    .accessibilityIdentifier("friend-decline-\(name)")
                            }
                        } else if section == .outgoing {
                            Button(store.friendText("Cancel request")) { Task { await book.update(.cancel, target: name) } }
                                .accessibilityIdentifier("friend-cancel-\(name)")
                        }
                    }
                    .buttonStyle(.borderless)
                }
            }
        }
    }

    private func inviteButton(_ name: String, roomCode: String) -> some View {
        Button {
            Task {
                guard store.snapshot.serverRoom == true, store.snapshot.lobby?.code == roomCode,
                      !store.snapshot.busy, !store.snapshot.reconnecting else { return }
                if await book.update(.invite, target: name, code: roomCode) { invited.insert(name) }
            }
        } label: {
            if invited.contains(name) {
                Label(store.friendText("Invitation sent"), systemImage: "checkmark")
            } else {
                Label(store.friendText("Invite"), systemImage: "paperplane")
            }
        }
        .buttonStyle(.bordered)
        .disabled(invited.contains(name) || store.snapshot.busy || store.snapshot.reconnecting || store.snapshot.lobby?.code != roomCode)
        .accessibilityIdentifier("friend-invite-\(name)")
    }
}

private struct FriendMenu: View {
    let store: GameStore
    let book: FriendBook
    let name: String
    let isFriend: Bool
    @State private var confirming = false
    @State private var block = false

    var body: some View {
        Menu {
            if isFriend {
                Button(store.friendText("Remove friend"), role: .destructive) { block = false; confirming = true }
            }
            Button(store.friendText("Block"), role: .destructive) { block = true; confirming = true }
        } label: {
            Image(systemName: "ellipsis.circle").frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .accessibilityLabel(name)
        .accessibilityIdentifier("friend-options-\(name)")
        .alert(block ? store.friendText("Block {name}?", name: name) : store.friendText("Remove {name} from your friends?", name: name),
               isPresented: $confirming) {
            Button(block ? store.friendText("Block") : store.friendText("Remove friend"), role: .destructive) {
                Task { await book.update(block ? .block : .remove, target: name) }
            }
            Button(store.t("Cancel"), role: .cancel) {}
        }
    }
}

// Only an explicit search sends the complete username. The response never sends a friend request.
private struct FriendSearch: View {
    let store: GameStore
    let book: FriendBook
    @State private var username = ""
    @State private var confirming = false
    @State private var sent = false
    @FocusState private var typing: Bool

    private var target: String { username.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        Section(store.friendText("Add friend")) {
            HStack {
                TextField(store.friendText("Exact username"), text: $username)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                    .keyboardType(.asciiCapable)
                    .focused($typing)
                    .submitLabel(.search)
                    .onSubmit(search)
                    .onChange(of: username) { if !username.isEmpty { sent = false } }
                    .accessibilityIdentifier("friend-username")
                Button(store.friendText("Search"), action: search)
                    .buttonStyle(.bordered)
                    .disabled(!book.validTarget(target) || book.updating)
                    .accessibilityIdentifier("friend-search")
            }
            if !target.isEmpty && !book.validTarget(target) {
                Text(store.friendText("Enter an exact username.")).font(.footnote).foregroundStyle(.secondary)
            }
            if let name = book.match?.username, name.lowercased() == target.lowercased() {
                result(name)
            }
            if sent { Label(store.friendText("Request sent"), systemImage: "checkmark.circle") }
        }
    }

    private func search() {
        guard book.validTarget(target), !book.updating else { return }
        typing = false
        sent = false
        Task { [target] in await book.update(.search, target: target) }
    }

    private func result(_ name: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(name, systemImage: "person.crop.circle").font(.headline)
                .accessibilityIdentifier("friend-result")
            if book.roster?.friends.contains(where: { $0.username == name }) == true {
                Label(store.friendText("Friends"), systemImage: "checkmark")
            } else if book.roster?.outgoing.contains(where: { $0.username == name }) == true {
                Label(store.friendText("Request sent"), systemImage: "checkmark.circle")
            } else if book.roster?.incoming.contains(where: { $0.username == name }) == true {
                Button(store.t("Accept")) { Task { await book.update(.accept, target: name) } }
                    .buttonStyle(.borderedProminent)
            } else {
                Button { confirming = true } label: {
                    Text(store.friendText("Send request"))
                }
                .buttonStyle(.borderedProminent)
                .accessibilityIdentifier("friend-request")
                .alert(store.friendText("Send a friend request to {name}?", name: name), isPresented: $confirming) {
                    Button(store.friendText("Send request")) {
                        Task {
                            guard book.match?.username == name else { return }
                            if await book.update(.request, target: name) {
                                username = ""
                                sent = book.roster?.outgoing.contains(where: { $0.username == name }) == true
                            }
                        }
                    }
                    .accessibilityIdentifier("confirm-friend-request")
                    Button(store.t("Cancel"), role: .cancel) {}
                }
            }
        }
        .padding(.vertical, 4)
    }
}

extension MatchSnapshot {
    var canJoinInvitation: Bool {
        screen == "menu" && game == nil && role == nil && lobby == nil && !busy && !reconnecting
    }
}
