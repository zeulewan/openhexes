import CryptoKit
import Foundation
import JavaScriptCore
import Observation

struct Option: Codable, Identifiable {
    let id: String
    let name: String
    var desc: String?
}

struct Catalog: Decodable {
    struct ColorMode: Decodable, Identifiable {
        let id: String
        let name: String
        let colors: [String]
    }

    var colorModes: [ColorMode] = []
    var languages: [Option] = []
    var timerOptions: [Int] = []
    var discardTimerOptions: [Int] = []
    var maps: [Option] = []
    var presets: [Option] = []
    var modes: [Option] = []
    var costs: [String: [String: Int]] = [:]
    var flagPalette: [String] = []
    var resourceSprites: [String: [[String?]]] = [:]
}

struct MatchSnapshot: Decodable {
    var screen = "menu"
    var busy = false
    var reconnecting = false
    var awaitingMove: Bool?
    var role: String?
    var lobby: Lobby?
    var hostSetup: GameOptions?
    var localSave = false
    var savedHost: String?
    var savedGuest: String?
    var savedRoom: String?
    var serverRoom: Bool?
    var discardTimerSupported = false
    var spectating: Bool?
    var savedSpectator: Bool?
    var spectators: [String]?
    var allowSpectators: Bool?
    var game: Game?

    var canAdjustDiscardTimer: Bool {
        let owner = role == "host" || (role == nil && serverRoom != true)
        return owner && !reconnecting && spectating != true && (game?.discardTimerSupported ?? discardTimerSupported)
    }

    var awaitingRoomReply: Bool { reconnecting || awaitingMove == true }

    var connectionStatus: String {
        serverRoom == true ? "Reconnecting to the room…" : "No connection to the host: reconnecting..."
    }
}

struct Lobby: Decodable {
    struct Row: Decodable {
        let label: String
        let value: String
    }
    struct Member: Decodable {
        let name: String
        let color: String?
    }

    let code: String
    let capacity: Int
    let host: Member
    let players: [Member]
    let rows: [Row]?
    let guestLimit: Int?
}

struct HomePreview: Decodable {
    let board: Game.Board
    let roads: [Int: Int]
    let buildings: [Int: Game.Piece]
}

struct Game: Decodable {
    struct Board: Decodable, Equatable {
        struct Tile: Decodable, Equatable, Identifiable {
            let id: Int
            let x: Double
            let y: Double
            let res: String?
            let num: Int?
        }

        struct Vertex: Decodable, Equatable {
            let x: Double
            let y: Double
        }

        struct Edge: Decodable, Equatable {
            let a: Int
            let b: Int
            let hexes: [Int]
            let seas: [Int]?
        }

        struct Port: Decodable, Equatable {
            let edge: Int
            let type: String
            let ratio: Int
            let x: Double
            let y: Double
        }

        struct Bounds: Decodable, Equatable {
            let minX: Double
            let maxX: Double
            let minY: Double
            let maxY: Double
        }

        struct Landing: Decodable, Equatable {
            let offset, width, reach: Double
        }

        struct Coast: Decodable, Equatable {
            let shape: String
            let x: Double
            let y: Double
            let width: Double
            let height: Double
            let tabletopScale: Double?
            let landing: Landing?
        }

        let coast: Coast?
        let tiles: [Tile]
        let sea: [Tile]?
        let pirate: Int?
        let vertices: [Vertex]
        let edges: [Edge]
        let ports: [Port]
        let bounds: Bounds
        let robber: Int
        let robberHidden: Bool?
    }

    struct FinalScore: Decodable {
        let settlements: Int
        let cities: Int
        let victoryCards: Int
        let islandPoints: Int?
        let largestArmy: Bool
        let longestRoad: Bool
        let stolen: Int
        let gained: Int
    }

    struct Player: Decodable, Identifiable {
        let id: Int
        let name: String
        let identityHidden: Bool?
        let color: String
        let flag: String?
        let hasRoofFlag: Bool?
        let kind: String
        let retired: Bool
        let points: Int
        let finalScore: FinalScore?
        let cards: Int
        let developmentCards: Int?
        let knights: Int?
        let roadLength: Int?
        let connected: Bool?
    }

    struct Piece: Decodable, Equatable {
        let owner: Int
        let type: String
    }

    struct HiddenPiece: Decodable, Equatable {
        let vid: Int?
        let eid: Int?
        let type: String?
    }

    struct Trade: Decodable {
        enum Response: String, Decodable { case accept, reject, counter }

        struct Counter: Decodable {
            let id: Int
            let give: [String: Int]
            let get: [String: Int]
        }

        let id: Int
        let from: Int
        let to: [Int]
        let give: [String: Int]
        let get: [String: Int]
        private let responses: [String: Response?]
        private let counters: [String: Counter]?

        var openEnded: Bool { !give.values.contains { $0 > 0 } || !get.values.contains { $0 > 0 } }
        func response(from seat: Int) -> Response? { responses[String(seat)] ?? nil }
        func counter(from seat: Int) -> Counter? { counters?[String(seat)] }
    }

    struct Vote: Decodable {
        let seat: Int?
        let name: String
        let voters: [Int]
    }

    struct Card: Decodable {
        let turn: Int?
        let type: String
        let face: String
        let name: String
        let detail: String
        let unavailable: String?
    }

    struct RoundEvent: Decodable {
        let icon: String
        let name: String
        let detail: String
    }

    let seat: Int
    let acting: Bool
    let main: Bool
    let hotseat: Bool
    let board: Board
    let choices: [String: [Int]]
    let hand: [String: Int]
    let buildings: [String: Piece]
    let roads: [String: Int]
    let seafaring: Bool
    let noRobber: Bool
    let handLimit: Int?
    let robberGrace: Int?
    let ships: [String: Int]
    let roadsLeft: Int?
    let settlementsLeft: Int?
    let citiesLeft: Int?
    let shipsLeft: Int
    let shipMoves: [String: [Int]]
    let goldPlayer: Int?
    let goldCount: Int
    let freeRoads: Int
    let winningRoad: [Int]
    let roadHolder: Int
    let armyHolder: Int?
    let deckRemaining: Int?
    let placedBuilding: Int?
    let blind: [HiddenPiece]?
    let phase: String
    let current: Int
    let round: Int
    let turn: Int
    let actions: Int
    let dice: [Int]?
    let rollCount: Int?
    let finalRolls: [Int]?
    let winner: Int?
    let pendingDiscard: Int
    let discarding: [Int]
    let trade: Trade?
    let canBankTrade: Bool
    let bankPassSeats: [Int]
    let resourceStock: Int
    let sound: String?
    let event: RoundEvent?
    let pendingKnight: Bool
    let exactBank: Bool
    let bank: [String: Int]
    let ratios: [String: Int]
    let canBuy: Bool
    let dev: [Card]
    let playable: [String]
    let devPlayed: Bool?
    let players: [Player]
    let timerSeconds: Int
    let discardTimerSeconds: Int
    let discardDeadline: Double?
    let discardHeldMs: Double?
    let discardTimerSupported: Bool
    let deadline: Double?
    let heldMs: Double?
    let paused: Bool
    let autoRoll: Bool
    let vote: Vote?
    struct LogPart: Decodable {
        let text: String
        let seat: Int?
    }
    let historyParts: [[LogPart]]?
    let history: [String]

    var localRollPrompt: Bool { phase == "roll" && current == seat && acting }
}

struct GameOptions: Codable, Equatable {
    var name = "Player 1"
    var flag: String?
    var color: String?
    var humans = 1
    var bots = 3
    var capacity = 2
    var code = ""
    var shape = "auto"
    var resolved: Bool? = true
    var inherited: Bool?
    var size: Int? = 24
    var resources: String? = "balanced"
    var numbers: String? = "balanced"
    var gold: Int?
    var deck: String?
    var startBonus: Int?
    var preset = "classic"
    var placements = 2
    var timer = 0
    // Missing in inherited rooms from before discard clocks. Keep nil
    // absent on the wire so opening a legacy setup never opts it in.
    var discardTimer: Int? = 20
    var randomStart = true
    var target: Int?
    var seed: Int? = Int.random(in: 1...2_147_483_647)
    var modes: Set<String> = []
    var chaosEvery = 3
    var chaosWhat = "both"
    var custom: CustomMap?
}

@MainActor @Observable
final class GameStore {
    var historyRequest = 0
    // This is presentation state. Move validation always uses the live snapshot.
    var connectionDelayed = false
    private(set) var snapshot = MatchSnapshot()
    private(set) var catalog = Catalog()
    private(set) var homePreview: HomePreview?
    private(set) var language: String
    private(set) var translationRevision = 0
    private(set) var colorMode = "standard"
    var error: String?
    var notice: String?

    @ObservationIgnored private let context = JSContext()!
    @ObservationIgnored private lazy var network = PeerTransport()
    @ObservationIgnored private lazy var rooms = RoomTransport()
    private let preferences: UserDefaults?
    @ObservationIgnored private var timers: [Int: (timer: Timer, callback: JSValue)] = [:]
    @ObservationIgnored private var nextTimer = 0

    convenience init() {
        self.init(sample: nil)
    }

    #if OPENHEXES_PREVIEWS
    // Keep all table surfaces on the same snapshot until both dice have landed.
    // This is display state only. The engine stays authoritative throughout.
    private var pendingToss: (game: Game, onWood: Bool)?
    var beforeToss: Game? { pendingToss?.game }
    var tossingOnWood: Bool { pendingToss?.onWood == true }
    var isSampleMatch: Bool { preferences == nil }

    var handFirstActive = false {
        didSet { if !handFirstActive && !isSampleMatch { pendingToss = nil } }
    }

    @ObservationIgnored var tossSurfaceActive = false {
        didSet { if !tossSurfaceActive { pendingToss = nil } }
    }
    @ObservationIgnored private var restoringRoom = false

    private func updateToss(_ next: MatchSnapshot) {
        // A foreground sync may deliver buffered moves before the authoritative
        // snapshot. A normal pending move, by contrast, can be our own roll.
        defer { if next.awaitingMove != true { restoringRoom = false } }
        guard tossSurfaceActive, handFirstActive || isSampleMatch, !restoringRoom,
              !next.reconnecting, !snapshot.reconnecting,
              let prior = snapshot.game, let game = next.game, !game.paused else {
            pendingToss = nil
            return
        }
        guard game.rollCount != prior.rollCount else { return }
        // Room resyncs carry the previous numbers but no new dice effect.
        guard game.sound == "dice", game.turn == prior.turn,
              game.rollCount == (prior.rollCount ?? 0) + 1,
              let dice = game.dice, dice.count == 2, dice.allSatisfy({ (1...6).contains($0) }) else {
            pendingToss = nil
            return
        }
        // A seven can immediately move control to a different person for
        // discards. Capture who rolled before applying any of those effects.
        pendingToss = (prior, prior.localRollPrompt && snapshot.spectating != true)
    }

    func revealToss(_ roll: Int?) {
        if snapshot.game?.rollCount == roll { pendingToss = nil }
    }

    convenience init(previewSave: String) {
        self.init(sample: previewSave)
    }

    func stopPreview() {
        guard preferences == nil else { return }
        for entry in timers.values { entry.timer.invalidate() }
        timers.removeAll()
    }
    #endif

    private init(sample: String?) {
        preferences = sample == nil ? .standard : nil
        language = preferences?.string(forKey: "OpenHexes.katanittes.lang") ?? "en"
        context.exceptionHandler = { [weak self] _, error in
            MainActor.assumeIsolated {
                self?.error = "OpenHexes engine • " + (error?.toString() ?? "Unknown error")
            }
        }

        bind("nativePublish", { [weak self] (json: String) in
            guard let self else { return }
            do {
                let next = try JSONDecoder().decode(MatchSnapshot.self, from: Data(json.utf8))
                if preferences != nil, let game = next.game { GameAudio.shared.feedback(game, previous: snapshot.game) }
                #if OPENHEXES_PREVIEWS
                updateToss(next)
                #endif
                snapshot = next
            } catch {
                self.error = error.localizedDescription
                #if DEBUG
                print("OpenHexes snapshot error:", error, json.prefix(1500))
                #endif
            }
        } as @convention(block) (String) -> Void)
        bind("nativeNotice", { [weak self] (text: String, kind: String) in
            if self?.preferences != nil, kind == "ready" { GameAudio.shared.turn() }
            if kind == "error" { self?.error = text } else { self?.notice = text }
        } as @convention(block) (String, String) -> Void)
        if let preferences {
            bind("nativeGet", { (key: String) -> String? in
                preferences.string(forKey: "OpenHexes." + key)
            } as @convention(block) (String) -> String?)
            bind("nativeSet", { (key: String, value: String) in
                preferences.set(value, forKey: "OpenHexes." + key)
            } as @convention(block) (String, String) -> Void)
            bind("nativeRemove", { (key: String) in
                preferences.removeObject(forKey: "OpenHexes." + key)
            } as @convention(block) (String) -> Void)
            bindNetworking()
        } else if let sample {
            // Each gallery session owns its own volatile JS storage. Never
            // attach transport, account result or alert bridges to a sample.
            var values = ["katanittes.save.v1": sample, "katanittes.lang": language]
            bind("nativeGet", { (key: String) -> String? in values[key] } as @convention(block) (String) -> String?)
            bind("nativeSet", { (key: String, value: String) in values[key] = value } as @convention(block) (String, String) -> Void)
            bind("nativeRemove", { (key: String) in values[key] = nil } as @convention(block) (String) -> Void)
        }
        bind("nativeUUID", { UUID().uuidString.lowercased() } as @convention(block) () -> String)
        bind("nativeProfileDigest", { (text: String) in
            Data(SHA256.hash(data: Data(text.utf8))).base64EncodedString()
        } as @convention(block) (String) -> String)
        bind("nativeTimer", { [weak self] (callback: JSValue, delay: Double, repeats: Bool) -> Int in
            self?.schedule(callback, delay: delay, repeats: repeats) ?? 0
        } as @convention(block) (JSValue, Double, Bool) -> Int)
        bind("nativeClear", { [weak self] (id: Int) in
            self?.timers.removeValue(forKey: id)?.timer.invalidate()
        } as @convention(block) (Int) -> Void)
        context.evaluateScript("""
        const localStorage = {
          getItem: key => nativeGet(key) ?? null,
          setItem: (key, value) => nativeSet(key, String(value)),
          removeItem: key => nativeRemove(key)
        };
        const crypto = {
          randomUUID: () => nativeUUID(),
          getRandomValues: bytes => {
            for (let i = 0; i < bytes.length; i += 16) {
              const hex = nativeUUID().replace(/-/g, '');
              for (let j = 0; j < 16 && i + j < bytes.length; j++) bytes[i+j] = parseInt(hex.slice(2*j, 2*j+2), 16);
            }
            return bytes;
          }
        };
        const setTimeout = (fn, ms = 0) => nativeTimer(fn, ms, false);
        const setInterval = (fn, ms = 0) => nativeTimer(fn, ms, true);
        const clearTimeout = id => { if (id != null) nativeClear(id); };
        const clearInterval = clearTimeout;
        const structuredClone = value => JSON.parse(JSON.stringify(value));
        const console = { warn: () => {} };
        """)

        guard let url = Bundle.main.url(forResource: "GameRuntime", withExtension: "js"),
              let script = try? String(contentsOf: url, encoding: .utf8) else {
            error = "The OpenHexes game engine is missing."
            return
        }
        context.evaluateScript(script, withSourceURL: url)
        let initial = preferences?.string(forKey: "OpenHexes.colorVision")
            ?? (preferences?.bool(forKey: "OpenHexes.colorblind") == true ? "deutan" : "standard")
        colorMode = call("start", [initial])?.toString() ?? "standard"
        loadCatalog()
        if !catalog.languages.contains(where: { $0.id == language }) { language = "en" }
        if let json = call("homePreview")?.toString() {
            homePreview = try? JSONDecoder().decode(HomePreview.self, from: Data(json.utf8))
        }
    }

    private func loadCatalog() {
        if let json = call("catalog")?.toString(),
           let value = try? JSONDecoder().decode(Catalog.self, from: Data(json.utf8)) {
            catalog = value
        }
    }

    private func bindNetworking() {
        bind("nativeRoomOpen", { [weak self] (key: String, code: String) in
            self?.rooms.open(key, code: code) ?? false
        } as @convention(block) (String, String) -> Bool)
        bind("nativeRoomSend", { [weak self] (key: String, text: String) in
            self?.rooms.send(key, text: text)
        } as @convention(block) (String, String) -> Void)
        bind("nativeRoomClose", { [weak self] (key: String) in
            self?.rooms.close(key)
        } as @convention(block) (String) -> Void)
        rooms.onEvent = { [weak self] key, event, message, code in
            self?.call("socketEvent", [key, event, message, code])
        }
        bind("nativeResult", { (json: String) in
            AccountStore.shared.record(json)
        } as @convention(block) (String) -> Void)
        bind("nativeRequestRelay", { (callback: JSValue) in
            Task { @MainActor in
                let json = await PeerTransport.requestRelay()
                _ = callback.call(withArguments: [json])
            }
        } as @convention(block) (JSValue) -> Void)
        bind("nativeConfigureRelay", { [weak self] (json: String) in
            self?.network.configureRelay(json)
        } as @convention(block) (String) -> Void)
        bind("nativeOpenPeer", { [weak self] (key: String, id: String) in
            self?.network.open(key: key, id: id)
        } as @convention(block) (String, String) -> Void)
        bind("nativeClosePeer", { [weak self] (key: String) in
            self?.network.close(peer: key)
        } as @convention(block) (String) -> Void)
        bind("nativeConnectPeer", { [weak self] (key: String, connection: String, remote: String) in
            self?.network.connect(peer: key, connection: connection, remote: remote)
        } as @convention(block) (String, String, String) -> Void)
        bind("nativeCloseConnection", { [weak self] (key: String) in
            self?.network.close(connection: key)
        } as @convention(block) (String) -> Void)
        bind("nativeSend", { [weak self] (key: String, json: String) in
            self?.network.send(connection: key, json: json)
        } as @convention(block) (String, String) -> Void)

        network.onPeer = { [weak self] key, event, payload in
            let json = Self.json(payload)
            self?.call("peer", [key, event, json])
        }
        network.onConnection = { [weak self] key, event, json in
            self?.call("connection", [key, event, json])
        }
    }

    private func bind(_ name: String, _ block: Any) {
        context.setObject(block, forKeyedSubscript: name as NSString)
    }

    private func schedule(_ callback: JSValue, delay: Double, repeats: Bool) -> Int {
        nextTimer += 1
        let id = nextTimer
        let interval = max(0.001, delay.isFinite ? delay / 1000 : 0.001)
        let timer = Timer(timeInterval: interval, repeats: repeats) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self, let callback = self.timers[id]?.callback else { return }
                if !repeats { self.timers.removeValue(forKey: id) }
                callback.call(withArguments: [])
            }
        }
        timers[id] = (timer, callback)
        RunLoop.main.add(timer, forMode: .common)
        return id
    }

    @discardableResult
    private func call(_ method: String, _ args: [Any] = []) -> JSValue? {
        context.objectForKeyedSubscript("gameRuntime")?.invokeMethod(method, withArguments: args)
    }

    private static func json(_ value: Any) -> String {
        guard let bytes = try? JSONSerialization.data(withJSONObject: value, options: .fragmentsAllowed) else { return "null" }
        return String(decoding: bytes, as: UTF8.self)
    }

    private func encode(_ options: GameOptions) -> String {
        var options = options
        if preferences != nil {
            options.flag = AccountStore.shared.flag
            options.color = AccountStore.shared.color
        }
        guard let data = try? JSONEncoder().encode(options) else { return "{}" }
        return String(decoding: data, as: UTF8.self)
    }

    func t(_ text: String, _ values: [String: Any] = [:]) -> String {
        _ = language
        _ = translationRevision
        return call("translate", [text, values])?.toString() ?? text
    }

    func theme(_ style: BoardStyle, custom: ImportedTheme?, dark: Bool, physicalDetails: Bool = true) -> GameTheme {
        let json = call("theme", [style.themeID, custom?.source ?? "", dark ? "dark" : "light"])?.toString()
        var theme = json.flatMap { try? JSONDecoder().decode(GameTheme.self, from: Data($0.utf8)) } ?? .classic
        theme.dark = dark
        theme.custom = custom != nil
        theme.physicalDetails = style == .tabletop && physicalDetails
        theme.adaptiveColors = colorMode != "standard"
        return theme
    }

    func setColorMode(_ id: String) {
        guard id != colorMode, catalog.colorModes.contains(where: { $0.id == id }) else { return }
        colorMode = id
        preferences?.set(id, forKey: "OpenHexes.colorVision")
        call("setColorMode", [id])
    }

    func setAccountName(_ username: String?) {
        guard preferences != nil else { return }
        call("setAccountName", [username ?? ""])
    }

    func setTurnAlerts(_ token: String) {
        guard preferences != nil else { return }
        #if DEBUG || targetEnvironment(simulator)
        let sandbox = true
        #else
        let sandbox = false
        #endif
        call("setTurnAlerts", [token, sandbox])
    }

    func returnFromAlert(_ code: String) {
        guard snapshot.screen == "menu", !snapshot.busy, snapshot.game == nil, snapshot.savedRoom == code else { return }
        call("room", ["returnAlert", Self.json(["code": code])])
    }

    func foreground() {
        #if OPENHEXES_PREVIEWS
        restoringRoom = snapshot.serverRoom == true && snapshot.game != nil
        #endif
        call("foreground")
        #if OPENHEXES_PREVIEWS
        if snapshot.awaitingMove != true { restoringRoom = false }
        #endif
    }

    func castleColor(_ hex: String) -> String {
        guard colorMode != "standard" else { return hex }
        return call("castleColor", [hex])?.toString() ?? hex
    }

    func translationPhrases() -> [String] {
        call("devicePhrases")?.toArray() as? [String] ?? []
    }

    func applyTranslations(_ lines: [String], for id: String) -> Bool {
        guard language == id, call("applyTranslations", [id, lines])?.toBool() == true else { return false }
        translationRevision += 1
        loadCatalog()
        return true
    }

    func setLanguage(_ id: String) {
        guard id != language, catalog.languages.contains(where: { $0.id == id }) else { return }
        language = id
        call("language", [id])
        loadCatalog()
    }

    func preview(_ options: GameOptions, online: Bool) -> SetupPreview? {
        guard let json = call("preview", [encode(options), online])?.toString() else { return nil }
        return try? JSONDecoder().decode(SetupPreview.self, from: Data(json.utf8))
    }

    func applyingPreset(_ id: String, to options: GameOptions) -> GameOptions {
        guard let json = call("applyPreset", [encode(options), id])?.toString(),
              var result = try? JSONDecoder().decode(GameOptions.self, from: Data(json.utf8)) else { return options }
        result.flag = options.flag
        result.color = options.color
        return result
    }

    func start(_ options: GameOptions) { call("startGame", [encode(options)]) }
    func room(_ mode: String, _ options: GameOptions) {
        guard preferences != nil else { return }
        call("room", [mode, encode(options)])
    }
    func updateLobby(_ options: GameOptions) { call("updateLobby", [encode(options)]) }
    func setSpectators(_ allowed: Bool) { call("setSpectators", [allowed]) }
    func setIdentityHidden(_ hidden: Bool, for seat: Int) {
        notice = nil
        call("setIdentityHidden", [seat, hidden])
    }
    func resume() { call("resume") }
    func close() { call("close") }
    func closeRoom() { call("closeRoom") }
    func returnToLobby() { call("returnToLobby") }
    func rematch() { call("rematch") }
    func timer(_ seconds: Int) { call("setTimer", [seconds]) }

    func discardTimer(_ seconds: Int) {
        guard snapshot.canAdjustDiscardTimer, snapshot.awaitingMove != true,
              let game = snapshot.game, game.phase != "gameOver",
              seconds != game.discardTimerSeconds, catalog.discardTimerOptions.contains(seconds) else { return }
        call("setDiscardTimer", [seconds])
    }

    func passBank(_ seat: Int) { call("passBank", [seat]) }
    func setPaused(_ paused: Bool) { call("setPaused", [paused]) }
    func vote(_ choice: String) { call("vote", [choice]) }

    @discardableResult
    func action(_ type: String, _ values: [String: Any] = [:]) -> Bool {
        call("send", [type, Self.json(values)])?.toBool() == true
    }

    func victims(_ tile: Int, pirate: Bool = false) -> [Int] {
        guard let value = call("victimChoices", [tile, pirate])?.toString() else { return [] }
        return (try? JSONDecoder().decode([Int].self, from: Data(value.utf8))) ?? []
    }
}
