import SwiftUI
import UIKit

struct BoardBuilding: Equatable {
    let vertex: Int
    let center: CGPoint
    let city: Bool
    let color: String
    let painted: Bool

    private static let palette = ["#e53935": "red", "#1e88e5": "blue", "#ff9800": "orange", "#f5f5f5": "white",
                                  "#43a047": "green", "#8e24aa": "purple", "#00acc1": "teal", "#795548": "brown"]

    func draw(in context: GraphicsContext, frame: CGRect) {
        let type = city ? "city" : "settlement"
        let shade = Self.palette[color]
        if painted, let image = ThemeArt.asset("themes/tabletop/buildings/\(type)-\(shade ?? "white").webp") {
            // The neutral piece retains its texture and shading in a custom palette.
            var layer = context
            if shade == nil { layer.addFilter(.colorMultiply(Color(hex: color))) }
            ThemeArt.stage(layer, image, in: frame)
        } else {
            let symbol = Text(Image(systemName: city ? "building.2.crop.circle.fill" : "house.circle.fill"))
                .font(.system(size: frame.width * 0.78)).foregroundColor(Color(hex: color))
            context.draw(symbol, at: CGPoint(x: frame.midX, y: frame.minY + frame.height * 0.57))
        }
    }

    @MainActor func image() -> CGImage? {
        let canvas = Canvas { context, size in
            draw(in: context, frame: CGRect(origin: .zero, size: size))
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
        view.configure(fittedSize: fittedSize, tileRadius: tileRadius, orientation: orientation, markers: markers,
                       markerColor: markerColor, select: select)
        view.updateBuildings(buildings, action: action, placed: placedBuilding)
        if context.coordinator.artworkKey != artworkKey, let image = renderArtwork() {
            view.setArtwork(image)
            context.coordinator.artworkKey = artworkKey
        }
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

    private let artwork = CALayer()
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

        layer.addSublayer(artwork)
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

    func configure(fittedSize: CGSize, tileRadius: CGFloat, orientation: BoardOrientation, markers: [BoardMarker],
                   markerColor: UIColor, select: @escaping (Int) -> Void) {
        self.select = select
        guard self.orientation != orientation || self.fittedSize != fittedSize || self.tileRadius != tileRadius ||
                self.markers != markers || self.markerColor != markerColor else { return }
        if self.orientation != orientation {
            self.orientation = orientation
            camera = Camera()
            panStart = nil
            pinch = nil
        }
        self.fittedSize = fittedSize
        self.tileRadius = tileRadius
        self.markers = markers
        self.markerColor = markerColor
        camera = constrained(camera)
        updateLayers()
        updateAccessibility()
    }

    func setArtwork(_ image: CGImage) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        artwork.contents = image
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
            let side = max(16, min(82, tileRadius * (piece.city ? 0.71 : 0.61)))
            if existing?.piece == piece && existing?.layer.bounds.width == side { continue }
            let sprite = existing?.layer ?? CALayer()
            sprite.bounds = CGRect(x: 0, y: 0, width: side, height: side)
            sprite.anchorPoint = CGPoint(x: 0.5, y: 0.74)
            sprite.position = piece.center
            sprite.contents = piece.image()
            sprite.shadowColor = UIColor.black.cgColor
            sprite.shadowOpacity = 0.43
            sprite.shadowRadius = tileRadius * 0.024
            sprite.shadowOffset = CGSize(width: tileRadius * 0.055, height: tileRadius * 0.07)
            if existing == nil { artwork.addSublayer(sprite) }
            buildingLayers[piece.vertex] = (piece, sprite)
            if let lastAction, action > lastAction, placed == piece.vertex {
                let drop = CAKeyframeAnimation(keyPath: "transform.translation.y")
                drop.duration = 0.28
                drop.keyTimes = [0, 0.55, 0.73, 1]
                drop.values = [-0.27 * tileRadius, 0, -0.04 * tileRadius, 0]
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
        artwork.bounds = bounds
        artwork.position = CGPoint(x: bounds.midX + camera.offset.x, y: bounds.midY + camera.offset.y)
        artwork.setAffineTransform(CGAffineTransform(scaleX: camera.zoom, y: camera.zoom))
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
