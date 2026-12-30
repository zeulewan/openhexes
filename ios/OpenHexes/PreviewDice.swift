#if OPENHEXES_PREVIEWS
import SwiftUI

/// React to the engine's completed rolls. The toolbar may be inserted *after* the
/// first roll, so the persistent board owns both the toss and its sound.
struct PreviewRollOverlay: View {
    let game: Game
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var toss: Toss?

    private struct Toss {
        let started = Date()
        let ivory: Int
        let red: Int
    }

    var body: some View {
        ZStack {
            if let toss {
                GeometryReader { frame in
                    let side = min(78, frame.size.width * 0.19, frame.size.height * 0.22)
                    TimelineView(.animation(minimumInterval: 1 / 60, paused: reduceMotion)) { clock in
                        let time = max(0, clock.date.timeIntervalSince(toss.started))
                        let elapsed = reduceMotion ? 1 : time
                        ZStack {
                            RadialGradient(colors: [.black.opacity(0.64), .clear],
                                           center: .center, startRadius: side, endRadius: 2.65 * side)
                            flyingDie(toss.ivory, tinted: false, elapsed: elapsed, side: side)
                            flyingDie(toss.red, tinted: true, elapsed: elapsed, side: side)
                            Text((toss.ivory + toss.red).formatted())
                                .font(.system(size: side * 0.40, weight: .black, design: .rounded))
                                .foregroundStyle(Color(hex: "3c2210"))
                                .frame(width: side * 0.74, height: side * 0.74)
                                .background(Color(hex: "fff2d5"), in: Circle())
                                .overlay(Circle().strokeBorder(Color(hex: "985928"), lineWidth: 2))
                                .shadow(color: .black.opacity(0.4), radius: 3, y: 3)
                                .opacity(min(1, max(0, (elapsed - 0.62) / 0.09)))
                                .offset(y: side * 0.95)
                        }
                        .opacity(reduceMotion ? 1 : min(1, max(0, (1.6 - time) / 0.22)))
                    }
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Rolled \(toss.ivory) and \(toss.red), total \(toss.ivory + toss.red)")
                .accessibilityIdentifier("preview-roll")
            }
        }
        .allowsHitTesting(false)
        .onChange(of: game.rollCount ?? 0) { old, new in
            guard new > old, let dice = game.dice, dice.count == 2,
                  dice.allSatisfy({ (1...6).contains($0) }) else { return }
            GameAudio.shared.play("dice")
            toss = Toss(ivory: dice[0], red: dice[1])
        }
        .onChange(of: game.actions) { old, new in
            if new > old && game.sound == "build" { GameAudio.shared.play("build") }
        }
        .task(id: toss?.started) {
            guard toss != nil else { return }
            try? await Task.sleep(for: .milliseconds(1600))
            if !Task.isCancelled { toss = nil }
        }
    }

    private func flyingDie(_ face: Int, tinted: Bool, elapsed: Double, side: CGFloat) -> some View {
        let t = min(1, elapsed / (tinted ? 0.67 : 0.57))
        let remaining = (1 - t) * (1 - t)
        // Each impact sheds energy. Shorter flights peak closer to the felt.
        let height: Double
        if t < 0.54 {
            height = 5.2 * t * (0.54 - t)
        } else if t < 0.84 {
            height = 5.2 * (t - 0.54) * (0.84 - t)
        } else {
            height = 5.2 * (t - 0.84) * (1 - t)
        }
        let x = (tinted ? 1.0 : -1.0) * (0.73 + 0.48 * remaining)
        let y = (tinted ? -0.04 : -0.22) + remaining * 1.22
        return PreviewDie(face: face, side: side, tinted: tinted, rolling: t < 1, remaining: remaining)
            .rotationEffect(.degrees((tinted ? 1 : -1) * (9 + 192 * remaining)))
            .scaleEffect(1 + 0.35 * height)
            .shadow(color: .black.opacity(0.55 - height * 0.65), radius: side * (0.05 + 0.28 * height),
                    x: side * 0.04, y: side * (0.06 + height))
            .offset(x: side * x, y: side * (y - height))
    }
}

/// Orthographic projection of three visible faces. Opposite faces sum to seven.
/// The resting pose also serves as the roll button and the small result icon.
struct PreviewDie: View {
    let face: Int?
    let side: CGFloat
    let tinted: Bool
    let rolling: Bool
    var remaining: Double = 0

    private typealias Axis = SIMD3<Double>
    private static let pips = [
        [], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]
    ]

    var body: some View {
        Canvas { context, size in
            context.translateBy(x: size.width / 2, y: size.height / 2)
            context.scaleBy(x: side / 100, y: side / 100)
            let result = face ?? 1
            guard (1...6).contains(result) else { return }
            let first = min(result, 7 - result)
            let adjacent = first % 3 + 1
            let other = adjacent % 3 + 1

            let tilt = 0.16 + remaining * (tinted ? -8.5 : 10.4)
            let twist = -0.12 + remaining * (tinted ? 6.1 : -5.2)
            let x = Axis(cos(twist), 0, -sin(twist))
            let y = Axis(sin(twist) * sin(tilt), cos(tilt), cos(twist) * sin(tilt))
            let z = Axis(sin(twist) * cos(tilt), -sin(tilt), cos(twist) * cos(tilt))
            let faces = [
                plane(x, y, z, result),
                plane(y, z, x, adjacent),
                plane(z, x, y, result == first ? other : 7 - other)
            ]
            // A rounded solid core fills the seams where the bevels meet.
            let shell = Color(hex: tinted ? "732116" : "b99264")
            for face in faces {
                let path = Path(CGRect(x: -32, y: -32, width: 64, height: 64)).applying(face.transform)
                context.fill(path, with: .color(shell))
                context.stroke(path, with: .color(shell), style: StrokeStyle(lineWidth: 20, lineJoin: .round))
            }
            for face in faces where face.normal.z > 0.015 {
                var surface = context
                surface.concatenate(face.transform)
                drawFace(surface, number: face.number, normal: face.normal)
            }
        }
        // A corner-on cube projects beyond the bounds of its resting face.
        .frame(width: side * 1.6, height: side * 1.6)
        .frame(width: side, height: side)
        .shadow(color: .black.opacity(rolling ? 0 : 0.27), radius: side * 0.045, x: side * 0.02, y: side * 0.055)
        .opacity(face == nil ? 0.48 : 1)
    }

    private struct Plane {
        let transform: CGAffineTransform
        let normal: Axis
        let number: Int
    }

    private func plane(_ u: Axis, _ v: Axis, _ normal: Axis, _ number: Int) -> Plane {
        let sign = normal.z < 0 ? -1.0 : 1.0
        let n = normal * sign
        let transform = CGAffineTransform(a: u.x, b: u.y, c: v.x * sign, d: v.y * sign, tx: 42 * n.x, ty: 42 * n.y)
        return Plane(transform: transform, normal: n, number: sign > 0 ? number : 7 - number)
    }

    private func drawFace(_ context: GraphicsContext, number: Int, normal: Axis) {
        let enamel = tinted ? ["ff7956", "c3291b", "991d12"] : ["fffef3", "fff1d0", "e2bd87"]
        let surface = Gradient(colors: enamel.map { Color(hex: $0) })
        let top = CGRect(x: -42, y: -42, width: 84, height: 84)
        let body = Path(roundedRect: top, cornerRadius: 14)
        let start = CGPoint(x: -26, y: -42)
        let end = CGPoint(x: 20, y: 42)
        context.fill(body, with: .linearGradient(surface, startPoint: start, endPoint: end))
        let rim = Gradient(colors: [.white.opacity(0.8), .white.opacity(0.08), .black.opacity(0.2)])
        let bevel = Path(roundedRect: top.insetBy(dx: 2, dy: 2), cornerRadius: 12)
        context.stroke(bevel, with: .linearGradient(rim, startPoint: start, endPoint: end), lineWidth: 4)

        let diameter: CGFloat = number == 1 ? 19 : 15
        for index in Self.pips[number] {
            let x = CGFloat(index % 3 - 1) * 23
            let y = CGFloat(index / 3 - 1) * 23
            drawPip(context, in: CGRect(x: x - diameter / 2, y: y - diameter / 2, width: diameter, height: diameter))
        }
        let light = normal.z - 0.23 * normal.x - 0.28 * normal.y
        context.fill(body, with: .color(.black.opacity(max(0, 1 - light) * 0.38)))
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
