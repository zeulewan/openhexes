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
    let isLive: Bool

    init(isLive: Bool = false) { self.isLive = isLive }

    let style = 5
    var fourAcross = true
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
    var title: String { fourAcross ? "Four across" : "Two columns" }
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

    func close() {
        discardDeadline = nil
        showingDiscard = false
        guard !isLive else { return }
        store?.stopPreview()
        store = nil
    }

    func start() {
        guard !isLive else { return }
        close()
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
    let initialStyle: BoardStyle
    let initialDetails: Bool

    var body: some View {
        Group {
            if let store = session.store {
                PreviewTable(store: store)
                    .id(session.resetID)
            } else {
                PreviewGallery()
            }
        }
        .environment(session)
        .defaultAppStorage(Self.previewPreferences)
        .onAppear {
            Self.previewPreferences.set(initialStyle.rawValue, forKey: "OpenHexes.boardStyle")
            Self.previewPreferences.set(initialDetails, forKey: "OpenHexes.physicalDetails")
        }
        .onDisappear { session.close() }
        .alert("Preview unavailable", isPresented: Binding(get: { session.error != nil }, set: { _ in session.error = nil })) {
            Button("OK") { session.error = nil }
        } message: { Text(session.error ?? "") }
    }
}

private struct PreviewGallery: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(PreviewSession.self) private var session
    @Environment(\.gameTheme) private var theme

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    VStack(alignment: .leading, spacing: 9) {
                        heading("Game situation")
                        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 5), count: 5), spacing: 6) {
                            ForEach(SampleScreen.allCases) { choice($0) }
                        }
                    }
                    options
                    if session.screen == .discard {
                        DiscardTimerSetting().font(.subheadline.bold())
                            .padding(.horizontal, 12).frame(minHeight: 44)
                            .background(theme.color("panel"), in: RoundedRectangle(cornerRadius: 12))
                    }
                    VStack(alignment: .leading, spacing: 10) {
                        heading("Hand First")
                        tile(across: true)
                        tile(across: false)
                    }
                }
                .padding(16)
            }
            .scrollBounceBehavior(.basedOnSize)
            .background(theme.color("background"))
            .foregroundStyle(theme.color("text"))
            .buttonStyle(.plain)
            .navigationTitle("Layout previews")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                Button("Done") { dismiss() }
                    .accessibilityIdentifier("close-layout-previews")
            }
        }
    }

    private func heading(_ title: String) -> some View {
        Text(title).font(.system(.title3, design: theme.heading, weight: .bold))
    }

    private func choice(_ item: SampleScreen) -> some View {
        let selected = session.screen == item
        return Button { session.screen = item } label: {
            VStack(spacing: 4) {
                Image(systemName: item.icon).font(.headline).frame(height: 21)
                Text(item.title).font(.system(size: 12, weight: .semibold, design: .rounded))
                    .lineLimit(1).minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity, minHeight: 58)
            .foregroundStyle(theme.color(selected ? "actionInk" : "text"))
            .background(theme.color(selected ? "action" : "panel"), in: RoundedRectangle(cornerRadius: 11))
        }
        .accessibilityIdentifier("scene-" + item.id)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private var options: some View {
        HStack(spacing: 8) {
            HStack(spacing: 2) {
                ForEach([4, 5], id: \.self) { count in
                    let selected = session.seats == count
                    Button { session.seats = count } label: {
                        Text("\(count) players")
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .foregroundStyle(theme.color(selected ? "actionInk" : "text"))
                            .background(selected ? theme.color("action") : .clear, in: Capsule())
                    }
                    .accessibilityIdentifier("players-\(count)")
                    .accessibilityAddTraits(selected ? .isSelected : [])
                }
            }
            .background(theme.color("panel"), in: Capsule())
            Button { session.awards.toggle() } label: {
                Label("My awards", systemImage: session.awards ? "checkmark.circle.fill" : "trophy")
                    .padding(.horizontal, 12).frame(minHeight: 44)
                    .foregroundStyle(theme.color(session.awards ? "actionInk" : "text"))
                    .background(theme.color(session.awards ? "action" : "panel"), in: Capsule())
            }
            .accessibilityIdentifier("my-awards")
            .accessibilityHint("Hold Longest Road and Largest Army")
            .accessibilityAddTraits(session.awards ? .isSelected : [])
        }
        .font(.system(size: 14, weight: .bold, design: .rounded))
        .lineLimit(1).minimumScaleFactor(0.8)
    }

    private func tile(across: Bool) -> some View {
        Button {
            session.fourAcross = across
            session.start()
        } label: {
            HStack(spacing: 14) {
                layoutIcon(across: across)
                VStack(alignment: .leading, spacing: 5) {
                    Text(across ? "Four across" : "Two columns").font(.headline)
                    Text(across ? "Point-up board" : "Original board")
                        .font(.subheadline).foregroundStyle(theme.color("muted"))
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.forward").font(.subheadline.bold())
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(theme.color("panel"), in: RoundedRectangle(cornerRadius: 16))
        }
        .accessibilityIdentifier(across ? "try-hand-first" : "try-two-columns")
    }

    private func layoutIcon(across: Bool) -> some View {
        let shades = ["ee8470", "78b7df", "e8b254", "86b489"]
        return VStack(spacing: 5) {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 2), count: across ? 4 : 2), spacing: 2) {
                ForEach(shades, id: \.self) { value in
                    RoundedRectangle(cornerRadius: 3).fill(Color(hex: value)).frame(height: across ? 14 : 9)
                }
            }
            Image(systemName: "hexagon.fill").resizable().scaledToFit()
                .rotationEffect(.degrees(across ? 0 : 30)).foregroundStyle(theme.color("shore"))
                .padding(3).frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(theme.color("seaDeep"), in: RoundedRectangle(cornerRadius: 6))
        }
        .frame(width: 86, height: 78).accessibilityHidden(true)
    }
}

struct HandAppearance: View {
    let classic: Bool
    @Binding var physicalDetails: Bool
    @Binding var fourAcross: Bool

    var body: some View {
        if classic {
            Toggle(isOn: $physicalDetails) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Skeuomorphic mode")
                    Text("Illustrated cards and 3D dice").font(.footnote).foregroundStyle(.secondary)
                }
            }.accessibilityIdentifier("skeuomorphic-mode")
        }
        Picker("Table layout", selection: $fourAcross) {
            Text("Four across").tag(true)
            Text("Two columns").tag(false)
        }
        .accessibilityIdentifier("hand-first-layout")
    }
}

struct WoodenDice: View {
    @Environment(\.gameTheme) private var theme
    let side: CGFloat
    var body: some View {
        HStack(spacing: side * 0.18) {
            PreviewDie(face: 5, side: side, tinted: false, rolling: false)
                .rotationEffect(.degrees(theme.skeuomorphic ? -6 : 0))
                .anchorPreference(key: PreviewDiceAnchors.self, value: .bounds) { [.startIvory: $0] }
            PreviewDie(face: 3, side: side, tinted: true, rolling: false)
                .rotationEffect(.degrees(theme.skeuomorphic ? 5 : 0))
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
                PreviewFooterDice(game: game, store: store)
                    .frame(width: 77)
                if game.pendingDiscard > 0 {
                    if !session.showingDiscard { PreviewDiscardClock() }
                } else if game.timerSeconds > 0 || game.heldMs != nil || game.deadline != nil {
                    MatchCountdown(game: game, label: store.t(game.autoRoll ? "Auto-roll" : "Turn timer"), audible: false)
                }
            }
            Button { session.close() } label: {
                Label(session.title, systemImage: "square.grid.2x2.fill")
                    .frame(maxWidth: .infinity, minHeight: 44).contentShape(Rectangle())
            }.accessibilityLabel("All layouts, " + session.title).accessibilityIdentifier("preview-all")
            Button { session.fourAcross.toggle() } label: {
                Image(systemName: "arrow.left.arrow.right").frame(width: 44, height: 44).contentShape(Rectangle())
            }.accessibilityLabel(session.fourAcross ? "Try two columns" : "Try four across").accessibilityIdentifier(sheet ? "sheet-next" : "preview-next")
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
