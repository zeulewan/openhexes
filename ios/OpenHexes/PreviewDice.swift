#if OPENHEXES_PREVIEWS
import SceneKit
import SwiftUI

/// All frames come from one layout pass in the same table coordinate space.
/// Keep the anchors separate so right-to-left layouts also keep die identity.
struct PreviewDiceAnchors: PreferenceKey {
    enum Slot { case actions, startIvory, startRed, endIvory, endRed }
    typealias Value = [Slot: Anchor<CGRect>]
    static var defaultValue: Value { [:] }

    static func reduce(value: inout Value, nextValue: () -> Value) {
        value.merge(nextValue(), uniquingKeysWith: { _, new in new })
    }
}

private struct DiceIcons: Equatable {
    let ivory: CGRect
    let red: CGRect

    init?(_ anchors: PreviewDiceAnchors.Value, in frame: GeometryProxy, starting: Bool) {
        guard let first = anchors[starting ? .startIvory : .endIvory],
              let second = anchors[starting ? .startRed : .endRed] else { return nil }
        ivory = frame[first]
        red = frame[second]
        guard !ivory.isEmpty, !red.isEmpty else { return nil }
    }

    var center: CGPoint {
        CGPoint(x: (ivory.midX + red.midX) / 2, y: (ivory.midY + red.midY) / 2)
    }
}

extension View {
    @MainActor func previewDiceFlight(store: GameStore) -> some View {
        let live = store.snapshot.game
        return overlayPreferenceValue(PreviewDiceAnchors.self) { anchors in
            GeometryReader { frame in
                if let actions = anchors[.actions], let live {
                    PreviewRollOverlay(game: live, store: store, actions: frame[actions],
                                       source: DiceIcons(anchors, in: frame, starting: true),
                                       dock: DiceIcons(anchors, in: frame, starting: false))
                }
            }
            .allowsHitTesting(false)
        }
    }
}

private struct DiceFlight {
    let side: CGFloat
    let center: CGPoint
    let rolling: Double
    let launching: Bool
    let icons: DiceIcons?
    let amount: CGFloat
    let docked: Bool
    let cornerSpin: Float

    init(actions: CGRect, source: DiceIcons?, dock: DiceIcons?, elapsed: Double, landed: Double?, reduce: Bool, cornerSpin: Float = 0) {
        self.cornerSpin = cornerSpin
        // Size the tumbling silhouette (not just a face) to the wooden action row.
        side = max(22, min(44, actions.width * 0.16, actions.height * 0.57))
        let launch = source == nil ? 0.0 : 0.16
        let returning = reduce ? 0 : max(0, (landed ?? 0) - 0.47)
        rolling = reduce || landed != nil ? 0.92 : min(0.92, max(0, elapsed - launch))
        launching = !reduce && elapsed < launch && landed == nil
        let progress = launching ? 1 - elapsed / launch : min(1, returning / 0.41)
        let blend = CGFloat(progress * progress * (3 - 2 * progress))
        amount = blend
        icons = launching ? source : dock
        docked = !reduce && returning >= 0.41
        let home = CGPoint(x: actions.midX, y: actions.midY)
        let target = icons?.center ?? home
        center = Self.position(in: actions, destination: target, progress: blend)
    }

    // Travel along the wood first, then tuck the dice into the corner.
    // On a landscape phone the dock is directly beside the action row.
    static func position(in row: CGRect, destination: CGPoint, progress t: CGFloat) -> CGPoint {
        let dx = destination.x - row.midX
        let dy = destination.y - row.midY
        if dy < -row.height {
            let x = row.midX + dx * (1 - pow(1 - t, 4)) + 34 * sin(.pi * t)
            return CGPoint(x: x, y: row.midY + dy * t * t)
        }
        return CGPoint(x: row.midX + dx * t, y: row.midY + dy * t)
    }
}

private struct PreviewRollOverlay: View {
    let game: Game
    let store: GameStore
    let actions: CGRect
    let source: DiceIcons?
    let dock: DiceIcons?
    @Environment(\.gameTheme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage(DiceTotalSetting.key) private var showTotal = true
    @State private var toss: Toss?
    @State private var ready = false
    @Environment(PreviewSession.self) private var session: PreviewSession?

    private struct Toss {
        let count: Int
        let ivory: Int
        let red: Int
        var started: Date?
        var landed: Date?
        var step = 0
    }

    private static let cornerDuration = 0.44
    private var flightCount: Int? { store.beforeToss == nil ? nil : game.rollCount }
    private var inCorner: Bool { flightCount != nil && !store.tossingOnWood }

    private var parked: [Int]? {
        guard flightCount == nil, dock != nil, let faces = game.displayedDice,
              faces.count == 2, faces.allSatisfy({ (1...6).contains($0) }) else { return nil }
        return faces
    }

    var body: some View {
        // A fast next roll can arrive before SwiftUI has cleared the last animation.
        // Only the current snapshot's throw can draw or announce a result.
        let active = toss?.count == flightCount ? toss : nil
        let inFlight = flightCount != nil
        ZStack {
            if inCorner && !theme.skeuomorphic {
                if let active, let dock { cornerRoll(active, at: dock) }
            } else if !theme.skeuomorphic {
                if let active { flatRoll(active) }
            } else if inFlight || parked != nil || (game.localRollPrompt && store.snapshot.spectating != true) {
                // Warm the mesh during the roll prompt. Start the clock only
                // after SceneKit's first drawable, including on a cold launch.
                TimelineView(.animation(minimumInterval: 1 / 60, paused: reduceMotion || active?.started == nil)) { clock in
                    let elapsed = active?.started.map { max(0, clock.date.timeIntervalSince($0)) } ?? 0
                    let landed = active?.landed.map { max(0, clock.date.timeIntervalSince($0)) }
                    // The parked pair uses the exact last frame of the flight.
                    // At rest the clock is paused and SceneKit renders on demand.
                    let corner = inCorner || parked != nil
                    let spin = inCorner && !reduceMotion ? max(0, 1 - elapsed / Self.cornerDuration) : 0
                    let flight = DiceFlight(actions: actions, source: corner ? nil : source, dock: dock,
                                            elapsed: elapsed, landed: corner ? 1 : landed,
                                            reduce: !corner && reduceMotion && active?.started != nil,
                                            cornerSpin: Float(spin * spin))
                    stage(flight, active: active)
                }
                .onDisappear {
                    ready = false
                    session?.dockMeshReady = false
                }
                .accessibilityElement(children: .ignore)
                .accessibilityHidden(!inFlight)
                .accessibilityLabel(announcement(active))
                .accessibilityIdentifier(inFlight ? (inCorner ? "corner-roll" : "preview-roll") : "")
            }
        }
        .transaction { $0.animation = nil }
        .onChange(of: scenePhase, initial: true) { _, phase in
            store.tossSurfaceActive = phase == .active
            if phase != .active { toss = nil }
        }
        .onDisappear {
            toss = nil
            store.tossSurfaceActive = false
        }
        .onChange(of: theme.skeuomorphic) {
            if let toss { finish(toss.count) }
        }
        .onChange(of: flightCount, initial: true) { _, new in
            guard let new, let dice = game.dice, dice.count == 2,
                  dice.allSatisfy({ (1...6).contains($0) }) else {
                toss = nil
                return
            }
            toss = Toss(count: new, ivory: dice[0], red: dice[1])
            startIfReady()
        }
        .onChange(of: game.actions) { old, new in
            if store.isSampleMatch && new > old && game.sound == "build" { GameAudio.shared.play("build") }
        }
        .task(id: toss?.count) {
            // A lost drawable, cancelled gesture or detached dock must
            // never strand the table. The wrappers also guard a lost overlay.
            guard let count = toss?.count else { return }
            do {
                if inCorner {
                    try await Task.sleep(for: .seconds(reduceMotion ? 0.16 : Self.cornerDuration))
                } else if theme.skeuomorphic {
                    try await Task.sleep(for: .seconds(3.7))
                } else if reduceMotion {
                    try await Task.sleep(for: .milliseconds(180))
                } else {
                    for interval in [58, 66, 72, 85, 100, 124] {
                        guard toss?.count == count else { return }
                        toss?.step += 1
                        try await Task.sleep(for: .milliseconds(interval))
                    }
                    toss?.landed = Date()
                    try await Task.sleep(for: .milliseconds(625))
                }
            } catch { return }
            finish(count)
        }
        .task(id: reduceMotion ? toss?.landed : nil) {
            guard reduceMotion, let toss, toss.landed != nil else { return }
            do { try await Task.sleep(for: .milliseconds(480)) } catch { return }
            finish(toss.count)
        }
    }

    private static let spinningFaces = [(5, 3), (2, 6), (4, 1), (6, 5), (3, 2), (1, 4), (4, 6)]

    /// Keep other players' rolls at exactly the eventual pip positions. The
    /// static result (including its total) stays hidden until this pair leaves.
    private func cornerRoll(_ active: Toss, at dock: DiceIcons) -> some View {
        let side = dock.ivory.width
        let spacing = max(0, abs(dock.red.midX - dock.ivory.midX) - side)
        return TimelineView(.animation(minimumInterval: 1 / 60, paused: reduceMotion)) { clock in
            let elapsed = active.started.map { clock.date.timeIntervalSince($0) } ?? 0
            let progress = reduceMotion ? 0 : max(0, min(1, elapsed / Self.cornerDuration))
            let spin = 1 - (1 - progress) * (1 - progress)
            let angle = Angle.degrees(360 * spin)
            let scale = 1 - 0.13 * abs(sin(angle.radians * 2))
            let face = Self.spinningFaces[Int(spin * Double(Self.spinningFaces.count - 1))]
            HStack(spacing: spacing) {
                PreviewDie(face: face.0, side: side, tinted: false, rolling: true)
                    .scaleEffect(scale).rotationEffect(angle)
                PreviewDie(face: face.1, side: side, tinted: true, rolling: true)
                    .scaleEffect(scale).rotationEffect(-angle)
            }
        }
        .frame(width: 2 * side + spacing, height: side)
        .opacity(reduceMotion ? 0.62 : 1)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Rolling dice")
        .accessibilityIdentifier("corner-roll")
        .position(dock.center)
    }

    private func flatRoll(_ active: Toss) -> some View {
        let pair = Self.spinningFaces[active.step % Self.spinningFaces.count]
        let landed = active.landed
        return TimelineView(.animation(minimumInterval: 1 / 60, paused: landed == nil || reduceMotion)) { clock in
            let time = landed.map { clock.date.timeIntervalSince($0) } ?? 0
            let t = CGFloat(max(0, min(1, (time - 0.26) / 0.36)))
            let blend = t * t * (3 - 2 * t)
            let end = dock?.center ?? CGPoint(x: actions.midX, y: actions.midY)
            let center = DiceFlight.position(in: actions, destination: end, progress: blend)
            let size = source?.ivory.width ?? min(40, actions.height * 0.7)
            let side = size + ((dock?.ivory.width ?? 24) - size) * blend
            HStack(spacing: side * 0.18) {
                PreviewDie(face: landed == nil ? pair.0 : active.ivory, side: side, tinted: false, rolling: true)
                PreviewDie(face: landed == nil ? pair.1 : active.red, side: side, tinted: true, rolling: true)
            }
            .position(center)
        }
        .opacity(reduceMotion ? 0.62 : 1)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(announcement(active))
        .accessibilityIdentifier("preview-roll")
    }

    private func announcement(_ toss: Toss?) -> String {
        guard let toss, toss.landed != nil else { return "Rolling dice" }
        return "Rolled \(toss.ivory) and \(toss.red), total \(toss.ivory + toss.red)"
    }

    private func stage(_ flight: DiceFlight, active: Toss?) -> some View {
        let side = flight.side
        let count = inCorner ? nil : active?.count
        let rest = parked
        let visible = inCorner ? active != nil && dock != nil && !reduceMotion : active != nil || rest != nil
        return ZStack {
            DiceStage(count: count, ivory: active?.ivory ?? rest?.first ?? 5,
                      red: active?.red ?? rest?.last ?? 3, flight: flight) {
                ready = true
                session?.dockMeshReady = true
                startIfReady()
            } onLanding: {
                guard let count, toss?.count == count, toss?.landed == nil else { return }
                toss?.landed = Date()
            } onDock: {
                if let count { finish(count) }
            }
            .frame(width: side * 5.2, height: side * 4.3)
            .position(flight.center)
            .opacity(ready && visible ? 1 : 0)
            if !inCorner && flightCount != nil && (!ready || active == nil) {
                if let source, !reduceMotion {
                    WoodenDice(side: source.ivory.width).position(source.center)
                } else {
                    HStack(spacing: side * 0.5) {
                        PreviewDie(face: 5, side: side, tinted: false, rolling: false)
                        PreviewDie(face: 3, side: side, tinted: true, rolling: false)
                    }
                    .position(x: actions.midX, y: actions.midY)
                }
            }
            if showTotal, let active, active.landed != nil {
                Text((active.ivory + active.red).formatted())
                    .font(.system(size: side * 0.4, weight: .black, design: .rounded))
                    .foregroundStyle(Color(hex: "3c2210"))
                    .frame(width: side * 0.74, height: side * 0.74)
                    .background(Color(hex: "fff2d5"), in: Circle())
                    .shadow(color: .black.opacity(0.4), radius: 3, y: 3)
                    .position(x: actions.midX + side * 2.08, y: actions.midY)
                    .opacity(Double(max(0, 1 - flight.amount * 5)))
            }
        }
        .opacity(flightCount != nil || rest != nil ? 1 : 0)
    }

    private func startIfReady() {
        guard inCorner || ready || !theme.skeuomorphic, toss != nil, toss?.started == nil else { return }
        if store.isSampleMatch { GameAudio.shared.play("dice") }
        toss?.started = Date()
    }

    private func finish(_ count: Int) {
        guard toss?.count == count else { return }
        toss = nil
        store.revealToss(count)
    }
}

// MINIATURES
struct PreviewDie: View {
    let face: Int?
    let side: CGFloat
    let tinted: Bool
    let rolling: Bool
    @Environment(\.gameTheme) private var theme

    private static let pips = [
        [], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]
    ]

    var body: some View {
        if theme.skeuomorphic {
            enamelFace
        } else {
            flatFace
        }
    }

    private var flatFace: some View {
        let ink = theme.color(tinted ? "accentInk" : "tokenInk")
        let fill = theme.color(tinted ? "accent" : "token")
        return Canvas { context, size in
            let body = Path(roundedRect: CGRect(origin: .zero, size: size), cornerRadius: side * 0.18)
            context.fill(body, with: .color(fill))
            guard let face, (1...6).contains(face) else { return }
            let radius = side * (face == 1 ? 0.12 : 0.087)
            for pip in Self.pips[face] {
                let x = side * (0.5 + CGFloat(pip % 3 - 1) * 0.25)
                let y = side * (0.5 + CGFloat(pip / 3 - 1) * 0.25)
                let dot = CGRect(x: x - radius, y: y - radius, width: radius * 2, height: radius * 2)
                context.fill(Path(ellipseIn: dot), with: .color(ink))
            }
        }
        .frame(width: side, height: side)
        .opacity(face == nil ? 0.48 : 1)
    }

    // At toolbar size the edge of a second numbered face reads like extra pips.
    // Show one face, with the same ivory and red enamel as the animated pair.
    private var enamelFace: some View {
        Canvas { context, _ in
            context.scaleBy(x: side / 100, y: side / 100)
            let top = CGRect(x: 3, y: 2, width: 94, height: 91)
            let body = Path(roundedRect: top, cornerRadius: 20)
            let start = CGPoint(x: 33, y: 2)
            let end = CGPoint(x: 55, y: 93)
            let colors = tinted ? ["ec5441", "c8321e", "ae261a"] : ["fffdf5", "fff0d3", "f1dcb9"]
            let enamel = Gradient(colors: colors.map { Color(hex: $0) })
            let lip = Color(hex: tinted ? "7c2116" : "bc966b")
            context.fill(body.offsetBy(dx: 0, dy: 5), with: .color(lip))
            context.fill(body, with: .linearGradient(enamel, startPoint: start, endPoint: end))
            guard let face, (1...6).contains(face) else { return }
            let d: CGFloat = face == 1 ? 22 : 17
            for pip in Self.pips[face] {
                let x = top.midX + CGFloat(pip % 3 - 1) * 25
                let y = top.midY + CGFloat(pip / 3 - 1) * 25
                drawPip(context, in: CGRect(x: x - d / 2, y: y - d / 2, width: d, height: d))
            }
        }
        .frame(width: side, height: side)
        .shadow(color: .black.opacity(rolling ? 0 : 0.23), radius: side * 0.04, y: side * 0.045)
        .opacity(face == nil ? 0.48 : 1)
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
    let count: Int?
    let ivory: Int
    let red: Int
    let flight: DiceFlight
    let firstFrame: @MainActor () -> Void
    let onLanding: @MainActor () -> Void
    let onDock: @MainActor () -> Void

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
        guard let camera = view.pointOfView, let lens = camera.camera else { return }
        let pair = context.coordinator
        let framing = Framing(camera: camera, lens: lens, flight: flight)
        SCNTransaction.begin()
        SCNTransaction.disableActions = true
        let time = Float(flight.rolling)
        pair.ivory.move(face: ivory, t: min(1, time / 0.81), framing: framing)
        pair.red.move(face: red, t: min(1, time / 0.92), framing: framing)
        SCNTransaction.commit()

        // The total becomes visible only once the settled frame was rendered.
        // A parked or remote pair has no landing callback. In particular, do
        // not replace the first drawable notification when restoring a save.
        guard count != nil else {
            pair.count = nil
            pair.phase = .rolling
            view.setNeedsDisplay()
            return
        }
        let phase: Pair.Phase = flight.docked ? .dock : time >= 0.92 ? .landed : .rolling
        if pair.phase != phase || pair.count != count {
            pair.count = count
            pair.phase = phase
            if phase != .rolling {
                pair.frame = FirstFrame(phase == .dock ? onDock : onLanding)
                view.delegate = pair.frame
                view.isPlaying = true
            }
        }
        view.setNeedsDisplay()
    }

    /// Convert one point in the moving stage into world units in the camera's
    /// focal plane. The same camera and projection draw both icons and the toss.
    struct Framing {
        let orientation: simd_quatf
        let units: Float
        let flight: DiceFlight

        init(camera: SCNNode, lens: SCNCamera, flight: DiceFlight) {
            orientation = camera.simdOrientation
            let halfAngle = Float(lens.fieldOfView) * Float.pi / 360
            units = 2 * simd_length(camera.simdPosition) * tan(halfAngle) / Float(4.3 * flight.side)
            self.flight = flight
        }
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
        enum Phase { case rolling, landed, dock }
        var frame: FirstFrame?
        var count: Int?
        var phase = Phase.rolling
        let ivory = Die(tinted: false)
        let red = Die(tinted: true)
        var nodes: [SCNNode] { [ivory.mesh, ivory.shadow, red.mesh, red.shadow] }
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

    func move(face: Int, t: Float, framing: DiceStage.Framing) {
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
        // The action row is wide and shallow. Most movement is lateral, with
        // a small bounce and different spin rates for the two dice.
        let x = sign * (0.80 + 0.84 * tail)
        let y = (tinted ? -0.11 : 0.04) - 0.09 * tail
        mesh.simdPosition = SIMD3(x, y, support - 0.5 + 0.52 * lift)
        shadow.simdPosition = SIMD3(x + 0.07 + lift * 0.34, y - 0.06 - lift * 0.18, -0.505)
        shadow.simdScale = SIMD3(repeating: 1 + lift * 0.73)
        shadow.opacity = CGFloat(1 - lift * 1.60)
        mesh.simdScale = SIMD3(repeating: 1)
        shadow.simdOrientation = simd_quatf(angle: 0, axis: vertical)
        if let icons = framing.flight.icons, framing.flight.amount > 0 {
            align(with: icons, face: face, framing: framing)
        }
    }

    private func align(with icons: DiceIcons, face: Int, framing: DiceStage.Framing) {
        let icon = tinted ? icons.red : icons.ivory
        let center = icons.center
        let offset = SIMD3(Float(icon.midX - center.x), Float(center.y - icon.midY), 0) * framing.units
        let twist = framing.flight.cornerSpin
        let shrink = abs(sin(twist * 2 * .pi)) * 0.22
        let factor: Float = framing.flight.launching ? 0.94 : 0.89 - shrink
        let size = Float(icon.width) * framing.units * factor
        let blend = Float(framing.flight.amount)
        let base = framing.orientation.act(offset)
        let launching = framing.flight.launching
        let number = launching ? (tinted ? 3 : 5) : face
        // The miniature uses a downwards Y axis, so rotate the diagonals.
        let diagonal: Float = number == 2 || number == 3 ? .pi / 2 : 0
        let turn: Float = (tinted ? -5 : 6) * .pi / 180
        let spin = simd_quatf(angle: turn + diagonal, axis: SIMD3(0, 0, 1))
        let lean = simd_quatf(angle: launching ? 0 : -0.23, axis: SIMD3(1, 0, 0))
        let tumble = simd_quatf(angle: twist * (tinted ? -8.6 : 9.7), axis: simd_normalize(SIMD3<Float>(1, 0.55, 0.35)))
        let iconPose = framing.orientation * lean * tumble * spin * PreviewDiceMesh.face(number).inverse
        mesh.simdOrientation = simd_slerp(mesh.simdOrientation, iconPose, blend)
        mesh.simdScale = SIMD3(repeating: 1 + (size - 1) * blend)
        mesh.simdPosition += (base - mesh.simdPosition) * blend

        let shade = base + framing.orientation.act(SIMD3(0, -0.05 * size, -0.51 * size))
        shadow.simdPosition += (shade - shadow.simdPosition) * blend
        shadow.simdScale = SIMD3(repeating: 1 + (size * 0.85 - 1) * blend)
        shadow.simdOrientation = simd_slerp(shadow.simdOrientation, framing.orientation, blend)
        shadow.opacity = CGFloat(1 - 0.72 * blend)
    }
}
#endif
