import SwiftUI

@MainActor @Observable
final class AccountStore {
    static let shared = AccountStore()

    struct Profile: Decodable {
        struct Result: Decodable {
            let score: Int
            let won: Bool
        }

        let username: String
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
    private(set) var maps = DeviceMaps.read()
    private(set) var mapMessage: String?
    private(set) var syncingMaps = false
    private(set) var busy = false
    var message: String?
    var flag = UserDefaults.standard.string(forKey: "OpenHexes.flag")
    var color = UserDefaults.standard.string(forKey: "OpenHexes.color") ?? "#e53935"
    private let remembered = "OpenHexes.account"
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

    private final class NoRedirects: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }

    func restore() async {
        guard !busy, profile == nil, UserDefaults.standard.string(forKey: remembered) != nil else { return }
        await submit("me")
    }

    func record(_ json: String) {
        guard profile != nil,
              let result = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any] else { return }
        Task { await submit("result", result) }
    }

    func save(flag: String, color: String) {
        self.flag = flag
        self.color = color
        if profile != nil {
            Task { await submit("art", ["flag": flag, "color": color]) }
        } else {
            UserDefaults.standard.set(flag, forKey: "OpenHexes.flag")
            UserDefaults.standard.set(color, forKey: "OpenHexes.color")
        }
    }

    private func restoreGuest() {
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
        let owner = profile?.username
        syncingMaps = true
        defer { syncingMaps = false }
        do {
            guard let owner else {
                guard let map else { return true }
                var next = maps.filter { $0.name != map.name }
                if !remove { next.insert(map, at: 0) }
                try DeviceMaps.write(next)
                maps = next
                return true
            }
            var operation = request(map == nil ? "maps" : remove ? "delete-map" : "save-map")
            operation.httpBody = try JSONEncoder().encode(MapRequest(username: owner, map: remove ? nil : map, name: remove ? map?.name : nil))
            let (bytes, response) = try await session.data(for: operation)
            guard profile?.username == owner else { return false }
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
            if owner == profile?.username && !Task.isCancelled { mapMessage = unavailable }
            return false
        }
    }

    func submit(_ path: String, _ data: [String: Any] = [:]) async {
        guard !busy else { return }
        busy = true
        message = nil
        defer { busy = false }
        var request = request(path)
        var body = data
        if path == "art" || path == "result" { body["username"] = profile?.username }
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        do {
            let (bytes, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
                let reason = (try? JSONDecoder().decode([String: String].self, from: bytes))?["error"]
                if reason == "expired" { restoreGuest() }
                message = [
                    "format": "Use 3–24 letters, digits, underscores or hyphens and a password of 10–128 characters.",
                    "login": "Incorrect username or password.", "taken": "That username is taken.",
                    "expired": "Please sign in again.", "slow": "Too many requests. Try again in a minute."
                ][reason ?? ""] ?? unavailable
                return
            }
            if path == "logout" {
                restoreGuest()
                return
            }
            let updated = try JSONDecoder().decode(Profile.self, from: bytes)
            if updated.username != profile?.username {
                maps = []
                mapMessage = nil
            }
            profile = updated
            UserDefaults.standard.set(updated.username, forKey: remembered)
            if path == "login" || path == "me" || path == "register" {
                if let flag, path == "register" {
                    busy = false
                    await submit("art", ["flag": flag, "color": color])
                } else {
                    flag = updated.flag
                    color = updated.color ?? "#e53935"
                }
            }
        } catch { message = unavailable }
    }
}

struct AccountPanel: View {
    let store: GameStore
    @State private var account = AccountStore.shared
    @State private var username = ""
    @State private var password = ""
    @State private var registering = false
    @State private var editing = false

    var body: some View {
        Form {
            Section {
                Button { editing = true } label: {
                    HStack {
                        PlayerBanner(flag: account.flag, palette: store.catalog.flagPalette, color: Color(hex: account.color), height: 50)
                        Text(store.t("Edit flag"))
                        Spacer()
                        Image(systemName: "paintbrush")
                    }
                }
                .accessibilityIdentifier("edit-flag")
            }
            if let profile = account.profile {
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
            } else {
                Section {
                    TextField(store.t("Username"), text: $username)
                        .textInputAutocapitalization(.never).autocorrectionDisabled().textContentType(.username)
                        .accessibilityIdentifier("account-username")
                    SecureField(store.t("Password"), text: $password)
                        .textContentType(registering ? .newPassword : .password)
                        .accessibilityIdentifier("account-password")
                    if registering {
                        Text(store.t("Use 3–24 letters, digits, underscores or hyphens and a password of 10–128 characters."))
                            .font(.footnote)
                        Text(store.t("No email or password recovery. Keep your password safe.")).font(.footnote.bold())
                    }
                    Button(store.t(registering ? "Create account" : "Sign in")) {
                        Task {
                            await account.submit(registering ? "register" : "login", ["username": username, "password": password])
                            password = ""
                        }
                    }
                    .disabled(username.isEmpty || password.isEmpty)
                    .accessibilityIdentifier("account-submit")
                    Button(store.t(registering ? "Sign in" : "Create account")) { registering.toggle(); account.message = nil }
                        .accessibilityIdentifier("account-mode")
                }
            }
            if account.busy { ProgressView() }
            if let message = account.message { Text(store.t(message)).foregroundStyle(.secondary) }
        }
        .disabled(account.busy)
        .navigationTitle(store.t("Account"))
        .sheet(isPresented: $editing) {
            NativeFlagEditor(store: store, flag: account.flag, color: account.color) { flag, color in
                account.save(flag: flag, color: color)
                editing = false
            }
        }
    }
}
