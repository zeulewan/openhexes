#if OPENHEXES_PREVIEWS
import SwiftUI

struct TurnVibrationSetting: View {
    let store: GameStore
    @AppStorage("OpenHexes.turnVibration", store: .standard) private var enabled = true

    var body: some View {
        Toggle(isOn: $enabled) {
            Label(store.t("Vibrate on my turn"), systemImage: "iphone.radiowaves.left.and.right")
        }.accessibilityIdentifier("turn-vibration")
    }
}

/// Respond to a new turn once. A reconnect, a trade reply, or closing a sheet
/// during that same turn must not trigger a second alert.
struct ForegroundTurnCue: ViewModifier {
    let game: Game
    let store: GameStore
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage("OpenHexes.turnVibration", store: .standard) private var enabled = true
    @State private var pulse = 0
    @State private var last: Turn?

    private struct Turn: Equatable {
        let number: Int
        let seat: Int
    }

    private var current: Turn? {
        guard game.current == game.seat, game.acting, !game.paused,
              !store.snapshot.reconnecting, store.snapshot.spectating != true,
              ["roll", "setup", "main"].contains(game.phase) else { return nil }
        return Turn(number: game.turn, seat: game.seat)
    }

    func body(content: Content) -> some View {
        content
            .onChange(of: current, initial: true) { old, new in
                guard let new, new != last else { return }
                last = new
                guard scenePhase == .active, old != new, game.phase == "roll" || game.phase == "setup" else { return }
                if enabled { pulse += 1 }
                UIAccessibility.post(notification: .announcement, argument: store.t("Your turn"))
            }
            .sensoryFeedback(.impact(weight: .medium), trigger: pulse)
    }
}

struct PreviewRecentMoves: View {
    let game: Game
    let expand: () -> Void

    var body: some View {
        Button(action: expand) {
            HStack(spacing: 6) {
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(Array(game.history.suffix(3).enumerated()), id: \.offset) { _, entry in
                        Text(entry).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                Image(systemName: "chevron.right").font(.caption2.bold())
            }
            .font(.system(size: 12, weight: .medium, design: .rounded))
            .padding(.horizontal, 10).padding(.vertical, 4)
            .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
            .foregroundStyle(Color(hex: "422915"))
            .background(Color(hex: "fff0d1").opacity(0.84), in: RoundedRectangle(cornerRadius: 9))
        }
        .accessibilityIdentifier("recent-moves")
        .accessibilityHint("Open the full game log")
        .buttonStyle(.plain)
    }
}
#endif
