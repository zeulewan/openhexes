#if OPENHEXES_PREVIEWS
import SceneKit
import SwiftUI

/// React to the engine's completed rolls. The toolbar may be inserted *after* the
/// first roll, so the persistent board owns the toss. Live matches already
/// play effects in GameStore. Only isolated sample games need sound here.
struct PreviewRollOverlay: View {
    let game: Game
    let store: GameStore
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var toss: Toss?
    @State private var ready = false

    private struct Toss {
        var started: Date?
        let ivory: Int
        let red: Int
    }

    var body: some View {
        ZStack {
            // Warm the geometry, shaders and first drawable while the player is
            // looking at the roll button. Never count startup against the toss.
            if game.phase == "roll" || toss != nil {
                GeometryReader { frame in
                    let side = min(78, frame.size.width * 0.19, frame.size.height * 0.22)
                    TimelineView(.animation(minimumInterval: 1 / 60, paused: reduceMotion || toss?.started == nil)) { clock in
                        let time = toss?.started.map { max(0, clock.date.timeIntervalSince($0)) } ?? 0
                        let elapsed = reduceMotion && toss?.started != nil ? 1.1 : time
                        ZStack {
                            RadialGradient(colors: [.black.opacity(0.64), .clear],
                                           center: .center, startRadius: side, endRadius: 2.65 * side)
                            DiceStage(ivory: toss?.ivory ?? 5, red: toss?.red ?? 3, elapsed: elapsed) {
                                ready = true
                                startIfReady()
                            } onLanding: {
                                store.revealToss(game.rollCount)
                            }
                            .frame(width: side * 5.2, height: side * 4.3)
                            .opacity(ready ? 1 : 0.01)
                            if let toss {
                                if !ready {
                                    // The first Metal frame can take longer than a tap.
                                    HStack(spacing: side * 0.50) {
                                        PreviewDie(face: reduceMotion ? toss.ivory : 5, side: side, tinted: false, rolling: false)
                                        PreviewDie(face: reduceMotion ? toss.red : 3, side: side, tinted: true, rolling: false)
                                    }
                                    .offset(y: -side * 0.12)
                                }
                                if store.beforeToss == nil {
                                    Text((toss.ivory + toss.red).formatted())
                                        .font(.system(size: side * 0.40, weight: .black, design: .rounded))
                                        .foregroundStyle(Color(hex: "3c2210"))
                                        .frame(width: side * 0.74, height: side * 0.74)
                                        .background(Color(hex: "fff2d5"), in: Circle())
                                        .overlay(Circle().strokeBorder(Color(hex: "985928"), lineWidth: 2))
                                        .shadow(color: .black.opacity(0.4), radius: 3, y: 3)
                                        .offset(y: side * 1.08)
                                }
                            }
                        }
                        .opacity(toss == nil ? 0 : reduceMotion ? 1 : min(1, max(0, (2.05 - time) / 0.22)))
                    }
                }
                .onDisappear { ready = false }
                .accessibilityElement(children: .ignore)
                .accessibilityHidden(toss == nil)
                .accessibilityLabel(store.beforeToss != nil ? "Rolling dice" : toss.map { "Rolled \($0.ivory) and \($0.red), total \($0.ivory + $0.red)" } ?? "")
                .accessibilityIdentifier("preview-roll")
            }
        }
        .allowsHitTesting(false)
        .onChange(of: scenePhase, initial: true) { _, phase in
            store.tossSurfaceActive = phase == .active
            if phase != .active { toss = nil }
        }
        .onDisappear {
            toss = nil
            store.tossSurfaceActive = false
        }
        .onChange(of: store.snapshot.reconnecting || game.paused) {
            if store.snapshot.reconnecting || game.paused { toss = nil }
        }
        .onChange(of: game.rollCount ?? 0) { old, new in
            guard new > old, store.beforeToss != nil, let dice = game.dice, dice.count == 2,
                  dice.allSatisfy({ (1...6).contains($0) }) else { return }
            toss = Toss(ivory: dice[0], red: dice[1])
            startIfReady()
        }
        .onChange(of: game.actions) { old, new in
            if store.isSampleMatch && new > old && game.sound == "build" { GameAudio.shared.play("build") }
        }
        .task(id: toss != nil && !ready) {
            // A missing drawable must not leave the board dimmed indefinitely.
            guard toss != nil, !ready else { return }
            try? await Task.sleep(for: .seconds(3))
            if !Task.isCancelled && !ready {
                toss = nil
                store.revealToss(game.rollCount)
            }
        }
        .task(id: toss?.started) {
            guard toss?.started != nil else { return }
            try? await Task.sleep(for: .milliseconds(2050))
            if !Task.isCancelled {
                toss = nil
                store.revealToss(game.rollCount)
            }
        }
    }

    private func startIfReady() {
        guard ready, toss != nil, toss?.started == nil else { return }
        if store.isSampleMatch { GameAudio.shared.play("dice") }
        toss?.started = Date()
    }
}

// MINIATURES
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

/// Both dice occupy one perspective scene. Keep the scene still when the
/// short, time-based SwiftUI toss finishes.
@MainActor private struct DiceStage: UIViewRepresentable {
    let ivory: Int
    let red: Int
    let elapsed: Double
    let firstFrame: @MainActor () -> Void
    let onLanding: @MainActor () -> Void

    func makeUIView(context: Context) -> SCNView {
        let view = SCNView(frame: .zero)
        view.isOpaque = false
        view.backgroundColor = .clear
        view.isUserInteractionEnabled = false
        view.antialiasingMode = .multisampling4X
        let scene = SCNScene()
        scene.background.contents = UIColor.clear
        let root = scene.rootNode
        let camera = SCNNode()
        let lens = SCNCamera()
        lens.fieldOfView = 23
        lens.projectionDirection = .vertical
        lens.zNear = 1
        lens.zFar = 24
        camera.camera = lens
        camera.position = SCNVector3(0, -4.1, 9.8)
        camera.look(at: SCNVector3Zero)
        root.addChildNode(camera)

        light(root, color: 0xFFF0DD, strength: 350)
        light(root, color: 0xFFF6E7, strength: 845, from: SCNVector3(-4, 3, 6))
        light(root, color: 0xDFE8FF, strength: 370, from: SCNVector3(4, -6, 1))
        light(root, color: 0xFFDCAD, strength: 625, from: SCNVector3(2, 5, -2))
        for node in context.coordinator.nodes { root.addChildNode(node) }
        context.coordinator.frame = FirstFrame(firstFrame)
        view.delegate = context.coordinator.frame
        view.scene = scene
        view.pointOfView = camera
        view.prepare([scene], completionHandler: nil)
        view.isPlaying = true
        return view
    }

    private func light(_ root: SCNNode, color: Int, strength: CGFloat, from position: SCNVector3? = nil) {
        let light = SCNLight()
        light.type = position == nil ? .ambient : .directional
        light.color = Self.color(color)
        light.intensity = strength
        let node = SCNNode()
        node.light = light
        if let position {
            node.position = position
            node.look(at: SCNVector3Zero)
        }
        root.addChildNode(node)
    }

    fileprivate static func color(_ value: Int) -> UIColor {
        UIColor(red: CGFloat(value >> 16) / 255, green: CGFloat((value >> 8) & 255) / 255,
                blue: CGFloat(value & 255) / 255, alpha: 1)
    }

    func makeCoordinator() -> Pair { Pair() }

    func updateUIView(_ view: SCNView, context: Context) {
        SCNTransaction.begin()
        SCNTransaction.disableActions = true
        context.coordinator.move(ivory: ivory, red: red, time: Float(elapsed))
        SCNTransaction.commit()
        // Report the first fully settled frame, not a timer estimate. A busy
        // device may render it later than the nominal 0.92-second duration.
        if elapsed >= 0.92 && !context.coordinator.reportingLanding {
            context.coordinator.reportingLanding = true
            context.coordinator.frame = FirstFrame(onLanding)
            view.delegate = context.coordinator.frame
            view.isPlaying = true
        } else if elapsed < 0.92 {
            context.coordinator.reportingLanding = false
        }
        view.setNeedsDisplay()
    }

    final class FirstFrame: NSObject, SCNSceneRendererDelegate {
        private let notify: @MainActor () -> Void

        init(_ notify: @escaping @MainActor () -> Void) { self.notify = notify }

        func renderer(_ renderer: SCNSceneRenderer, didRenderScene scene: SCNScene, atTime time: TimeInterval) {
            guard let view = renderer as? SCNView else { return }
            Task { @MainActor [weak view] in
                guard let view, view.delegate === self else { return }
                view.delegate = nil
                view.isPlaying = false
                notify()
            }
        }
    }

    @MainActor final class Pair {
        var frame: FirstFrame?
        var reportingLanding = false
        let ivory = Die(tinted: false)
        let red = Die(tinted: true)
        var nodes: [SCNNode] { [ivory.mesh, ivory.shadow, red.mesh, red.shadow] }
        private var landed: (ivory: Int, red: Int)?

        func move(ivory: Int, red: Int, time: Float) {
            if time >= 0.92, let landed, landed.ivory == ivory, landed.red == red { return }
            self.ivory.move(face: ivory, t: min(1, time / 0.81))
            self.red.move(face: red, t: min(1, time / 0.92))
            landed = time >= 0.92 ? (ivory, red) : nil
        }
    }
}

@MainActor private final class Die {
    let mesh: SCNNode
    let shadow: SCNNode
    let tinted: Bool

    init(tinted: Bool) {
        self.tinted = tinted
        let geometry = PreviewDiceMesh.geometry.copy() as? SCNGeometry
        let shell = Self.material(tinted ? 0xC8321E : 0xFFF0D3, shiny: true)
        let paint = Self.material(tinted ? 0xFFFAEE : 0x221811, shiny: false)
        geometry?.materials = [shell, paint]
        mesh = SCNNode(geometry: geometry)

        let plane = SCNPlane(width: 2.1, height: 2.05)
        let shade = SCNMaterial()
        shade.lightingModel = .constant
        shade.diffuse.contents = Self.shadowImage
        shade.writesToDepthBuffer = false
        plane.materials = [shade]
        shadow = SCNNode(geometry: plane)
    }

    private static func material(_ color: Int, shiny: Bool) -> SCNMaterial {
        let material = SCNMaterial()
        material.lightingModel = .blinn
        material.diffuse.contents = DiceStage.color(color)
        material.locksAmbientWithDiffuse = true
        material.specular.contents = UIColor(white: shiny ? 0.72 : 0.2, alpha: 1)
        material.shininess = shiny ? 0.46 : 0.22
        return material
    }

    private static let shadowImage: UIImage = {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: CGSize(width: 128, height: 128), format: format).image { surface in
            let colors = [0.84, 0.76, 0.38, 0.09, 0].map { UIColor(white: 0, alpha: $0).cgColor }
            guard let feather = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors as CFArray,
                                           locations: [0, 0.34, 0.54, 0.75, 1]) else { return }
            let center = CGPoint(x: 64, y: 64)
            surface.cgContext.drawRadialGradient(feather, startCenter: center, startRadius: 0,
                                                 endCenter: center, endRadius: 64, options: [])
        }
    }()

    func move(face: Int, t: Float) {
        let tail = (1 - t) * (1 - t)
        let sign: Float = tinted ? 1 : -1
        let vertical = SIMD3<Float>(0, 0, 1)
        let spin = simd_quatf(angle: sign * (0.22 + 2.65 * tail), axis: vertical)
        let axis = simd_normalize(SIMD3<Float>(-1, sign * 0.48, 0.21))
        let tumble = simd_quatf(angle: (tinted ? -10.9 : -8.6) * tail, axis: axis)
        let pose = spin * tumble * PreviewDiceMesh.face(face).inverse
        mesh.simdOrientation = pose
        // Keep the lowest point of the rounded cube on the table at impact.
        let normal = abs(pose.inverse.act(vertical))
        let support = 0.36 * (normal.x + normal.y + normal.z) + 0.14
        let lift: Float
        if t < 0.54 {
            lift = 6 * t * (0.54 - t)
        } else if t < 0.84 {
            lift = 6 * (t - 0.54) * (0.84 - t)
        } else {
            lift = 6 * (t - 0.84) * (1 - t)
        }
        let x = sign * (0.80 + 0.36 * tail)
        let y = (tinted ? 0.08 : 0.30) - 1.22 * tail
        mesh.simdPosition = SIMD3(x, y, support - 0.5 + lift)
        shadow.simdPosition = SIMD3(x + 0.07 + lift * 0.34, y - 0.06 - lift * 0.18, -0.505)
        shadow.simdScale = SIMD3(repeating: 1 + lift * 0.73)
        shadow.opacity = CGFloat(1 - lift * 1.60)
    }
}
#endif
