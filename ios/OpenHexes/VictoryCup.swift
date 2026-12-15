import SwiftUI

struct VictoryCup: View {
    let color: Color
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var raised = false

    var body: some View {
        ZStack {
            RadialGradient(colors: [.yellow.opacity(0.38), .clear], center: .center,
                           startRadius: 1, endRadius: 102)
            if !reduceMotion {
                TimelineView(.animation(minimumInterval: 1.0 / 45, paused: finished)) { timeline in
                    let elapsed = timeline.date.timeIntervalSince(start)
                    Canvas { context, size in
                        confetti(&context, size: size, time: elapsed)
                    }
                }
            }
            Image(systemName: "trophy.fill")
                .font(.system(size: 72, weight: .bold))
                .foregroundStyle(LinearGradient(colors: [Color(hex: "a65718"), Color(hex: "ffdf7c"),
                                                         Color(hex: "efa831"), Color(hex: "b5691b")],
                                                startPoint: .leading, endPoint: .trailing))
                .shadow(color: Color(hex: "7d441f").opacity(0.5), radius: 1, y: 2)
                .scaleEffect(raised || reduceMotion ? 1 : 0.55)
                .offset(y: raised || reduceMotion ? 0 : 18)
        }
        .frame(height: 106)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .task {
            guard !reduceMotion else { return }
            start = Date()
            withAnimation(.spring(duration: 0.65, bounce: 0.36)) { raised = true }
            try? await Task.sleep(for: .seconds(2.2))
            finished = true
        }
    }

    @State private var start = Date()
    @State private var finished = false

    private func confetti(_ context: inout GraphicsContext, size: CGSize, time: TimeInterval) {
        let palette = [color, Color(hex: "ed9f28"), Color(hex: "ffd469")]
        for i in 0..<44 {
            let t = (time - Double(i * 71 % 420) / 1000) / 1.65
            guard t > 0 && t < 1 else { continue }
            let direction: CGFloat = i.isMultiple(of: 2) ? 1 : -1
            let dx = direction * (0.2 + Double(i * 43 % 34) / 100) * size.width
            let apex = Double(40 + i * 31 % 40)
            let y = size.height * 0.72 - 4 * apex * t * (1 - t) + 65 * t * t
            var piece = context
            piece.translateBy(x: size.width * 0.5 + dx * (1 - pow(1 - t, 2)), y: y)
            piece.rotate(by: .radians(direction * t * Double(i % 9 + 4)))
            piece.opacity = min(1, (1 - t) * 3)
            piece.fill(Path(CGRect(x: -2, y: -4, width: 4, height: 8)), with: .color(palette[i % 3]))
        }
    }
}
