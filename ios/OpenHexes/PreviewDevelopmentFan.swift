#if OPENHEXES_PREVIEWS
import SwiftUI

/// Keep the selected slot measurable when its artwork is lifted out of the fan.
struct FrontCardBounds: PreferenceKey {
    static var defaultValue: Anchor<CGRect>? { nil }
    static func reduce(value: inout Anchor<CGRect>?, nextValue: () -> Anchor<CGRect>?) {
        value = nextValue() ?? value
    }
}

/// Fan only the local player's development cards. Other seats expose counts.
struct PreviewDevelopmentFan: View {
    let cards: [Game.Card]
    let raised: Int?
    let open: (Int) -> Void
    @Environment(\.gameTheme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var position = 0
    @GestureState private var travel: CGFloat = 0

    private var index: Int { min(position, max(0, cards.count - 1)) }
    private var motion: Animation? { reduceMotion ? nil : .snappy(duration: 0.25) }

    var body: some View {
        if !cards.isEmpty {
            Button { open(index) } label: {
                pile
                    .accessibilityHidden(true)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel("Development cards")
            .accessibilityValue("\(cards[index].name), \(index + 1) of \(cards.count)")
            .accessibilityHint("Swipe to browse. Tap to enlarge this card.")
            .accessibilityIdentifier("turn-cards")
            .accessibilityAdjustableAction { direction in
                if direction == .increment { browse(1) }
                if direction == .decrement { browse(-1) }
            }
            .highPriorityGesture(swipe)
            .frame(maxHeight: 104)
            .onChange(of: cards.count) { old, count in
                position = count > old ? count - 1 : index
            }
        }
    }

    private var pile: some View {
        GeometryReader { frame in
            let side = min(64, (frame.size.height - 8) * 2 / 3)
            let peek = min(15, max(6, (frame.size.width - side) / 2))
            ZStack {
                ForEach(0..<cards.count, id: \.self) { number in
                    let offset = distance(number)
                    if abs(offset) < 2 {
                        DevelopmentArt(face: cards[number].face)
                            .frame(width: side, height: side * 1.5)
                            .anchorPreference(key: FrontCardBounds.self, value: .bounds) { offset == 0 ? $0 : nil }
                            .opacity(theme.skeuomorphic && number == raised ? 0 : 1)
                            .shadow(color: .black.opacity(theme.skeuomorphic ? 0.27 : 0), radius: 1.5, y: 1)
                            .rotationEffect(.degrees(theme.skeuomorphic ? Double(offset * 9 + 3) : 0))
                            .offset(x: CGFloat(offset) * peek + (offset == 0 ? travel : 0),
                                    y: offset == 0 ? -1 : 3)
                            .zIndex(offset == 0 ? 1 : 0)
                    }
                }
            }
            .frame(width: frame.size.width, height: frame.size.height)
            .overlay(alignment: .bottomTrailing) {
                Text(cards.count == 1 ? "\(cards.count)" : "\(index + 1)/\(cards.count)")
                    .font(.system(size: 13, weight: .bold, design: .rounded).monospacedDigit())
                    .padding(.horizontal, 5).frame(minHeight: 21)
                    .foregroundStyle(theme.skeuomorphic ? Color(hex: "392313") : theme.color("accentInk"))
                    .background(theme.skeuomorphic ? Color(hex: "fff2d7") : theme.color("accent"), in: Capsule())
                    .shadow(color: .black.opacity(theme.skeuomorphic ? 0.20 : 0), radius: 1, y: 1)
                    .padding(3)
            }
        }
    }

    private func distance(_ number: Int) -> Int {
        let forward = (number - index + cards.count) % cards.count
        return forward > cards.count / 2 ? forward - cards.count : forward
    }

    private func browse(_ delta: Int) {
        guard cards.count > 1 else { return }
        withAnimation(motion) { position = (index + delta + cards.count) % cards.count }
    }

    private var swipe: some Gesture {
        DragGesture(minimumDistance: 12)
            .updating($travel) { value, amount, _ in
                guard !reduceMotion, cards.count > 1 else { return }
                amount = min(20, max(-20, value.translation.width * 0.4))
            }
            .onEnded { value in
                let delta = value.translation
                guard abs(delta.width) > max(14, abs(delta.height)) else { return }
                browse(delta.width < 0 ? 1 : -1)
            }
    }
}
#endif
