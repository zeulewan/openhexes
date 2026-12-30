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
    let store: GameStore
    var wide = false
    @State private var expanded = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .caption2) private var rowHeight: CGFloat = 14

    private var lines: [[Game.LogPart]] {
        game.historyParts ?? game.history.map { [Game.LogPart(text: $0, seat: nil)] }
    }

    private func line(_ parts: [Game.LogPart]) -> AttributedString {
        var text = AttributedString()
        for part in parts {
            var span = AttributedString(part.text)
            if let id = part.seat, let player = game.players.first(where: { $0.id == id }) {
                span.foregroundColor = Color(hex: player.color)
                span.inlinePresentationIntent = .stronglyEmphasized
            }
            text += span
        }
        return text
    }

    private func toggle() {
        withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.2)) {
            expanded.toggle()
            if !expanded { store.historyRequest = 0 }
        }
    }

    var body: some View {
        let entries = lines
        let row = min(18, rowHeight)
        let rows: CGFloat = expanded ? (wide ? 7 : 8) : 4
        HStack(spacing: 2) {
            ScrollView(.vertical) {
                LazyVStack(alignment: .leading, spacing: 0) {
                    ForEach(entries.indices, id: \.self) { index in
                        Text(line(entries[index]))
                            .lineLimit(expanded ? nil : 1)
                            .frame(maxWidth: .infinity, minHeight: row, alignment: .leading)
                    }
                }
                .contentShape(Rectangle())
                .onTapGesture(perform: toggle)
            }
            .defaultScrollAnchor(.bottom)
            .frame(height: row * rows)
            .accessibilityIdentifier("recent-log-feed")
            Button(action: toggle) {
                Image(systemName: expanded ? "chevron.up" : "chevron.down")
                    .font(.caption.bold())
                    .frame(width: 38, height: row * rows)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(store.t("Game log"))
            .accessibilityIdentifier("recent-moves")
        }
        .padding(.leading, 9).padding(.vertical, 4)
        .font(.system(.caption2, design: .rounded, weight: .medium))
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .foregroundStyle(Color(hex: "422915"))
        .background(Color(hex: "fff0d1").opacity(0.84), in: RoundedRectangle(cornerRadius: 9))
        .onChange(of: store.historyRequest, initial: true) { _, request in
            if request > 0 { expanded = true }
        }
    }
}
#endif
