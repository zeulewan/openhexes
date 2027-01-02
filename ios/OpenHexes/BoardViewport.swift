import SwiftUI
import UIKit

extension GameTheme {
    // The web board uses painted pieces except in Clean Competitive.
    // Also honor the native option to simplify Classic Tabletop.
    var paintedBuildings: Bool { texture != "competitive" && (!classicArtwork || physicalDetails) }
}

struct BuildingIcon: View {
    @Environment(\.gameTheme) private var theme
    let game: Game
    let city: Bool

    var body: some View {
        let color = game.players.first { $0.id == game.seat }?.color.lowercased() ?? "#f5f5f5"
        let building = BoardBuilding(vertex: 0, center: .zero, city: city, color: color, painted: theme.paintedBuildings)
        Canvas { context, size in
            building.draw(in: context, frame: CGRect(origin: .zero, size: size))
        }
    }
}

struct BoardBuilding: Equatable {
    let vertex: Int
    let center: CGPoint
    let city: Bool
    let color: String
    let painted: Bool
    var roofFlag: String?
    var flagPalette: [String] = []

    private static let palette = ["#e53935": "red", "#1e88e5": "blue", "#ff9800": "orange", "#f5f5f5": "white",
                                  "#43a047": "green", "#8e24aa": "purple", "#00acc1": "teal", "#795548": "brown"]

    private static let customPieces: NSCache<NSString, UIImage> = {
        let cache = NSCache<NSString, UIImage>()
        cache.countLimit = 64
        return cache
    }()

    static func road(_ color: String) -> UIImage? {
        let key = "road:" + color
        let lower = color.lowercased()
        let shades = ["#e53935": "red", "#1e88e5": "blue", "#ff9800": "orange", "#f5f5f5": "ivory"]
        if let shade = shades[lower] { return ThemeArt.asset("themes/tabletop/chart/\(shade).png") }
        if let cached = customPieces.object(forKey: key as NSString) { return cached }
        let original = ThemeArt.asset("themes/tabletop/chart/ivory.png")
        guard let source = original?.cgImage, let pigment = UInt32(lower.dropFirst(), radix: 16),
              let tinted = tint(source, pigment: pigment) else { return original }
        let result = UIImage(cgImage: tinted)
        customPieces.setObject(result, forKey: key as NSString)
        return result
    }

    private func paintedPiece() -> UIImage? {
        let type = city ? "city" : "settlement"
        let shade = Self.palette[color]
        let key = "\(type):\(color)" as NSString
        if let cached = Self.customPieces.object(forKey: key) { return cached }
        let image = ThemeArt.asset("themes/tabletop/buildings/\(type)-\(shade ?? "white").webp")
        guard shade == nil, let source = image?.cgImage,
              let pigment = UInt32(color.trimmingCharacters(in: CharacterSet(charactersIn: "#")), radix: 16),
              let tinted = Self.tint(source, pigment: pigment) else { return image }
        let result = UIImage(cgImage: tinted)
        Self.customPieces.setObject(result, forKey: key)
        return result
    }

    // Match buildingArt.js. Repaint only the light, neutral walls and roofs,
    // leaving the timber, masonry, shadows and transparent edges intact.
    private static func tint(_ source: CGImage, pigment: UInt32) -> CGImage? {
        let width = source.width, height = source.height
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let bitmap = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                                     bytesPerRow: 4 * width, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
              let pixels = bitmap.data?.assumingMemoryBound(to: UInt8.self) else { return nil }
        bitmap.draw(source, in: CGRect(x: 0, y: 0, width: width, height: height))
        let channels = [16, 8, 0].map { Double(pigment >> $0 & 255) }
        for i in stride(from: 0, to: 4 * width * height, by: 4) {
            let alpha = Double(pixels[i + 3])
            guard alpha > 0 else { continue }
            let r = Double(pixels[i]) / alpha, g = Double(pixels[i + 1]) / alpha, b = Double(pixels[i + 2]) / alpha
            let light = 0.2126 * r + 0.7152 * g + 0.0722 * b
            let chroma = max(r, g, b) - min(r, g, b)
            guard light > 0.4, chroma < 0.28 else { continue }
            let mix = min(1, (0.28 - chroma) / 0.16) * min(1, (light - 0.4) / 0.25)
            let shine = max(0, light - 0.78) * 116
            for channel in 0..<3 {
                let original = Double(pixels[i + channel])
                let tinted = (channels[channel] * (0.52 + 0.53 * light) + shine) * alpha / 255
                pixels[i + channel] = UInt8(min(alpha, original + (tinted - original) * mix).rounded())
            }
        }
        return bitmap.makeImage()
    }

    func draw(in context: GraphicsContext, frame: CGRect) {
        if painted, let image = paintedPiece() {
            ThemeArt.stage(context, image, in: frame)
        } else {
            drawVector(in: context, frame: frame)
        }
    }

    // The same gables, walls, eaves and doorways as the SVGs in boardView.js.
    private func drawVector(in context: GraphicsContext, frame: CGRect) {
        var ink = context
        let scale = min(frame.width, frame.height) / (city ? 74 : 56)
        ink.translateBy(x: frame.midX, y: frame.midY)
        ink.scaleBy(x: scale, y: scale)
        ink.translateBy(x: city ? -4 : -1, y: city ? 11 : 6.5)
        let outline = Color(hex: "16191c")
        let pigment = Color(hex: color)

        func polygon(_ points: (CGFloat, CGFloat)...) -> Path {
            Path { path in
                path.addLines(points.map { CGPoint(x: $0.0, y: $0.1) })
                path.closeSubpath()
            }
        }
        func face(_ path: Path, _ shade: Color, _ amount: Double, border: CGFloat = 0) {
            ink.fill(path, with: .color(pigment))
            ink.fill(path, with: .color(shade.opacity(amount)))
            if border > 0 {
                ink.stroke(path, with: .color(outline), style: StrokeStyle(lineWidth: border, lineJoin: .round))
            }
        }
        func base(_ path: Path) { face(path, outline, 1, border: 4.6) }
        func wall(_ path: Path) { face(path, Color(hex: "304455"), 0.06) }
        func side(_ path: Path) { face(path, Color(hex: "26303a"), 0.47) }
        func roof(_ path: Path) { face(path, Color(hex: "394c61"), 0.32, border: 1.4) }
        func detail(_ path: Path) { face(path, Color(hex: "1c1a16"), 0.71, border: 1) }
        if city {
            base(polygon((-30, 0), (-18, -15), (-8, -19), (-8, -22), (6, -39), (21, -45), (38, -26),
                         (35, -21), (35, 10), (20, 21), (3, 17), (-7, 23), (-27, 18), (-27, 1)))
            wall(polygon((-6, -22), (6, -36), (20, -21), (20, 19), (-6, 13)))
            side(polygon((20, -21), (35, -26), (35, 10), (20, 19)))
            roof(polygon((-9, -23), (6, -39), (21, -45), (38, -26), (20, -20), (6, -36), (-6, -20)))
            detail(polygon((0, -18), (6, -16.5), (6, -10.5), (0, -12)))
            detail(polygon((10, -15), (16, -13.5), (16, -7.5), (10, -9)))
            detail(polygon((9, 3), (16, 4.5), (16, 17.5), (9, 16)))
            detail(polygon((25, -9), (30, -11), (30, -5), (25, -3)))
            wall(polygon((-27, 0), (-18, -12), (-7, 0), (-7, 21), (-27, 17)))
            side(polygon((-7, 0), (3, -6), (3, 16), (-7, 21)))
            roof(polygon((-30, 0), (-18, -15), (-6, -19), (8, -6), (-7, 0), (-18, -12), (-27, 2)))
            detail(polygon((-21, 18), (-21, 7), (-14, 8.5), (-14, 19.5)))
        } else {
            base(polygon((-24, -4), (-8, -25), (8, -31), (26, -12), (23, -9), (23, 9), (8, 18), (-21, 11), (-21, -3)))
            wall(polygon((-21, -4), (-8, -21), (8, -5), (8, 17), (-21, 10)))
            side(polygon((8, -5), (23, -11), (23, 9), (8, 17)))
            roof(polygon((-24, -4), (-8, -25), (8, -31), (26, -12), (8, -5), (-8, -21), (-21, -2)))
            detail(polygon((-14, 12), (-14, 1), (-7, 2.6), (-7, 13.6)))
            detail(polygon((-1, 0), (4, 1), (4, 6), (-1, 5)))
            detail(polygon((13, -1), (18, -3), (18, 2), (13, 4)))
        }
    }

    @MainActor func image() -> CGImage? {
        let canvas = ZStack(alignment: .topTrailing) {
            Canvas { context, size in
                draw(in: context, frame: CGRect(origin: .zero, size: size))
            }
            if let roofFlag {
                let height: CGFloat = city ? 14 : 17
                HStack(alignment: .top, spacing: 0) {
                    Capsule().fill(Color(hex: "26313b")).frame(width: 3, height: 2 * height)
                    PlayerBanner(flag: roofFlag, palette: flagPalette, color: .clear, height: height)
                }
                .opacity(0.95)
                .padding(1)
            }
        }
        let renderer = ImageRenderer(content: canvas.frame(width: 100, height: 100))
        renderer.scale = 3
        return renderer.cgImage
    }
}

struct BoardMarker: Equatable {
    enum Kind { case point, tile, seaTile, ship, movableShip, origin }

    let id: Int
    let point: CGPoint
    let label: String
    let kind: Kind
}

struct BoardViewport<ArtworkKey: Equatable>: UIViewRepresentable {
    let artworkKey: ArtworkKey
    let size: CGSize
    let canvasRadius: CGFloat
    let canvasOffset: CGPoint
    let ocean: CGImage?
    let fittedSize: CGSize
    let tileRadius: CGFloat
    let orientation: BoardOrientation
    let buildings: [BoardBuilding]
    let action: Int
    let placedBuilding: Int?
    let markers: [BoardMarker]
    let markerColor: UIColor
    let select: (Int) -> Void
    let renderArtwork: () -> CGImage?

    final class Coordinator {
        var artworkKey: ArtworkKey?
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> BoardCameraView {
        BoardCameraView()
    }

    func updateUIView(_ view: BoardCameraView, context: Context) {
        view.setOcean(ocean)
        view.configure(fittedSize: fittedSize, tileRadius: tileRadius, canvasOffset: canvasOffset,
                       orientation: orientation, markers: markers, markerColor: markerColor, select: select)
        if context.coordinator.artworkKey != artworkKey, let image = renderArtwork() {
            view.setArtwork(image, size: size, radius: canvasRadius)
            context.coordinator.artworkKey = artworkKey
        }
        view.updateBuildings(buildings, action: action, placed: placedBuilding)
    }
}

final class BoardCameraView: UIView, UIGestureRecognizerDelegate {
    private struct Camera {
        var zoom: CGFloat = 1
        var offset = CGPoint.zero
    }

    private struct Pinch {
        let camera: Camera
        let anchor: CGPoint
    }

    private final class AccessibleMarker: UIAccessibilityElement {
        var activate: (() -> Void)?

        override func accessibilityActivate() -> Bool {
            guard let activate else { return false }
            activate()
            return true
        }
    }

    private let chart = CALayer()
    private let ocean = CALayer()
    private var oceanAspect: CGFloat = 1
    private let waterEdges = [CALayer(), CALayer()]
    private let artwork = CALayer()
    private var renderedRadius: CGFloat = 1
    private var canvasOffset = CGPoint.zero
    private var buildingLayers: [Int: (piece: BoardBuilding, layer: CALayer)] = [:]
    private var lastAction: Int?
    private let markerLayer = CAShapeLayer()
    private let originLayer = CAShapeLayer()
    private let tileTargetHalo = CAShapeLayer()
    private let tileTargetOutline = CAShapeLayer()
    private var fittedSize = CGSize.zero
    private var tileRadius: CGFloat = 1
    private var orientation = BoardOrientation.original
    private var markers: [BoardMarker] = []
    private var markerColor = UIColor.clear
    private var select: (Int) -> Void = { _ in }
    private var camera = Camera()
    private var pinch: Pinch?
    private var panStart: Camera?

    init() {
        super.init(frame: .zero)
        clipsToBounds = true
        isAccessibilityElement = false
        accessibilityContainerType = .semanticGroup

        // The viewport clips the whole chart. Mirror the water at its sides
        // so the dock can reveal more sea without stretching the texture.
        layer.addSublayer(chart)
        for water in [ocean] + waterEdges {
            water.contentsGravity = .resizeAspectFill
            chart.addSublayer(water)
        }
        chart.addSublayer(artwork)
        markerLayer.fillColor = UIColor.black.withAlphaComponent(0.53).cgColor
        markerLayer.lineWidth = 1.8
        layer.addSublayer(markerLayer)
        for outline in [tileTargetHalo, tileTargetOutline] {
            outline.fillColor = nil
            outline.lineJoin = .round
            layer.addSublayer(outline)
        }
        tileTargetHalo.strokeColor = UIColor.black.withAlphaComponent(0.64).cgColor
        tileTargetHalo.lineWidth = 3.6
        tileTargetOutline.lineWidth = 1.6
        originLayer.fillColor = nil
        originLayer.strokeColor = UIColor.systemYellow.cgColor
        originLayer.lineWidth = 2.5
        layer.addSublayer(originLayer)

        let pan = UIPanGestureRecognizer(target: self, action: #selector(didPan(_:)))
        pan.maximumNumberOfTouches = 1
        pan.delegate = self
        let pinch = UIPinchGestureRecognizer(target: self, action: #selector(didPinch(_:)))
        pinch.delegate = self
        let tap = UITapGestureRecognizer(target: self, action: #selector(didTap(_:)))
        tap.require(toFail: pan)
        let zoom = UITapGestureRecognizer(target: self, action: #selector(didDoubleTap(_:)))
        zoom.numberOfTapsRequired = 2
        zoom.delegate = self
        [pan, pinch, tap, zoom].forEach(addGestureRecognizer)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("UIKit archive initialization is unavailable") }

    func configure(fittedSize: CGSize, tileRadius: CGFloat, canvasOffset: CGPoint, orientation: BoardOrientation,
                   markers: [BoardMarker], markerColor: UIColor, select: @escaping (Int) -> Void) {
        self.select = select
        guard self.orientation != orientation || self.fittedSize != fittedSize || self.tileRadius != tileRadius ||
                self.canvasOffset != canvasOffset || self.markers != markers || self.markerColor != markerColor else { return }
        if self.orientation != orientation {
            self.orientation = orientation
            camera = Camera()
            panStart = nil
            pinch = nil
        }
        self.fittedSize = fittedSize
        self.tileRadius = tileRadius
        self.canvasOffset = canvasOffset
        self.markers = markers
        self.markerColor = markerColor
        camera = constrained(camera)
        updateLayers()
        updateAccessibility()
    }

    func setOcean(_ image: CGImage?) {
        guard ocean.contents as AnyObject? !== image else { return }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        ocean.contents = image
        for edge in waterEdges { edge.contents = image }
        oceanAspect = image.map { CGFloat($0.width) / CGFloat($0.height) } ?? 1
        positionWater()
        CATransaction.commit()
    }

    private func positionWater() {
        // Reveal the rest of the panorama before resorting to mirrored edges.
        let size = artwork.bounds.size
        let width = max(size.width, size.height * oceanAspect)
        ocean.bounds = CGRect(x: 0, y: 0, width: width, height: size.height)
        ocean.position = artwork.position
        for (i, edge) in waterEdges.enumerated() {
            edge.bounds = ocean.bounds
            edge.position = CGPoint(x: ocean.position.x + (i == 0 ? -width : width), y: ocean.position.y)
            edge.setAffineTransform(CGAffineTransform(scaleX: -1, y: 1))
        }
    }

    func setArtwork(_ image: CGImage, size: CGSize, radius: CGFloat) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        renderedRadius = radius
        artwork.bounds = CGRect(origin: .zero, size: size)
        chart.bounds = artwork.bounds
        artwork.position = CGPoint(x: size.width / 2, y: size.height / 2)
        positionWater()
        artwork.contents = image
        updateLayers()
        CATransaction.commit()
    }

    // Houses are children of the map layer. Pinching and panning transform the
    // whole board together, without repeatedly rasterizing the island.
    func updateBuildings(_ buildings: [BoardBuilding], action: Int, placed: Int?) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        defer {
            lastAction = action
            CATransaction.commit()
        }
        let visible = Set(buildings.map(\.vertex))
        for id in buildingLayers.keys where !visible.contains(id) {
            buildingLayers.removeValue(forKey: id)?.layer.removeFromSuperlayer()
        }
        for piece in buildings {
            let existing = buildingLayers[piece.vertex]
            let side = max(16, min(82, renderedRadius * (piece.city ? 0.71 : 0.61)))
            if existing?.piece == piece && existing?.layer.bounds.width == side { continue }
            let sprite = existing?.layer ?? CALayer()
            sprite.bounds = CGRect(x: 0, y: 0, width: side, height: side)
            sprite.anchorPoint = CGPoint(x: 0.5, y: 0.74)
            sprite.position = piece.center
            sprite.contents = piece.image()
            sprite.shadowColor = UIColor.black.cgColor
            sprite.shadowOpacity = 0.43
            sprite.shadowRadius = renderedRadius * 0.024
            sprite.shadowOffset = CGSize(width: renderedRadius * 0.055, height: renderedRadius * 0.07)
            if existing == nil { artwork.addSublayer(sprite) }
            buildingLayers[piece.vertex] = (piece, sprite)
            if let lastAction, action > lastAction, placed == piece.vertex, existing?.piece.city != piece.city {
                let drop = CAKeyframeAnimation(keyPath: "transform.translation.y")
                drop.duration = 0.28
                drop.keyTimes = [0, 0.55, 0.73, 1]
                drop.values = [-0.27 * renderedRadius, 0, -0.04 * renderedRadius, 0]
                drop.timingFunctions = [CAMediaTimingFunction(name: .easeIn), CAMediaTimingFunction(name: .easeOut),
                                        CAMediaTimingFunction(name: .easeIn)]
                sprite.add(drop, forKey: "settle")
            }
        }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        camera = constrained(camera)
        updateLayers()
        updateAccessibility()
    }

    override func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        if gestureRecognizer is UIPanGestureRecognizer { return camera.zoom > 1 && pinch == nil }
        if let tap = gestureRecognizer as? UITapGestureRecognizer {
            return tap.numberOfTapsRequired == 2 ? markers.isEmpty : !markers.isEmpty
        }
        return true
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        // Keep single-tap placement responsive and never interpret two placements as a zoom.
        if let tap = gestureRecognizer as? UITapGestureRecognizer, tap.numberOfTapsRequired == 2 {
            return markers.isEmpty
        }
        return true
    }

    @objc private func didDoubleTap(_ gesture: UITapGestureRecognizer) {
        let point = gesture.location(in: self)
        camera = camera.zoom > 1 ? Camera() : constrained(Camera(
            zoom: 2, offset: CGPoint(x: bounds.midX - point.x, y: bounds.midY - point.y)
        ))
        updateLayers()
        updateAccessibility()
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                           shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool {
        (gestureRecognizer is UIPinchGestureRecognizer && otherGestureRecognizer is UIPanGestureRecognizer) ||
        (gestureRecognizer is UIPanGestureRecognizer && otherGestureRecognizer is UIPinchGestureRecognizer)
    }

    @objc private func didPinch(_ gesture: UIPinchGestureRecognizer) {
        switch gesture.state {
        case .began:
            panStart = nil
            pinch = Pinch(camera: camera, anchor: gesture.location(in: self))
        case .changed:
            guard let pinch, gesture.numberOfTouches >= 2 else { return }
            let zoom = min(4, max(1, pinch.camera.zoom * gesture.scale))
            let ratio = zoom / pinch.camera.zoom
            let current = gesture.location(in: self)
            let offset = CGPoint(
                x: current.x - bounds.midX - (pinch.anchor.x - bounds.midX - pinch.camera.offset.x) * ratio,
                y: current.y - bounds.midY - (pinch.anchor.y - bounds.midY - pinch.camera.offset.y) * ratio
            )
            camera = constrained(Camera(zoom: zoom, offset: offset))
            updateLayers()
        case .ended, .cancelled, .failed:
            pinch = nil
            updateAccessibility()
        default:
            break
        }
    }

    @objc private func didPan(_ gesture: UIPanGestureRecognizer) {
        switch gesture.state {
        case .began:
            if pinch == nil { panStart = camera }
        case .changed:
            guard let start = panStart else { return }
            let translation = gesture.translation(in: self)
            camera = constrained(Camera(zoom: start.zoom,
                                        offset: CGPoint(x: start.offset.x + translation.x,
                                                        y: start.offset.y + translation.y)))
            updateLayers()
        case .ended, .cancelled, .failed:
            panStart = nil
            updateAccessibility()
        default:
            break
        }
    }

    @objc private func didTap(_ gesture: UITapGestureRecognizer) {
        let tap = gesture.location(in: self)
        let radius = tileRadius * camera.zoom
        var closest: Int?
        var threshold = min(29, max(22, radius * 0.55))
        for marker in markers {
            let point = project(marker.point)
            if marker.kind == .tile || marker.kind == .seaTile {
                if hexPath(center: point, radius: radius, orientation: orientation).contains(tap) {
                    select(marker.id)
                    return
                }
                continue
            }
            guard bounds.contains(point) else { continue }
            let distance = hypot(tap.x - point.x, tap.y - point.y)
            if distance < threshold {
                // Tapping the selected ship must not move it to a nearby edge.
                closest = marker.kind == .origin ? nil : marker.id
                threshold = distance
            }
        }
        if let closest { select(closest) }
    }

    private func constrained(_ camera: Camera) -> Camera {
        guard camera.zoom > 1 else { return Camera() }
        let xLimit = max(0, (fittedSize.width * camera.zoom - bounds.width) / 2)
        let yLimit = max(0, (fittedSize.height * camera.zoom - bounds.height) / 2)
        return Camera(zoom: camera.zoom,
                      offset: CGPoint(x: min(xLimit, max(-xLimit, camera.offset.x)),
                                      y: min(yLimit, max(-yLimit, camera.offset.y))))
    }

    private func project(_ point: CGPoint) -> CGPoint {
        CGPoint(x: bounds.midX + (point.x - bounds.midX) * camera.zoom + camera.offset.x,
                y: bounds.midY + (point.y - bounds.midY) * camera.zoom + camera.offset.y)
    }

    private func updateLayers() {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        // Apply one transform to all painted layers, including the open sea.
        let scale = camera.zoom * tileRadius / renderedRadius
        // The asymmetric port clearance can move the map center slightly.
        // Apply it to the common layer so its vertices stay on the tap targets.
        chart.position = CGPoint(x: bounds.midX + camera.offset.x + camera.zoom * canvasOffset.x,
                                 y: bounds.midY + camera.offset.y + camera.zoom * canvasOffset.y)
        chart.setAffineTransform(CGAffineTransform(scaleX: scale, y: scale))
        markerLayer.frame = bounds
        markerLayer.strokeColor = markerColor.cgColor
        tileTargetHalo.frame = bounds
        tileTargetOutline.frame = bounds
        tileTargetOutline.strokeColor = markerColor.cgColor
        originLayer.frame = bounds
        originLayer.path = nil
        let points = CGMutablePath()
        let tiles = CGMutablePath()
        let radius = tileRadius * camera.zoom
        let dotRadius = max(4, min(9, radius * 0.16))
        let visibleTileCenters = bounds.insetBy(dx: -radius, dy: -radius)
        for marker in markers {
            let point = project(marker.point)
            switch marker.kind {
            case .tile, .seaTile:
                if visibleTileCenters.contains(point) {
                    // Pirate targets stay inside the ring of occupied edges.
                    let fraction: CGFloat = marker.kind == .seaTile ? 0.69 : 0.89
                    tiles.addPath(hexPath(center: point, radius: radius * fraction, orientation: orientation).cgPath)
                }
            case .point:
                if bounds.contains(point) {
                    points.addEllipse(in: CGRect(x: point.x - dotRadius, y: point.y - dotRadius,
                                                 width: dotRadius * 2, height: dotRadius * 2))
                }
            case .ship:
                if bounds.contains(point) {
                    // A little upright sail distinguishes a ship target from a road dot.
                    let r = max(5, min(13, radius * 0.24))
                    points.move(to: CGPoint(x: point.x, y: point.y - r))
                    points.addLine(to: CGPoint(x: point.x + r * 0.94, y: point.y + r * 0.72))
                    points.addLine(to: CGPoint(x: point.x - r * 0.94, y: point.y + r * 0.72))
                    points.closeSubpath()
                }
            case .movableShip, .origin:
                // Keep the ship visible inside its ring, including while zooming.
                let r = max(6, radius * 0.35)
                let rect = CGRect(x: point.x - r, y: point.y - r, width: r * 2, height: r * 2)
                tiles.addEllipse(in: rect)
                if marker.kind == .origin { originLayer.path = CGPath(ellipseIn: rect, transform: nil) }
            }
        }
        markerLayer.path = points
        tileTargetHalo.path = tiles
        tileTargetOutline.path = tiles
        CATransaction.commit()
    }

    private func updateAccessibility() {
        accessibilityElements = markers.compactMap { marker -> AccessibleMarker? in
            guard marker.kind != .origin else { return nil }
            let point = project(marker.point)
            guard bounds.contains(point) else { return nil }
            let element = AccessibleMarker(accessibilityContainer: self)
            element.accessibilityLabel = marker.label
            element.accessibilityIdentifier = "board-target-\(marker.id)"
            element.accessibilityTraits = .button
            let half = min(22, max(12, tileRadius * camera.zoom * 0.45))
            element.accessibilityFrameInContainerSpace = CGRect(x: point.x - half, y: point.y - half,
                                                               width: half * 2, height: half * 2).intersection(bounds)
            element.activate = { [weak self] in self?.select(marker.id) }
            return element
        }
    }
}
