#if OPENHEXES_PREVIEWS
import SwiftUI

struct HandFirstMatch: View {
    let live: Game
    let store: GameStore
    let softEdges: Bool
    let compact: Bool
    let openSettings: () -> Void
    let openCosts: () -> Void
    @State private var session = PreviewSession()

    var body: some View {
        MatchView(game: store.beforeToss ?? live, store: store, softEdges: softEdges,
                  landscape: false, expandedSidebar: false, compactPortrait: compact,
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

struct HandFirstFooter<Event: View>: View {
    let game: Game
    let store: GameStore
    let showingDiscard: Bool
    let players: () -> Void
    @ViewBuilder let event: () -> Event
    @Environment(\.gameTheme) private var theme

    private var prompting: Bool {
        (game.phase == "roll" || game.phase == "setup") && game.acting && game.current == game.seat &&
        !game.paused && !store.snapshot.reconnecting && store.snapshot.spectating != true && store.beforeToss == nil
    }

    var body: some View {
        GeometryReader { bounds in
            // Reserve equal space for both wings even if one is empty. The
            // clock must not follow the width of the turn prompt or dice.
            let width = bounds.size.width
            let wing = max(90, (width - (width < 340 ? 100 : 122)) / 2)
            HStack(spacing: 0) {
                HStack(spacing: 0) { leading }
                    .padding(.leading, 8)
                    .frame(width: wing, alignment: .leading)
                ZStack {
                    if !game.paused && game.hasDiscardCountdown {
                        // The player still choosing cards has a clock in the
                        // discard panel. Everyone else can follow it here.
                        if !showingDiscard {
                            DiscardCountdown(game: game, label: store.t("Discard timer"))
                                .dynamicTypeSize(...(width < 340 ? DynamicTypeSize.large : .xxLarge))
                        }
                    } else if game.phase != "gameOver" && !game.paused && (game.timerSeconds > 0 || game.heldMs != nil || game.deadline != nil) {
                        MatchCountdown(game: game, label: store.t(game.autoRoll ? "Auto-roll" : "Turn timer"), audible: true)
                            .dynamicTypeSize(...(width < 340 ? DynamicTypeSize.large : .xxLarge))
                    }
                }
                .frame(minWidth: 0, maxWidth: .infinity)
                HStack(spacing: 2) {
                    event()
                    Button(action: players) {
                        Image(systemName: "person.2.fill").frame(width: 44, height: 44).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(store.t("Players"))
                    .accessibilityIdentifier("player-details")
                }
                .frame(width: wing, alignment: .trailing)
            }
            .frame(width: width, height: 44)
        }
        .frame(height: 44)
        .foregroundStyle(theme.color("text"))
        .background(theme.color("panel").opacity(0.86), in: RoundedRectangle(cornerRadius: 13))
    }

    @ViewBuilder private var leading: some View {
        if prompting {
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
        } else if game.dice != nil || store.beforeToss != nil {
            PreviewFooterDice(game: game, store: store)
        }
    }
}
#endif
