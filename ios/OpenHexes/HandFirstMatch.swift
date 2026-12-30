#if OPENHEXES_PREVIEWS
import SwiftUI

struct HandFirstMatch: View {
    let live: Game
    let store: GameStore
    let softEdges: Bool
    let landscape: Bool
    let size: CGSize
    let openSettings: () -> Void
    let openCosts: () -> Void
    @State private var session = PreviewSession()

    var body: some View {
        MatchView(game: store.beforeToss ?? live, store: store, softEdges: softEdges,
                  landscape: landscape, expandedSidebar: landscape && size.width >= 790 && size.height >= 500,
                  compactPortrait: !landscape && size.height < 700,
                  openSettings: openSettings, openCosts: openCosts)
            .previewDiceFlight(store: store)
            .environment(session)
            .onAppear { store.handFirstActive = true }
            .onDisappear { store.handFirstActive = false }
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
            Label(store.t("Show last 3 moves"), systemImage: "text.alignleft")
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
#endif
