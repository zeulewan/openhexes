#if OPENHEXES_PREVIEWS
import SwiftUI

struct HandFirstMatch: View {
    let live: Game
    let store: GameStore
    let softEdges: Bool
    let landscape: Bool
    let size: CGSize
    let openMenu: () -> Void
    @State private var session = PreviewSession()

    var body: some View {
        MatchView(game: store.beforeToss ?? live, store: store, softEdges: softEdges,
                  landscape: landscape, expandedSidebar: landscape && size.width >= 790 && size.height >= 500,
                  compactPortrait: !landscape && size.height < 700,
                  openMenu: openMenu)
            .previewDiceFlight(store: store)
            .modifier(BeginnerHints(live: live, store: store))
            .environment(session)
            .onAppear { store.handFirstActive = true }
            .onDisappear {
                store.handFirstActive = false
                store.historyRequest = 0
            }
            .allowsHitTesting(store.beforeToss == nil)
            .task(id: store.beforeToss == nil ? nil : live.rollCount) {
                guard store.beforeToss != nil else { return }
                do { try await Task.sleep(for: .seconds(4)) } catch { return }
                store.revealToss(live.rollCount)
            }
    }
}

struct RecentMovesSetting: View {
    let store: GameStore
    @AppStorage("OpenHexes.recentLog") private var enabled = false

    var body: some View {
        Toggle(isOn: $enabled) {
            Label(store.t("Show last 4 moves"), systemImage: "text.alignleft")
        }
        .accessibilityIdentifier("recent-log-toggle")
    }
}

struct TurnPrompt: View {
    let store: GameStore
    @Environment(\.gameTheme) private var theme

    var body: some View {
        ViewThatFits(in: .horizontal) {
            Text(store.t("Your turn")).fixedSize()
            Image(systemName: "bell.fill")
        }
        .font(.subheadline.bold())
        .foregroundStyle(theme.color("accentInk"))
        .padding(.horizontal, 8).padding(.vertical, 4)
        .background(theme.color("accent"), in: Capsule())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(store.t("Your turn"))
        .accessibilityIdentifier("your-turn")
    }
}

struct CornerBank: View {
    let game: Game
    let store: GameStore
    @Environment(\.gameTheme) private var theme

    var body: some View {
        HStack(spacing: 2) {
            Image(systemName: "building.columns.fill")
                .font(.system(size: 14, weight: .semibold))
                .accessibilityHidden(true)
            Grid(horizontalSpacing: 1, verticalSpacing: 1) {
                ForEach([0, 2, 4], id: \.self) { start in
                    GridRow {
                        ForEach(Array(Terrain.resources.dropFirst(start).prefix(2))) { item in
                            let count = game.bank[item.id, default: 0]
                            let quantity = !game.exactBank && count == 2 ? "2+" : count.formatted()
                            HStack(spacing: 1) {
                                if let art = ThemeArt.resource(item, theme: theme) {
                                    Image(uiImage: art).resizable().scaledToFit().frame(width: 12, height: 15)
                                }
                                Text(quantity).lineLimit(1).minimumScaleFactor(0.9)
                            }
                            .frame(width: 28, alignment: .leading)
                            .accessibilityElement(children: .ignore)
                            .accessibilityLabel("\(store.t(item.name)) \(quantity)")
                        }
                        if start == 4, let left = game.deckRemaining {
                            HStack(spacing: 1) {
                                DevelopmentArt(face: "back")
                                    .frame(width: 12, height: 17)
                                Text(left.formatted()).fixedSize().lineLimit(1)
                            }
                            .frame(width: 28, alignment: .leading)
                            .accessibilityElement(children: .ignore)
                            .accessibilityLabel("Development cards left")
                            .accessibilityValue(left.formatted())
                            .accessibilityIdentifier("deck-remaining")
                        }
                    }
                }
            }
        }
        .padding(.horizontal, 3).padding(.vertical, 2)
        .background(Color(hex: "fff0cb").opacity(0.96), in: RoundedRectangle(cornerRadius: 8))
        .font(.system(size: 10.5, weight: .bold, design: .rounded).monospacedDigit())
        .foregroundStyle(Color(hex: "342114"))
        .shadow(color: .black.opacity(0.14), radius: 1, y: 1)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(store.t("Bank"))
        .accessibilityIdentifier("match-bank")
        .allowsHitTesting(false)
    }
}

struct BeginnerModeSetting: View {
    static let key = "OpenHexes.beginnerMode"
    @AppStorage(Self.key) private var enabled = false
    let language: String

    private static let labels = [
        "ar": "وضع المبتدئين", "bg": "Режим за начинаещи", "bn": "নতুনদের মোড",
        "cs": "Režim pro začátečníky", "da": "Begyndertilstand", "de": "Einsteigermodus",
        "el": "Λειτουργία αρχαρίων", "es": "Modo principiante", "fi": "Aloittelijatila",
        "fr": "Mode débutant", "he": "מצב מתחילים", "hi": "शुरुआती मोड",
        "hr": "Način za početnike", "hu": "Kezdő mód", "id": "Mode pemula",
        "it": "Modalità principiante", "ja": "初心者モード", "kn": "ಆರಂಭಿಕರ ಮೋಡ್",
        "ko": "초보자 모드", "lt": "Pradedančiojo režimas", "mr": "नवशिक्या मोड",
        "nl": "Beginnersmodus", "no": "Nybegynnermodus", "pl": "Tryb początkującego",
        "pt": "Modo iniciante", "ro": "Mod pentru începători", "ru": "Режим для новичков",
        "sk": "Režim pre začiatočníkov", "sl": "Način za začetnike", "sv": "Nybörjarläge",
        "ta": "தொடக்கநிலை முறை", "te": "ప్రారంభకుల మోడ్", "th": "โหมดผู้เริ่มต้น",
        "tr": "Başlangıç modu", "uk": "Режим для початківців", "vi": "Chế độ người mới",
        "zh": "新手模式", "zh-Hant": "新手模式"
    ]

    var body: some View {
        Toggle(isOn: $enabled) {
            Label(Self.labels[language] ?? "Beginner mode", systemImage: "lightbulb.fill")
        }
        .accessibilityIdentifier("beginner-mode")
    }
}

@MainActor @Observable
private final class BeginnerHelp {
    struct Message: Identifiable {
        let id = UUID()
        let text: String
        let automatic: Bool
    }
    var message: Message?

    func show(_ text: String, automatic: Bool = false) {
        message = Message(text: text, automatic: automatic)
        if UIAccessibility.isVoiceOverRunning {
            UIAccessibility.post(notification: .announcement, argument: text)
        }
    }

    // Only table rules and public events belong here, including during a hotseat handoff.
    static func seven(_ game: Game, _ store: GameStore) -> String {
        if game.round <= (game.robberGrace ?? 0) {
            return store.t("😴 The robber sleeps through the first rounds.")
        }
        let limit = (game.handLimit ?? 7).formatted()
        let discard: String
        let move: String
        switch store.language {
        case "fr":
            discard = "Un 7 ! Au-delà de \(limit) cartes de ressource, défaussez la moitié, arrondie à l’inférieur."
            move = game.seafaring ? "Le lanceur déplace le voleur ou le pirate." : "Le lanceur déplace le voleur."
        case "de":
            discard = "Eine 7! Wer mehr als \(limit) Rohstoffkarten hat, gibt die Hälfte ab, abgerundet."
            move = game.seafaring ? "Wer gewürfelt hat, versetzt Räuber oder Pirat." : "Wer gewürfelt hat, versetzt den Räuber."
        case "es":
            discard = "¡Un 7! Con más de \(limit) recursos, descarta la mitad redondeando hacia abajo."
            move = game.seafaring ? "Quien tiró mueve al ladrón o al pirata." : "Quien tiró mueve al ladrón."
        case "pt":
            discard = "Saiu 7! Com mais de \(limit) recursos, descarte metade, arredondando para baixo."
            move = game.seafaring ? "Quem lançou os dados move o ladrão ou o pirata." : "Quem lançou os dados move o ladrão."
        case "it":
            discard = "È uscito 7! Con più di \(limit) risorse, scartane metà arrotondando per difetto."
            move = game.seafaring ? "Chi ha tirato sposta il brigante o il pirata." : "Chi ha tirato sposta il brigante."
        case "en":
            discard = "A 7! With more than \(limit) resource cards, discard half, rounded down."
            move = game.seafaring ? "The roller moves the robber or pirate." : "The roller moves the robber."
        default:
            discard = store.t("On a 7, anyone over the card limit discards half.") + " (\(limit))"
            move = store.t(game.seafaring ? "Move the robber or pirate." : "Move the robber")
        }
        return discard + " " + (game.noRobber ? store.t("No robber") : move)
    }

    static func tip(_ game: Game, _ store: GameStore) -> String {
        switch game.phase {
        case "discard": return seven(game, store)
        case "robber":
            if !game.pendingKnight { return seven(game, store) }
            return store.t(game.seafaring ? "Move the robber or pirate." : "Move the robber and steal a card.")
        case "gold": return store.t("Choose a resource when gold produces.")
        case "roadBuilding": return store.t(game.seafaring ? "Build up to 2 roads or ships for free." : "Build 2 roads for free.")
        case "setup" where game.placement(selected: nil) == "placeRoad":
            return store.t("The road must start from your new settlement.")
        case "setup", "roll":
            if store.language == "en" { return "When a number rolls, each house beside it earns one resource. A city earns two." }
            return store.t("🎲 Roll the dice: every tile with that number produces for the settlements (1) and cities (2) touching it.")
        default:
            if game.seafaring && game.trade == nil { return store.t("Ships connect islands. The pirate blocks nearby ships.") }
            return store.t("🤝 Trade with the bank (4:1, or better with 3:1 and 2:1 harbors) or with other players.")
        }
    }
}

private struct BeginnerHints: ViewModifier {
    let live: Game
    let store: GameStore
    @AppStorage(BeginnerModeSetting.key) private var enabled = false
    @State private var help = BeginnerHelp()
    @Environment(\.scenePhase) private var scene

    private struct Roll: Equatable {
        let count: Int
        let moving: Bool
    }

    func body(content: Content) -> some View {
        let roll = Roll(count: live.rollCount ?? 0, moving: store.beforeToss != nil)
        let visible = enabled && scene == .active && !live.paused && !store.snapshot.reconnecting
        content
            .environment(enabled ? help : nil)
            .overlay(alignment: .top) {
                if visible, !roll.moving, let message = help.message {
                    Label(message.text, systemImage: "lightbulb.fill")
                        .font(.footnote.weight(.semibold))
                        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
                        .foregroundStyle(Color(hex: "402711"))
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, 12).padding(.vertical, 7)
                        .background(Color(hex: "fff0cb"), in: RoundedRectangle(cornerRadius: 12))
                        .shadow(color: .black.opacity(0.23), radius: 3, y: 2)
                        .frame(maxWidth: 440)
                        .padding(.horizontal, 8)
                        .allowsHitTesting(false)
                        .accessibilityIdentifier(message.automatic ? "beginner-seven" : "beginner-tip")
                        .task(id: message.id) {
                            do { try await Task.sleep(for: .seconds(7)) } catch { return }
                            if help.message?.id == message.id { help.message = nil }
                        }
                }
            }
            .onChange(of: visible) { help.message = nil }
            .onChange(of: roll) { old, new in
                help.message = nil
                // Wait for revealToss, even if discards have already updated the live snapshot.
                let landed = old.moving && old.count == new.count
                let instant = live.sound == "dice" && new.count == old.count + 1
                guard visible, !new.moving, landed || instant,
                      live.dice?.count == 2, live.dice?.reduce(0, +) == 7 else { return }
                help.show(BeginnerHelp.seven(live, store), automatic: true)
            }
    }
}

struct BeginnerHand: ViewModifier {
    let game: Game
    let store: GameStore
    let landscape: Bool
    let blocked: Bool
    @Environment(BeginnerHelp.self) private var help: BeginnerHelp?

    func body(content: Content) -> some View {
        if let help, store.snapshot.spectating != true, game.phase != "gameOver" {
            HStack(spacing: 0) {
                Button {
                    if help.message != nil {
                        help.message = nil
                    } else {
                        help.show(BeginnerHelp.tip(game, store))
                    }
                } label: {
                    Image(systemName: "lightbulb.fill")
                        .font(.system(size: landscape ? 17 : 20, weight: .semibold))
                        .foregroundStyle(Color(hex: "583418"))
                        .frame(width: 33, height: 33)
                        .background(Color(hex: help.message == nil ? "fff0cb" : "ffce62"), in: Circle())
                        .shadow(color: .black.opacity(0.2), radius: 2, y: 1)
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(blocked || store.snapshot.reconnecting || store.beforeToss != nil)
                .accessibilityLabel(store.t(help.message == nil ? "Help" : "Close"))
                .accessibilityIdentifier("beginner-help")
                content
            }
        } else { content }
    }
}
#endif
