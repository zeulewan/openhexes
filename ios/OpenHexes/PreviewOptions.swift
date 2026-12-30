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
    @Environment(PreviewSession.self) private var preview: PreviewSession?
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
                let sample = preview?.screen == .alerts
                guard scenePhase == .active, sample || old != new && (game.phase == "roll" || game.phase == "setup") else { return }
                if enabled { pulse += 1 }
                if !sample { UIAccessibility.post(notification: .announcement, argument: store.t("Your turn")) }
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

struct DiscardTimerSetting: View {
    @AppStorage("OpenHexes.discardClock") private var enabled = true

    var body: some View {
        Toggle(isOn: $enabled) {
            Label("Discard timer · 20s", systemImage: "timer")
        }
        .tint(Color(hex: "285843"))
        .accessibilityIdentifier("discard-timer-toggle")
    }
}

struct PreviewDiscardClock: View {
    @Environment(PreviewSession.self) private var session
    var body: some View {
        if let deadline = session.discardDeadline {
            TimelineView(.periodic(from: .now, by: 1)) { context in
                let seconds = max(0, Int(ceil(deadline.timeIntervalSince(context.date))))
                Label("\(seconds)s", systemImage: "timer")
                    .monospacedDigit().font(.headline.bold())
                    .padding(.horizontal, 9).padding(.vertical, 4)
                    .foregroundStyle(.white)
                    .background(seconds <= 5 ? Color(hex: "b0321b") : Color(hex: "285843"), in: Capsule())
                    .accessibilityIdentifier("discard-clock")
                    .accessibilityLabel("Discard timer, \(seconds) seconds left")
            }
        }
    }
}

/// The clock belongs to the sample, not a popover. Closing the editor or
/// comparing layouts should neither reset the clock nor forget the selection.
struct PreviewDiscardTimer: ViewModifier {
    let game: Game
    let store: GameStore
    @Environment(PreviewSession.self) private var session
    @AppStorage("OpenHexes.discardClock") private var enabled = true

    private var active: Bool { enabled && game.pendingDiscard > 0 && !game.paused }

    func body(content: Content) -> some View {
        content.task(id: active) {
            guard active else { session.discardDeadline = nil; return }
            let deadline = Date().addingTimeInterval(20)
            session.discardDeadline = deadline
            do { try await Task.sleep(for: .seconds(20)) } catch { return }
            guard !Task.isCancelled, session.store === store, session.discardDeadline == deadline,
                  let current = store.snapshot.game, current.pendingDiscard > 0, current.turn == game.turn,
                  current.seat == game.seat, current.phase == "discard", !current.paused else { return }
            session.discardDeadline = nil
            let cards = session.deal.completeDiscard(current)
            guard store.action("discard", ["res": cards]) else { return }
            store.notice = "Time’s up · Discarded \(current.pendingDiscard) cards"
        }
    }
}
#endif
