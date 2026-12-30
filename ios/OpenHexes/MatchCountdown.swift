import SwiftUI

struct MatchCountdown: View {
    let game: Game
    let label: String
    let audible: Bool

    var body: some View {
        ClockPill(deadline: game.deadline, heldMs: game.heldMs, icon: game.autoRoll ? "die.face.4" : "timer",
                  label: label, identifier: "turn-countdown",
                  audible: audible && game.current == game.seat, warnAtTen: !game.autoRoll)
    }
}

extension Game {
    var hasDiscardCountdown: Bool {
        phase == "discard" && discardTimerSupported && discardTimerSeconds > 0 &&
            (discardDeadline != nil || discardHeldMs != nil)
    }
}

/// The engine owns expiration and the discard. This clock only renders
/// the same authoritative deadline for every seat, including spectators.
struct DiscardCountdown: View {
    let game: Game
    let label: String

    var body: some View {
        if game.hasDiscardCountdown {
            ClockPill(deadline: game.discardDeadline, heldMs: game.discardHeldMs, icon: "trash",
                      label: label, identifier: "discard-countdown", audible: false, warnAtTen: false)
        }
    }
}

private struct ClockPill: View {
    let deadline: Double?
    let heldMs: Double?
    let icon: String
    let label: String
    let identifier: String
    let audible: Bool
    let warnAtTen: Bool

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.gameTheme) private var theme

    var body: some View {
        TimelineView(.periodic(from: .now, by: 0.25)) { timeline in
            let remaining = heldMs ?? deadline.map { $0 - timeline.date.timeIntervalSince1970 * 1000 }
                ?? 0
            let seconds = max(0, Int(ceil(remaining / 1000)))
            let urgent = heldMs == nil && (1...10).contains(seconds)
            let pulse = !reduceMotion && remaining.truncatingRemainder(dividingBy: 1000) < 500
            let text = heldMs == nil && deadline == nil ? "–:––" : String(format: "%d:%02d", seconds / 60, seconds % 60)
            HStack(spacing: 3) {
                Image(systemName: heldMs != nil ? "pause.fill" : icon)
                    .font(.caption2.bold())
                Text(text).monospacedDigit().font(.headline.bold())
            }
            .fixedSize()
            .padding(.horizontal, 5)
            .padding(.vertical, 3)
            .foregroundStyle(urgent ? Color.white : theme.color("text"))
            .background(urgent ? Color(hex: pulse ? "74180f" : "ab251a") : theme.color("panel"), in: RoundedRectangle(cornerRadius: 7))
            .accessibilityElement(children: .ignore)
            .accessibilityIdentifier(identifier)
            .accessibilityLabel(label)
            .accessibilityValue(text)
            .onChange(of: seconds, initial: true) { _, value in
                if audible && urgent && (value <= 3 || (value == 10 && warnAtTen)) {
                    GameAudio.shared.timerWarning()
                }
            }
        }
    }
}
