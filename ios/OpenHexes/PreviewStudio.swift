#if OPENHEXES_PREVIEWS
import SwiftUI

@MainActor @Observable
final class PreviewSession {
    let style = 5
    var deal = PreviewDeal()
    var dockMeshReady = false
    var palette: PreviewPalette { PreviewPalette(style: style) }

    func pick(_ item: Terrain, in game: Game) {
        deal.prepare(game)
        if let trade = game.trade {
            let response = trade.response(from: game.seat)
            guard trade.from != game.seat && response != .accept && response != .counter else { return }
            deal.editing = true
        }
        withAnimation(.snappy(duration: 0.22)) { deal.addFromHand(item, game) }
    }
}

struct HandAppearance: View {
    let classic: Bool
    @Binding var physicalDetails: Bool

    var body: some View {
        if classic {
            Toggle(isOn: $physicalDetails) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Skeuomorphic mode")
                    Text("Illustrated cards and 3D dice").font(.footnote).foregroundStyle(.secondary)
                }
            }.accessibilityIdentifier("skeuomorphic-mode")
        }
    }
}

struct WoodenDice: View {
    @Environment(\.gameTheme) private var theme
    let side: CGFloat
    var body: some View {
        HStack(spacing: side * 0.18) {
            PreviewDie(face: 5, side: side, tinted: false, rolling: false)
                .rotationEffect(.degrees(theme.skeuomorphic ? -6 : 0))
                .anchorPreference(key: PreviewDiceAnchors.self, value: .bounds) { [.startIvory: $0] }
            PreviewDie(face: 3, side: side, tinted: true, rolling: false)
                .rotationEffect(.degrees(theme.skeuomorphic ? 5 : 0))
                .anchorPreference(key: PreviewDiceAnchors.self, value: .bounds) { [.startRed: $0] }
        }
        .accessibilityHidden(true)
    }
}
#endif
