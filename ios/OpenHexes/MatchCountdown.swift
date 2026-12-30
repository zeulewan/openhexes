import SwiftUI

struct MatchCountdown: View {
    let game: Game
    let label: String
    let audible: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.gameTheme) private var theme

    var body: some View {
        TimelineView(.periodic(from: .now, by: 0.25)) { timeline in
            let remaining = game.heldMs ?? game.deadline.map { $0 - timeline.date.timeIntervalSince1970 * 1000 }
                ?? 0
            let seconds = max(0, Int(ceil(remaining / 1000)))
            let urgent = game.heldMs == nil && (1...10).contains(seconds)
            let pulse = !reduceMotion && remaining.truncatingRemainder(dividingBy: 1000) < 500
            let text = game.heldMs == nil && game.deadline == nil ? "–:––" : String(format: "%d:%02d", seconds / 60, seconds % 60)
            HStack(spacing: 3) {
                Image(systemName: game.heldMs != nil ? "pause.fill" : game.autoRoll ? "die.face.4" : "timer")
                    .font(.caption2.bold())
                Text(text).monospacedDigit().font(.headline.bold())
            }
            .fixedSize()
            .padding(.horizontal, 5)
            .padding(.vertical, 3)
            .foregroundStyle(urgent ? Color.white : theme.color("text"))
            .background(urgent ? Color(hex: pulse ? "74180f" : "ab251a") : theme.color("panel"), in: RoundedRectangle(cornerRadius: 7))
            .accessibilityElement(children: .ignore)
            .accessibilityIdentifier("turn-countdown")
            .accessibilityLabel(label)
            .accessibilityValue(text)
            .onChange(of: seconds, initial: true) { _, value in
                if audible && urgent && game.current == game.seat && (value <= 3 || (value == 10 && !game.autoRoll)) {
                    GameAudio.shared.timerWarning()
                }
            }
        }
    }
}
