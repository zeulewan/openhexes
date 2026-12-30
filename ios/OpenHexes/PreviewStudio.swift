#if OPENHEXES_PREVIEWS
import SwiftUI

enum SampleScreen: String, CaseIterable, Identifiable {
    case turn, trade, offer, watch, roll, discard, build, dev, steal, alerts
    var id: String { rawValue }
    var title: String {
        switch self {
        case .turn: "My turn"
        case .trade: "Trade"
        case .offer: "Offer"
        case .watch: "Waiting"
        case .roll: "Roll"
        case .discard: "Discard"
        case .build: "Build"
        case .dev: "Cards"
        case .steal: "Steal"
        case .alerts: "Alert"
        }
    }

    var icon: String {
        switch self {
        case .turn: "hand.tap"
        case .trade: "arrow.left.arrow.right"
        case .offer: "tray.and.arrow.down"
        case .watch: "hourglass"
        case .roll: "dice"
        case .discard: "trash"
        case .build: "hammer"
        case .dev: "rectangle.stack"
        case .steal: "person.2"
        case .alerts: "bell"
        }
    }
}

@MainActor @Observable
final class PreviewSession {
    static let styles = ["Walnut", "Tide", "Ledger", "Night watch", "Hand first", "Workshop",
                         "Harbor", "Scoreboard", "Map room", "Terracotta"]
    static let descriptions = ["Card trays", "Balance trades", "Two steps", "Counteroffers", "Trade from hand",
                               "Give, keep, get", "Choose a player", "Side by side", "Short drawer", "Quick swaps"]
    let isLive: Bool

    init(isLive: Bool = false) { self.isLive = isLive }

    var style = 5
    var seats = 4
    var awards = false
    var deal = PreviewDeal()
    var discardDeadline: Date?
    var showingDiscard = false
    var handFirst: Bool { style == 5 }
    var screen: SampleScreen = .turn
    var store: GameStore?
    var error: String?
    var palette: PreviewPalette { PreviewPalette(style: style) }
    var title: String { String(format: "%02d", style) + "  " + Self.styles[style - 1] }
    private(set) var resetID = UUID()

    func pick(_ item: Terrain, in game: Game) {
        deal.prepare(game)
        if let trade = game.trade {
            let response = trade.response(from: game.seat)
            guard trade.from != game.seat && response != .accept && response != .counter else { return }
            deal.editing = true
        }
        withAnimation(.snappy(duration: 0.22)) { deal.addFromHand(item, game) }
    }

    func step(_ amount: Int) {
        style = (style - 1 + amount + Self.styles.count) % Self.styles.count + 1
    }

    func close() {
        discardDeadline = nil
        showingDiscard = false
        guard !isLive else { return }
        store?.stopPreview()
        store = nil
    }

    func start(_ number: Int) {
        guard !isLive else { return }
        close()
        style = number
        deal = PreviewDeal()
        let key = screen.id + (seats == 5 ? "5" : "") + (awards ? "Awards" : "")
        guard let url = Bundle.main.url(forResource: "PreviewMatches", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let samples = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let sample = samples[key],
              let save = try? JSONSerialization.data(withJSONObject: sample) else {
            error = "Could not open the sample match."
            return
        }
        let next = GameStore(previewSave: String(decoding: save, as: UTF8.self))
        next.resume()
        guard next.snapshot.game != nil else {
            error = next.error ?? "The sample match did not load."
            next.stopPreview()
            return
        }
        resetID = UUID()
        store = next
    }
}

struct PreviewStudio: View {
    // Keep sample preferences for this gallery separate from the player's game.
    private static let previewPreferences = UserDefaults(suiteName: "com.openhexes.layout-previews")!
    @State private var session = PreviewSession()

    var body: some View {
        Group {
            if let store = session.store {
                PreviewTable(store: store)
                    .previewDiceFlight(store: store)
                    .id(session.resetID)
            } else {
                PreviewGallery()
            }
        }
        .environment(session)
        .defaultAppStorage(Self.previewPreferences)
        .onDisappear { session.close() }
        .alert("Preview unavailable", isPresented: Binding(get: { session.error != nil }, set: { _ in session.error = nil })) {
            Button("OK") { session.error = nil }
        } message: { Text(session.error ?? "") }
    }
}

private struct PreviewGallery: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(PreviewSession.self) private var session
    private let ink = Color(hex: "382313")
    private let honey = Color(hex: "fde7b6")

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
                OpenHexesMark(color: ink)
                Text("Layouts").font(.system(size: 29, weight: .black, design: .serif))
                Spacer()
                Button("Done") { dismiss() }
                    .font(.subheadline.bold())
                    .foregroundStyle(honey)
                    .padding(.horizontal, 17).frame(minHeight: 44)
                    .background(ink, in: Capsule())
                    .accessibilityIdentifier("close-layout-previews")
            }
            .padding(.horizontal, 16)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 5), count: 5), spacing: 5) {
                ForEach(SampleScreen.allCases) { item in
                    Button { session.screen = item } label: {
                        VStack(spacing: 3) {
                            Group {
                                if item == .roll { WoodenDice(side: 16) } else { Image(systemName: item.icon) }
                            }.frame(height: 19)
                            Text(item.title).font(.system(size: 12, weight: .semibold, design: .rounded))
                                .lineLimit(1).minimumScaleFactor(11.0 / 12)
                        }
                        .frame(maxWidth: .infinity, minHeight: 47)
                        .foregroundStyle(session.screen == item ? honey : ink)
                        .background(session.screen == item ? ink : .white.opacity(0.73), in: RoundedRectangle(cornerRadius: 11))
                    }
                    .accessibilityIdentifier("scene-" + item.id)
                    .accessibilityAddTraits(session.screen == item ? .isSelected : [])
                }
            }
            .padding(.horizontal, 12)
            options
            if session.screen == .discard {
                DiscardTimerSetting().font(.subheadline.bold())
                    .padding(.horizontal, 12).frame(minHeight: 44)
                    .background(.white.opacity(0.72), in: RoundedRectangle(cornerRadius: 12))
                    .padding(.horizontal, 14)
            }
            Button { session.start(5) } label: {
                HStack(spacing: 10) {
                    Image(systemName: "rectangle.stack.fill").rotationEffect(.degrees(-12))
                    Text("Try Hand first").font(.system(.headline, design: .serif, weight: .bold))
                    Spacer()
                    Text(session.screen.title).font(.subheadline.weight(.medium))
                    Image(systemName: "chevron.right").font(.caption.bold())
                }
                .foregroundStyle(honey).padding(.horizontal, 16).frame(minHeight: 48)
                .background(ink, in: RoundedRectangle(cornerRadius: 14))
            }
            .accessibilityIdentifier("try-hand-first")
            .padding(.horizontal, 14)
            ScrollView {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 148, maximum: 232), spacing: 12)], spacing: 12) {
                    ForEach(1...10, id: \.self) { number in tile(number) }
                }
                .padding(.horizontal, 14).padding(.bottom, 10)
            }
        }
        .padding(.top, 8)
        .foregroundStyle(ink)
        .buttonStyle(.plain)
        .background {
            GeometryReader { proxy in
                if let wood = ThemeArt.asset("home-wood-table.webp") {
                    Image(uiImage: wood).resizable().scaledToFill().frame(width: proxy.size.width, height: proxy.size.height)
                        .clipped().overlay(honey.opacity(0.57))
                } else { honey }
            }.ignoresSafeArea()
        }
        .preferredColorScheme(.light)
    }

    private var options: some View {
        HStack(spacing: 6) {
            HStack(spacing: 0) {
                ForEach([4, 5], id: \.self) { count in
                    Button { session.seats = count } label: {
                        Text("\(count) players")
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .background(session.seats == count ? ink : .clear, in: Capsule())
                            .foregroundStyle(session.seats == count ? honey : ink)
                    }
                    .accessibilityIdentifier("players-\(count)")
                    .accessibilityAddTraits(session.seats == count ? .isSelected : [])
                }
            }
            .background(.white.opacity(0.66), in: Capsule())
            Button { session.awards.toggle() } label: {
                Label("My awards", systemImage: session.awards ? "checkmark.circle.fill" : "trophy")
                    .padding(.horizontal, 12).frame(minHeight: 44)
                    .background(session.awards ? ink : .white.opacity(0.66), in: Capsule())
                    .foregroundStyle(session.awards ? honey : ink)
            }
            .accessibilityIdentifier("my-awards")
            .accessibilityHint("Hold Longest Road and Largest Army")
            .accessibilityAddTraits(session.awards ? .isSelected : [])
        }
        .font(.system(size: 14, weight: .bold, design: .rounded))
        .lineLimit(1).minimumScaleFactor(0.8)
        .padding(.horizontal, 14)
    }

    private func tile(_ number: Int) -> some View {
        let palette = PreviewPalette(style: number)
        let art = ["wood", "wheat", "brick", "ore", "sheep"]
        return Button {
            session.start(number)
        } label: {
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Text(String(format: "%02d", number)).font(.system(.caption, design: .monospaced).weight(.bold))
                    Spacer()
                    ZStack {
                        ForEach(0...2, id: \.self) { index in
                            let face = art[(number + index) % art.count]
                            if let image = ThemeArt.asset("themes/tabletop/cards/" + face + ".webp") {
                                Image(uiImage: image).resizable().scaledToFit().frame(height: 45)
                                    .rotationEffect(.degrees(Double(index - 1) * 13))
                                    .offset(x: CGFloat(index - 1) * 19, y: index == 1 ? -4 : 0)
                                    .shadow(color: .black.opacity(0.22), radius: 2, y: 2)
                            }
                        }
                    }.frame(width: 83, height: 57)
                }
                .padding(.horizontal, 12)
                .padding(.top, 4)
                .frame(maxWidth: .infinity).background(palette.background)
                Text(PreviewSession.styles[number - 1])
                    .font(.system(.headline, design: .serif, weight: .bold)).padding(.horizontal, 11)
                Text(PreviewSession.descriptions[number - 1]).font(.caption.weight(.medium))
                    .padding(.horizontal, 11).padding(.bottom, 10)
            }
            .lineLimit(1).minimumScaleFactor(0.75).foregroundStyle(palette.ink)
            .background(palette.surface, in: RoundedRectangle(cornerRadius: 15))
            .clipShape(RoundedRectangle(cornerRadius: 15))
            .overlay(RoundedRectangle(cornerRadius: 15).strokeBorder(ink.opacity(0.14)))
        }
        .accessibilityIdentifier("design-\(number)")
    }
}

struct WoodenDice: View {
    let side: CGFloat
    var body: some View {
        HStack(spacing: side * 0.18) {
            PreviewDie(face: 5, side: side, tinted: false, rolling: false)
                .rotationEffect(.degrees(-6))
                .anchorPreference(key: PreviewDiceAnchors.self, value: .bounds) { [.startIvory: $0] }
            PreviewDie(face: 3, side: side, tinted: true, rolling: false)
                .rotationEffect(.degrees(5))
                .anchorPreference(key: PreviewDiceAnchors.self, value: .bounds) { [.startRed: $0] }
        }
        .accessibilityHidden(true)
    }
}

struct PreviewBar: View {
    var sheet = false
    @Environment(PreviewSession.self) private var session
    var body: some View {
        HStack(spacing: 2) {
            if !sheet, let store = session.store, let game = store.beforeToss ?? store.snapshot.game {
                if game.dice != nil || store.beforeToss != nil {
                    PreviewFooterDice(game: game, store: store)
                        .frame(width: 77)
                }
                if game.pendingDiscard > 0 {
                    if !session.showingDiscard { PreviewDiscardClock() }
                } else if game.timerSeconds > 0 || game.heldMs != nil || game.deadline != nil {
                    MatchCountdown(game: game, label: store.t(game.autoRoll ? "Auto-roll" : "Turn timer"), audible: false)
                }
            }
            Button { session.step(-1) } label: {
                Image(systemName: "chevron.left").frame(width: 44, height: 44).contentShape(Rectangle())
            }.accessibilityLabel("Previous layout").accessibilityIdentifier("preview-prev")
            Button { session.close() } label: {
                Label(session.title, systemImage: "square.grid.2x2.fill")
                    .frame(maxWidth: .infinity, minHeight: 44).contentShape(Rectangle())
            }.accessibilityLabel("All layouts, " + session.title).accessibilityIdentifier("preview-all")
            Button { session.step(1) } label: {
                Image(systemName: "chevron.right").frame(width: 44, height: 44).contentShape(Rectangle())
            }.accessibilityLabel("Next layout").accessibilityIdentifier(sheet ? "sheet-next" : "preview-next")
        }
        .font(.subheadline.weight(.semibold))
        .lineLimit(1).minimumScaleFactor(0.76)
        .foregroundStyle(session.palette.ink)
        .padding(.horizontal, 5)
        .background(session.palette.surface)
        .buttonStyle(.plain)
    }
}
#endif
