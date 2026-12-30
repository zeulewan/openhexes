#if OPENHEXES_PREVIEWS
import SwiftUI

/// A single top face keeps the roll unambiguous even at 17 points.
struct PreviewDie: View {
    let face: Int?
    let side: CGFloat
    let tinted: Bool
    let rolling: Bool

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private static let pips = [
        [], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]
    ]

    var body: some View {
        let lifted = rolling && !reduceMotion
        Canvas { context, size in
            // Draw both sizes on a 100-unit grid. The visible bevel falls toward the lower right.
            context.scaleBy(x: size.width / 100, y: size.height / 100)
            let top = CGRect(x: 1, y: 1, width: 93, height: 89)
            drawBody(context, top: top)
            guard let face, (1...6).contains(face) else { return }
            let diameter: CGFloat = face == 1 ? 20 : 16
            for index in Self.pips[face] {
                let x = top.midX + CGFloat(index % 3 - 1) * 24
                let y = top.midY + CGFloat(index / 3 - 1) * 24
                drawPip(context, in: CGRect(x: x - diameter / 2, y: y - diameter / 2, width: diameter, height: diameter))
            }
        }
        .frame(width: side, height: side)
        .rotation3DEffect(.degrees(lifted ? (tinted ? -16 : 16) : 0), axis: (x: 1, y: 0.65, z: 0), perspective: 0.5)
        .shadow(color: .black.opacity(lifted ? 0.22 : 0.34),
                radius: side * (lifted ? 0.12 : 0.05), x: side * 0.035, y: side * (lifted ? 0.17 : 0.065))
        .opacity(face == nil ? 0.48 : 1)
    }

    private func drawBody(_ context: GraphicsContext, top: CGRect) {
        let edge = tinted ? ["d72c31", "7b0b1e", "480617"] : ["eddbb9", "b39b76", "7f684c"]
        let enamel = tinted ? ["ff6854", "db1c2a", "a40622"] : ["ffffff", "fff7df", "e8d5ad"]
        let depth = Gradient(colors: edge.map { Color(hex: $0) })
        let surface = Gradient(colors: enamel.map { Color(hex: $0) })
        let base = Path(roundedRect: top.offsetBy(dx: 5, dy: 9), cornerRadius: 19)
        let face = Path(roundedRect: top, cornerRadius: 19)
        context.fill(base, with: .linearGradient(depth, startPoint: .zero, endPoint: CGPoint(x: 52, y: 113)))
        context.fill(face, with: .linearGradient(surface, startPoint: .zero, endPoint: CGPoint(x: 60, y: 104)))

        // Light catches the rolled edge, then fades before it reaches the pips.
        let rim = Gradient(colors: [.white.opacity(0.95), .white.opacity(0.12), .black.opacity(0.18)])
        let bevel = Path(roundedRect: top.insetBy(dx: 2, dy: 2), cornerRadius: 17)
        context.stroke(bevel, with: .linearGradient(rim, startPoint: CGPoint(x: 20, y: 3),
                                                   endPoint: CGPoint(x: 64, y: 87)), lineWidth: 4)
    }

    private func drawPip(_ context: GraphicsContext, in rect: CGRect) {
        let start = CGPoint(x: rect.midX - 2, y: rect.minY)
        let end = CGPoint(x: rect.midX + 2, y: rect.maxY)
        let lip = Gradient(colors: [.black.opacity(0.65), .clear, .white.opacity(0.85)])
        let inlay: [Color] = tinted ? [Color(hex: "dabba1"), Color(hex: "fff6df"), .white]
                                    : [Color(hex: "0e0c0b"), Color(hex: "271d18"), Color(hex: "52423a")]
        context.fill(Path(ellipseIn: rect.insetBy(dx: -1.6, dy: -1.6)),
                     with: .linearGradient(lip, startPoint: start, endPoint: end))
        context.fill(Path(ellipseIn: rect),
                     with: .linearGradient(Gradient(colors: inlay), startPoint: start, endPoint: end))
    }
}
#endif
