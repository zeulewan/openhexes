import SwiftUI

final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

@MainActor @Observable
final class AccountStore {
    static let shared = AccountStore()
    static let passwordLength = 8...128
    static let formatHint = "Use 3–24 letters, digits, underscores or hyphens and a password of 8–128 characters."
    static let signupHint = "Use 3–16 letters, digits, underscores or hyphens and a password of 8–128 characters."

    static func validUsername(_ name: String, registering: Bool) -> Bool {
        let length = registering ? 3...16 : 3...24
        return length.contains(name.utf8.count) && name.wholeMatch(of: #/[A-Za-z0-9_-]+/#) != nil
    }

    struct Profile: Decodable {
        struct Result: Decodable {
            let score: Int
            let won: Bool
        }

        let username: String
        let generation: String?
        var storageKey: String {
            guard let generation, !generation.isEmpty else { return username }
            return username + "." + generation
        }
        let games: Int
        let wins: Int
        let best: Int
        let average: Double?
        let gained: Int?
        let knights: Int?
        let road: Int?
        let recent: [Result]?
        let flag: String?
        let color: String?
    }

    private(set) var profile: Profile?
    private(set) var friends: FriendBook?
    private(set) var maps = DeviceMaps.read()
    private(set) var mapMessage: String?
    private(set) var syncingMaps = false
    private(set) var busy = false
    var message: String?
    var flag = UserDefaults.standard.string(forKey: "OpenHexes.flag")
    var color = UserDefaults.standard.string(forKey: "OpenHexes.color") ?? "#e53935"
    private let remembered = "OpenHexes.account"
    @ObservationIgnored private var sending = false
    @ObservationIgnored private var retry: Task<Void, Never>?
    @ObservationIgnored private var retryDelay = 2
    private let unavailable = "Accounts are unavailable. You can still play as a guest."
    private let endpoint: URL = {
        #if DEBUG && targetEnvironment(simulator)
        if let port = ProcessInfo.processInfo.environment["OPENHEXES_DEV_PORT"].flatMap(UInt16.init) {
            return URL(string: "http://127.0.0.1:\(port)/api/account/")!
        }
        #endif
        return URL(string: "https://openhexes.com/api/account/")!
    }()
    private let session = URLSession(configuration: .default, delegate: NoRedirects(), delegateQueue: nil)

    func restore() async {
        guard !busy, profile == nil, UserDefaults.standard.string(forKey: remembered) != nil else { return }
        await submit("me")
    }

    func record(_ json: String) {
        enqueue(.result(json))
    }

    func save(flag: String, color: String) {
        self.flag = flag
        self.color = color
        if profile != nil {
            enqueue(.art(flag, color))
        } else {
            UserDefaults.standard.set(flag, forKey: "OpenHexes.flag")
            UserDefaults.standard.set(color, forKey: "OpenHexes.color")
        }
    }

    // Persist only the latest flag and unacknowledged game results. The server
    // deduplicates by match ID if a response gets lost after the write.
    private enum Write: Codable, Equatable {
        case art(String, String)
        case result(String)

        var isArt: Bool {
            if case .art = self { return true }
            return false
        }

        var fields: [String: Any]? {
            switch self {
            case let .art(flag, color): return ["flag": flag, "color": color]
            case let .result(json): return try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any]
            }
        }
    }

    private func pending(_ owner: String) -> [Write] {
        guard let data = UserDefaults.standard.data(forKey: "OpenHexes.pending." + owner) else { return [] }
        return (try? JSONDecoder().decode([Write].self, from: data)) ?? []
    }

    private func persist(_ writes: [Write], owner: String) {
        let key = "OpenHexes.pending." + owner
        if writes.isEmpty {
            UserDefaults.standard.removeObject(forKey: key)
        } else if let data = try? JSONEncoder().encode(writes) {
            UserDefaults.standard.set(data, forKey: key)
        }
    }

    private func enqueue(_ write: Write) {
        guard let owner = profile?.storageKey else { return }
        var writes = pending(owner)
        if write.isArt { writes.removeAll(where: \.isArt) }
        if !writes.contains(write) { writes.append(write) }
        persist(writes, owner: owner)
        Task { await flush() }
    }

    private func flush() async {
        guard !sending else { return }
        sending = true
        defer { sending = false }
        retry?.cancel()
        retry = nil
        while let account = profile, let write = pending(account.storageKey).first {
            let owner = account.storageKey
            if var fields = write.fields {
                fields["username"] = account.username
                fields["generation"] = account.generation ?? ""
                var operation = request(write.isArt ? "art" : "result")
                do {
                    operation.httpBody = try JSONSerialization.data(withJSONObject: fields)
                    let (bytes, response) = try await session.data(for: operation)
                    guard profile?.storageKey == owner else { continue }
                    switch (response as? HTTPURLResponse)?.statusCode {
                    case 200:
                        let updated = try JSONDecoder().decode(Profile.self, from: bytes)
                        guard updated.storageKey == owner else { throw URLError(.badServerResponse) }
                        profile = updated
                        if message == unavailable { message = nil }
                    case 401:
                        restoreGuest()
                        message = "Please sign in again."
                        return
                    case 400, 413:
                        message = unavailable
                    default: throw URLError(.badServerResponse)
                    }
                } catch {
                    guard profile?.storageKey == owner else { continue }
                    message = unavailable
                    let wait = retryDelay
                    retryDelay = min(wait * 2, 60)
                    retry = Task {
                        do { try await Task.sleep(for: .seconds(wait)) } catch { return }
                        retry = nil // The next flush cancels outstanding timers, including this task if retained.
                        await flush()
                    }
                    return
                }
            }
            retryDelay = 2
            persist(pending(owner).filter { $0 != write }, owner: owner)
        }
    }

    private func restoreGuest() {
        retry?.cancel()
        retry = nil
        retryDelay = 2
        friends?.signOut()
        friends = nil
        profile = nil
        maps = DeviceMaps.read()
        mapMessage = nil
        UserDefaults.standard.removeObject(forKey: remembered)
        flag = UserDefaults.standard.string(forKey: "OpenHexes.flag")
        color = UserDefaults.standard.string(forKey: "OpenHexes.color") ?? "#e53935"
    }

    private func request(_ path: String) -> URLRequest {
        var request = URLRequest(url: endpoint.appendingPathComponent(path), cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 12)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("1", forHTTPHeaderField: "X-OpenHexes")
        return request
    }

    @discardableResult
    func updateMaps(_ map: CustomMap? = nil, remove: Bool = false) async -> Bool {
        guard !syncingMaps else { return false }
        mapMessage = nil
        let owner = profile?.storageKey
        syncingMaps = true
        defer { syncingMaps = false }
        do {
            guard let account = profile else {
                guard let map else { return true }
                var next = maps.filter { $0.name != map.name }
                if !remove { next.insert(map, at: 0) }
                try DeviceMaps.write(next)
                maps = next
                return true
            }
            var operation = request(map == nil ? "maps" : remove ? "delete-map" : "save-map")
            operation.httpBody = try JSONEncoder().encode(MapRequest(username: account.username, generation: account.generation ?? "",
                                                                    map: remove ? nil : map, name: remove ? map?.name : nil))
            let (bytes, response) = try await session.data(for: operation)
            guard profile?.storageKey == owner else { return false }
            guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
                let reason = (try? JSONDecoder().decode([String: String].self, from: bytes))?["error"]
                if reason == "expired" { restoreGuest() }
                mapMessage = ["mapLimit": "Your library is full. Delete a map before saving another.", "map": "Invalid map",
                              "expired": "Please sign in again.", "slow": "Too many requests. Try again in a minute."][reason ?? ""] ?? unavailable
                return false
            }
            maps = try JSONDecoder().decode(MapResponse.self, from: bytes).maps
            return true
        } catch {
            if owner == profile?.storageKey && !Task.isCancelled { mapMessage = unavailable }
            return false
        }
    }

    func submit(_ path: String, _ data: [String: Any] = [:]) async {
        guard !busy else { return }
        let owner = profile?.storageKey
        busy = true
        message = nil
        defer { busy = false }
        var request = request(path)
        request.httpBody = try? JSONSerialization.data(withJSONObject: data)
        do {
            let (bytes, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
                let reason = (try? JSONDecoder().decode([String: String].self, from: bytes))?["error"]
                if reason == "expired" { restoreGuest() }
                message = [
                    "format": path == "register" ? Self.signupHint : Self.formatHint,
                    "login": "Incorrect username or password.", "taken": "That username is taken.",
                    "expired": "Please sign in again.", "slow": "Too many requests. Try again in a minute."
                ][reason ?? ""] ?? unavailable
                return
            }
            if path == "delete", let owner {
                guard try JSONDecoder().decode([String: Bool].self, from: bytes)["deleted"] == true else {
                    throw URLError(.badServerResponse)
                }
                persist([], owner: owner)
                restoreGuest()
                message = "Account deleted."
                return
            }
            if path == "logout" {
                restoreGuest()
                return
            }
            let updated = try JSONDecoder().decode(Profile.self, from: bytes)
            if updated.storageKey != profile?.storageKey {
                friends?.signOut()
                friends = FriendBook(username: updated.username, generation: updated.generation) { [weak self] body in
                    guard let self, let owner = self.friends, !self.busy else { throw CancellationError() }
                    var operation = self.request("friends")
                    operation.httpBody = body
                    let (bytes, response) = try await self.session.data(for: operation)
                    guard owner === self.friends else { throw CancellationError() }
                    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
                    if status == 401 {
                        self.restoreGuest()
                        self.message = "Please sign in again."
                    }
                    return (bytes, status)
                }
                maps = []
                mapMessage = nil
            }
            profile = updated
            UserDefaults.standard.set(updated.username, forKey: remembered)
            if path == "login" || path == "me" || path == "register" {
                if case let .art(savedFlag, savedColor) = pending(updated.storageKey).first(where: \.isArt) {
                    flag = savedFlag
                    color = savedColor
                } else if let flag, path == "register" {
                    enqueue(.art(flag, color))
                } else {
                    flag = updated.flag
                    color = updated.color ?? "#e53935"
                }
                Task { await flush() }
            }
        } catch { message = unavailable }
    }
}

// SecureField replaces the entire password on the first keystroke after refocus.
// Keep native masking and AutoFill, applying edits to only the requested range.
private struct AccountPasswordField: UIViewRepresentable {
    let placeholder: String
    @Binding var password: String
    let registering: Bool
    let revealed: Bool

    func makeUIView(context: Context) -> UITextField {
        let field = UITextField()
        field.isSecureTextEntry = true
        field.autocapitalizationType = .none
        field.autocorrectionType = .no
        field.spellCheckingType = .no
        field.smartDashesType = .no
        field.smartQuotesType = .no
        field.font = .preferredFont(forTextStyle: .body)
        field.adjustsFontForContentSizeCategory = true
        field.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        field.delegate = context.coordinator
        field.addTarget(context.coordinator, action: #selector(Coordinator.edited), for: .editingChanged)
        return field
    }

    func updateUIView(_ field: UITextField, context: Context) {
        field.placeholder = placeholder
        field.accessibilityLabel = placeholder
        field.textContentType = registering ? .newPassword : .password
        field.isEnabled = context.environment.isEnabled
        if field.isSecureTextEntry == revealed {
            // Toggling masking can move the caret or clear UIKit's editing buffer.
            let selection = field.selectedTextRange.map {
                (field.offset(from: field.beginningOfDocument, to: $0.start),
                 field.offset(from: field.beginningOfDocument, to: $0.end))
            }
            field.isSecureTextEntry = !revealed
            field.text = password
            if let selection,
               let start = field.position(from: field.beginningOfDocument, offset: selection.0),
               let end = field.position(from: field.beginningOfDocument, offset: selection.1) {
                field.selectedTextRange = field.textRange(from: start, to: end)
            }
        } else if field.text != password {
            field.text = password
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator(password: $password) }

    final class Coordinator: NSObject, UITextFieldDelegate {
        @Binding private var password: String

        init(password: Binding<String>) { _password = password }

        @objc func edited(_ field: UITextField) { password = field.text ?? "" }

        func textField(_ field: UITextField, shouldChangeCharactersIn range: NSRange, replacementString replacement: String) -> Bool {
            guard let text = field.text, !text.isEmpty, let edit = Range(range, in: text) else { return true }
            field.text = text.replacingCharacters(in: edit, with: replacement)
            if let cursor = field.position(from: field.beginningOfDocument, offset: range.location + replacement.utf16.count) {
                field.selectedTextRange = field.textRange(from: cursor, to: cursor)
            }
            field.sendActions(for: .editingChanged)
            return false
        }
    }
}

private struct PasswordRow: View {
    let store: GameStore
    @Binding var password: String
    let registering: Bool
    let identifier: String
    @State private var revealed = false
    @Environment(\.scenePhase) private var phase
    @Environment(\.isEnabled) private var enabled

    var body: some View {
        HStack(spacing: 4) {
            AccountPasswordField(placeholder: store.t("Password"), password: $password, registering: registering, revealed: revealed)
                .accessibilityIdentifier(identifier)
            Button { revealed.toggle() } label: {
                Image(systemName: revealed ? "eye.slash" : "eye")
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.borderless)
            .accessibilityLabel(store.t(revealed ? "Hide password" : "Show password"))
            .accessibilityIdentifier(identifier + "-toggle")
        }
        .onChange(of: registering) { revealed = false }
        .onChange(of: phase) { if phase != .active { revealed = false } }
        .onChange(of: enabled) { if !enabled { revealed = false } }
        .onChange(of: password.isEmpty) { if password.isEmpty { revealed = false } }
        .onDisappear { revealed = false }
    }
}

struct AccountPanel: View {
    let store: GameStore
    let join: (FriendBook.Invitation, Bool) -> Void
    @State private var account = AccountStore.shared
    @State private var username = ""
    @State private var password = ""
    @State private var registering = false
    @State private var editing = false
    @State private var confirmingDeletion = false
    @State private var deletionPassword = ""

    var body: some View {
        Form {
            if let profile = account.profile {
                Section {
                    Button { editing = true } label: {
                        HStack {
                            PlayerBanner(flag: account.flag, palette: store.catalog.flagPalette, color: Color(hex: store.castleColor(account.color)), height: 50)
                            Text(store.t("Edit flag"))
                            Spacer()
                            Image(systemName: "paintbrush")
                        }
                    }
                    .accessibilityIdentifier("edit-flag")
                    if let book = account.friends {
                        NavigationLink {
                            FriendsPanel(store: store, book: book, join: join)
                        } label: {
                            Label(store.friendText("Friends"), systemImage: "person.2.fill")
                        }
                        .badge(book.pending)
                        .accessibilityIdentifier("account-friends")
                        .task(id: profile.storageKey) { await book.update(.count) }
                    }
                }
                Section(profile.username) {
                    LabeledContent(store.t("Games played"), value: profile.games.formatted())
                    LabeledContent(store.t("Wins"), value: profile.wins.formatted())
                    LabeledContent(store.t("Best score"), value: profile.best.formatted())
                    if profile.games > 0, let recent = profile.recent {
                        DisclosureGroup(store.t("Personal statistics")) {
                            let rate = Double(profile.wins) / Double(profile.games)
                            LabeledContent(store.t("Win rate"), value: rate.formatted(.percent.precision(.fractionLength(0))))
                            LabeledContent(store.t("Average score"), value: (profile.average ?? 0).formatted(.number.precision(.fractionLength(1))))
                            LabeledContent(store.t("Longest road at game end"), value: (profile.road ?? 0).formatted())
                            LabeledContent(store.t("Resources collected"), value: (profile.gained ?? 0).formatted())
                            LabeledContent(store.t("Knights played"), value: (profile.knights ?? 0).formatted())
                            VStack(alignment: .leading, spacing: 8) {
                                Text(store.t("Recent scores · newest first")).font(.footnote)
                                LazyVGrid(columns: [GridItem(.adaptive(minimum: 44))]) {
                                    ForEach(Array(recent.enumerated()), id: \.offset) { _, item in
                                        Text((item.won ? "★ " : "") + item.score.formatted())
                                            .font(.footnote.bold()).monospacedDigit().padding(5)
                                            .background(item.won ? Color.yellow.opacity(0.35) : Color.secondary.opacity(0.12),
                                                        in: RoundedRectangle(cornerRadius: 6))
                                    }
                                }
                            }
                        }
                    }
                }
                Button(store.t("Sign out")) { Task { await account.submit("logout") } }
                deletionSection(profile)
            } else {
                Section {
                    TextField(store.t("Username"), text: $username)
                        .textInputAutocapitalization(.never).autocorrectionDisabled().textContentType(.username)
                        .accessibilityIdentifier("account-username")
                    PasswordRow(store: store, password: $password, registering: registering, identifier: "account-password")
                    if registering {
                        Text(store.t(AccountStore.signupHint))
                            .font(.footnote)
                            .foregroundStyle(account.message == AccountStore.signupHint ? Color.red : Color.secondary)
                        Text(store.t("No email or password recovery. Keep your password safe.")).font(.footnote.bold())
                    }
                    Button(store.t(registering ? "Create account" : "Sign in")) {
                        if !AccountStore.validUsername(username, registering: registering) ||
                            (registering && !AccountStore.passwordLength.contains(password.utf16.count)) {
                            account.message = registering ? AccountStore.signupHint : AccountStore.formatHint
                            return
                        }
                        Task {
                            await account.submit(registering ? "register" : "login", ["username": username, "password": password])
                        }
                    }
                    .disabled(username.isEmpty || password.isEmpty)
                    .accessibilityIdentifier("account-submit")
                    Button(store.t(registering ? "Sign in" : "Create account")) { registering.toggle(); account.message = nil }
                        .accessibilityIdentifier("account-mode")
                }
            }
            if account.busy { ProgressView() }
            if let message = account.message, !registering || message != AccountStore.signupHint {
                Text(store.t(message)).foregroundStyle(.secondary)
            }
        }
        .disabled(account.busy)
        .navigationTitle(store.t("Account"))
        .onChange(of: account.profile?.storageKey) { clearFields() }
        .onDisappear { clearFields() }
        .sheet(isPresented: $editing) {
            NativeFlagEditor(store: store, flag: account.flag, color: account.color) { flag, color in
                account.save(flag: flag, color: color)
                editing = false
            }
        }
    }

    private func clearFields() {
        confirmingDeletion = false
        deletionPassword = ""
        username = ""
        password = ""
        registering = false
    }

    private func deletionSection(_ profile: AccountStore.Profile) -> some View {
        Section {
            DisclosureGroup(store.t("Delete account")) {
                Text(store.t("This permanently deletes your account, flag, saved maps and game statistics, and signs you out on every device."))
                    .font(.footnote)
                PasswordRow(store: store, password: $deletionPassword, registering: false, identifier: "delete-account-password")
                Button(store.t("Delete account"), role: .destructive) { confirmingDeletion = true }
                    .disabled(!AccountStore.passwordLength.contains(deletionPassword.utf16.count))
                    .accessibilityIdentifier("delete-account")
            }
        }
        .alert(store.t("Delete the account for {name}?", ["name": profile.username]), isPresented: $confirmingDeletion) {
            Button(store.t("Cancel"), role: .cancel) { deletionPassword = "" }
            Button(store.t("Delete account"), role: .destructive) {
                let password = deletionPassword
                deletionPassword = ""
                Task {
                    guard account.profile?.storageKey == profile.storageKey else { return }
                    await account.submit("delete", ["username": profile.username, "generation": profile.generation ?? "",
                                                    "password": password, "confirm": true])
                }
            }
            .accessibilityIdentifier("confirm-delete-account")
        } message: {
            Text(store.t("This permanently deletes your account, flag, saved maps and game statistics, and signs you out on every device."))
        }
    }
}
