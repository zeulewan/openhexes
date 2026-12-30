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
    let stacks: [Game.DevelopmentStack]
    let raised: Int?
    let open: (Int) -> Void
    @Environment(\.gameTheme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var position = 0
    @GestureState private var travel: CGFloat = 0

    private var index: Int { min(position, max(0, stacks.count - 1)) }
    private var motion: Animation? { reduceMotion ? nil : .snappy(duration: 0.25) }

    var body: some View {
        if !stacks.isEmpty {
            Button { open(index) } label: {
                pile
                    .accessibilityHidden(true)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel("Development cards")
            .accessibilityValue("\(stacks[index].label), \(index + 1) of \(stacks.count)")
            .accessibilityHint(stacks.count > 1 ? "Swipe to browse. Tap to enlarge this card." : "Tap to enlarge this card.")
            .accessibilityIdentifier("turn-cards")
            .accessibilityAdjustableAction { direction in
                if direction == .increment { browse(1) }
                if direction == .decrement { browse(-1) }
            }
            .highPriorityGesture(swipe)
            .frame(maxHeight: 104)
            .onChange(of: stacks.map(\.count)) { previous, next in
                // A purchase can add to an existing stack anywhere in the fan.
                position = next.indices.first { next[$0] > (previous.indices.contains($0) ? previous[$0] : 0) } ?? index
            }
        }
    }

    private var badge: String {
        let copies = stacks[index].count
        if copies > 1 { return "×\(copies)" }
        return stacks.count == 1 ? "1" : "\(index + 1)/\(stacks.count)"
    }

    private var pile: some View {
        GeometryReader { frame in
            let side = min(64, (frame.size.height - 8) * 2 / 3)
            let peek = min(15, max(6, (frame.size.width - side) / 2))
            ZStack {
                ForEach(0..<stacks.count, id: \.self) { number in
                    let offset = distance(number)
                    if abs(offset) < 2 {
                        DevelopmentArt(face: stacks[number].card.face)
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
                Text(badge)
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
        let forward = (number - index + stacks.count) % stacks.count
        return forward > stacks.count / 2 ? forward - stacks.count : forward
    }

    private func browse(_ delta: Int) {
        guard stacks.count > 1 else { return }
        withAnimation(motion) { position = (index + delta + stacks.count) % stacks.count }
    }

    private var swipe: some Gesture {
        DragGesture(minimumDistance: 12)
            .updating($travel) { value, amount, _ in
                guard !reduceMotion, stacks.count > 1 else { return }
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
