#if OPENHEXES_PREVIEWS
import SwiftUI

/// Live matches borrow the presentation and draft only. They never attach
/// preview saves, layout navigation, or a second engine to the real table.
struct HandFirstMatch: View {
    let live: Game
    let store: GameStore
    let softEdges: Bool
    let compact: Bool
    let openSettings: () -> Void
    let openCosts: () -> Void
    @State private var session = PreviewSession(isLive: true)

    var body: some View {
        MatchView(game: store.beforeToss ?? live, store: store, softEdges: softEdges,
                  landscape: false, expandedSidebar: false, compactPortrait: compact,
                  openSettings: openSettings, openCosts: openCosts)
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
    @AppStorage("OpenHexes.recentLog") private var enabled = false

    var body: some View {
        Toggle(isOn: $enabled) {
            Label("Show last 3 moves", systemImage: "text.alignleft")
        }
        .accessibilityIdentifier("recent-log-toggle")
    }
}

struct HandFirstFooter<Event: View>: View {
    let game: Game
    let store: GameStore
    let players: () -> Void
    @ViewBuilder let event: () -> Event
    @Environment(\.gameTheme) private var theme

    var body: some View {
        HStack(spacing: 10) {
            if game.dice != nil && store.beforeToss == nil {
                DiceRollView(dice: game.dice, rollCount: game.rollCount ?? 0, label: store.t("Roll"), compact: false)
            }
            Spacer(minLength: 0)
            if game.phase != "gameOver" && !game.paused && (game.timerSeconds > 0 || game.heldMs != nil || game.deadline != nil) {
                MatchCountdown(game: game, label: store.t(game.autoRoll ? "Auto-roll" : "Turn timer"), audible: true)
            }
            Spacer(minLength: 0)
            event()
            Button(action: players) {
                Image(systemName: "person.2.fill").frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(store.t("Players"))
            .accessibilityIdentifier("player-details")
        }
        .padding(.leading, 8)
        .frame(height: 44)
        .foregroundStyle(theme.color("text"))
        .background(theme.color("panel").opacity(0.86), in: RoundedRectangle(cornerRadius: 13))
    }
}
#endif
