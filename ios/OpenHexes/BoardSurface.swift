import SwiftUI

extension Color {
    init(hex: String) {
        let clean = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        let value = UInt32(clean, radix: 16) ?? 0x9eaeb1
        self.init(red: Double(value >> 16 & 255) / 255, green: Double(value >> 8 & 255) / 255,
                  blue: Double(value & 255) / 255)
    }
}

enum Terrain: String, CaseIterable, Identifiable {
    case wood, brick, sheep, wheat, ore, desert, gold

    static let resources: [Self] = [.wood, .brick, .sheep, .wheat, .ore]
    var id: String { rawValue }

    var name: String {
        switch self {
        case .wood: "Wood"
        case .brick: "Brick"
        case .sheep: "Sheep"
        case .wheat: "Wheat"
        case .ore: "Ore"
        case .desert: "Desert"
        case .gold: "Gold"
        }
    }

    var icon: String {
        switch self {
        case .wood: "tree.fill"
        case .brick: "square.stack.3d.up.fill"
        case .sheep: "leaf.fill"
        case .wheat: "camera.macro"
        case .ore: "mountain.2.fill"
        case .desert: "sun.max.fill"
        case .gold: "sparkle"
        }
    }
}

// Turn the whole island clockwise by half a hex corner step. The island
// now points north and south, while the individual terrain hexes have flat tops.
enum BoardOrientation {
    case original, upright

    var radians: Double { self == .upright ? .pi / 6 : 0 }

    var halfTile: CGSize {
        let apothem = sqrt(3.0) / 2
        return self == .upright ? CGSize(width: 1, height: apothem) : CGSize(width: apothem, height: 1)
    }
}

func hexPath(center: CGPoint, radius: CGFloat, orientation: BoardOrientation = .original) -> Path {
    Path { path in
        for corner in 0..<6 {
            let angle = Double(corner) * .pi / 3 - .pi / 6 + orientation.radians
            let point = CGPoint(x: center.x + radius * cos(angle), y: center.y + radius * sin(angle))
            if corner == 0 { path.move(to: point) } else { path.addLine(to: point) }
        }
        path.closeSubpath()
    }
}

private struct BoardPortArtwork {
    let boat: UIImage?
    let tallSail: Bool
    let labelSize: CGFloat

    init(theme: GameTheme, labelSize: CGFloat) {
        tallSail = theme.skeuomorphic
        let path = tallSail ? "themes/tabletop/chart/sail.png" : "themes/\(theme.texture)/port-boat.webp"
        boat = theme.texture == "competitive" ? nil : ThemeArt.asset(path)
        self.labelSize = labelSize
    }

    func signFont(at radius: CGFloat) -> CGFloat {
        min(labelSize, max(6, radius * 0.25))
    }

    func size(at radius: CGFloat, bayScale: CGFloat? = nil) -> CGSize {
        if let boat {
            // A navigable bay has to fit the artwork even on very dense maps.
            let side = bayScale.map { radius * 0.66 * $0 } ?? max(17, radius * 0.69)
            if tallSail { return CGSize(width: side * 1.10, height: side * 1.22) }
            let scale = side / max(boat.size.width, boat.size.height)
            return CGSize(width: boat.size.width * scale, height: boat.size.height * scale)
        }
        if let bayScale {
            return CGSize(width: radius * 0.70 * bayScale, height: radius * 0.44 * bayScale)
        }
        let font = signFont(at: radius)
        return CGSize(width: max(radius * 0.70, font * 1.85 + 8), height: max(14, font + 6))
    }
}

private struct BoardPortPosition {
    let port: Game.Board.Port
    let shore: CGPoint
    let normal: CGPoint
    let sea: Int?
    let landing: Game.Board.Landing?

    init?(port: Game.Board.Port, board: Game.Board, rotation: CGAffineTransform, compact: Bool) {
        guard board.edges.indices.contains(port.edge) else { return nil }
        let edge = board.edges[port.edge]
        guard board.vertices.indices.contains(edge.a), board.vertices.indices.contains(edge.b) else { return nil }
        let a = board.vertices[edge.a]
        let b = board.vertices[edge.b]
        let shore = CGPoint(x: (a.x + b.x) / 2, y: (a.y + b.y) / 2)
        let dx = port.x - shore.x
        let dy = port.y - shore.y
        let length = hypot(dx, dy)
        guard length > 0 else { return nil }
        self.port = port
        // Rotate the shoreline and outward vector before measuring clearance
        // against the upright artwork. A dock still terminates at each vertex.
        self.shore = shore.applying(rotation)
        normal = CGPoint(x: dx / length, y: dy / length).applying(rotation)
        sea = edge.seas?.first
        if compact, let dock = board.coast?.landing {
            landing = Game.Board.Landing(offset: min(0.56, dock.offset), width: dock.width, reach: dock.reach)
        } else { landing = board.coast?.landing }
    }

    func frame(at shoreline: CGPoint, artworkSize: CGSize, radius: CGFloat, bay: Game.Board.Landing? = nil) -> CGRect {
        let halfWidth = artworkSize.width / 2
        let halfHeight = artworkSize.height / 2
        let minimum = abs(normal.x) * halfWidth + abs(normal.y) * halfHeight + 2
        let clearance = bay.map { CGFloat($0.offset) * radius } ?? max(minimum, (landing?.offset ?? 0) * radius)
        return CGRect(x: shoreline.x + normal.x * clearance - halfWidth,
                      y: shoreline.y + normal.y * clearance - halfHeight,
                      width: artworkSize.width, height: artworkSize.height)
    }

    func layout(at shore: CGPoint, scale: CGFloat, portArtwork: BoardPortArtwork,
                docks: [Int: [BoardPortPosition]]) -> (frame: CGRect, landing: Game.Board.Landing?) {
        guard let id = sea, let berths = docks[id] else {
            return (frame(at: shore, artworkSize: portArtwork.size(at: scale), radius: scale), landing)
        }
        // Match the web board's offsets from the water hex center. A shared
        // bay fits up to three ports around the pirate, with two docks each.
        let shared = berths.count > 1
        let size = portArtwork.size(at: scale, bayScale: shared ? 0.62 : 0.88)
        let bay = Game.Board.Landing(offset: sqrt(3.0) / 2 - (shared ? 0.40 : 0.24),
                                     width: shared ? 0.16 : 0.18, reach: shared ? 0.32 : 0.36)
        return (frame(at: shore, artworkSize: size, radius: scale, bay: bay), bay)
    }
}

private struct BoardCoordinates {
    let board: Game.Board
    let size: CGSize
    let center: CGPoint
    let scale: CGFloat
    let fittedSize: CGSize
    let ports: [BoardPortPosition]
    let docks: [Int: [BoardPortPosition]]
    let portArtwork: BoardPortArtwork

    let orientation: BoardOrientation
    private let rotation: CGAffineTransform

    init(board: Game.Board, size: CGSize, portArtwork: BoardPortArtwork, seafaring: Bool,
         orientation: BoardOrientation = .original, margin: CGFloat = 2, controls: [CGRect] = []) {
        let rotation = CGAffineTransform(rotationAngle: orientation.radians)
        let half = orientation.halfTile
        // Rotating the old rectangular bounds would add empty triangular
        // corners. Fit each transformed tile, including the playable sea ring.
        func includeHex(_ bounds: CGRect, _ tile: Game.Board.Tile) -> CGRect {
            let center = CGPoint(x: tile.x, y: tile.y).applying(rotation)
            return bounds.union(CGRect(x: center.x - half.width, y: center.y - half.height,
                                       width: half.width * 2, height: half.height * 2))
        }
        let land = board.tiles.reduce(CGRect.null, includeHex)
        // All the outside edges are playable. Fit the ring and the width of
        // a sail on its boundary before any pieces are placed or moved.
        let sea = seafaring ? board.sea ?? [] : []
        let area = sea.isEmpty ? land : sea.reduce(land, includeHex).insetBy(dx: -0.32, dy: -0.32)
        let b = board.bounds
        let content = area.isNull
            ? CGRect(x: b.minX, y: b.minY, width: b.maxX - b.minX, height: b.maxY - b.minY).applying(rotation)
            : area
        let center = CGPoint(x: content.midX, y: content.midY)
        let compact = !controls.isEmpty && orientation == .upright && sea.isEmpty
        let ports = board.ports.compactMap {
            BoardPortPosition(port: $0, board: board, rotation: rotation, compact: compact)
        }
        var docks: [Int: [BoardPortPosition]] = [:]
        for port in ports {
            if let id = port.sea, sea.indices.contains(id) { docks[id, default: []].append(port) }
        }

        func fit(at radius: CGFloat) -> (half: CGSize, shift: CGFloat) {
            var width = content.width * radius / 2
            var top = content.height * radius / 2
            var bottom = top
            if !ports.isEmpty && sea.isEmpty {
                let artworkSize = portArtwork.size(at: radius)
                for port in ports {
                    let relativeShore = CGPoint(x: (port.shore.x - center.x) * radius, y: (port.shore.y - center.y) * radius)
                    let frame = port.frame(at: relativeShore, artworkSize: artworkSize, radius: radius)
                    width = max(width, -frame.minX, frame.maxX)
                    top = max(top, -frame.minY)
                    bottom = max(bottom, frame.maxY)
                }
            }
            // Account for the single top sail and paired lower sails. Their
            // extents differ even when the island itself is symmetric.
            guard compact else { return (CGSize(width: width, height: max(top, bottom)), 0) }
            return (CGSize(width: width, height: (top + bottom) / 2), (top - bottom) / 2)
        }

        let verticalMargin = compact ? max(5, margin) : margin
        let available = CGSize(width: max(0, size.width / 2 - margin), height: max(0, size.height / 2 - verticalMargin))
        func fits(_ radius: CGFloat) -> Bool {
            let extent = fit(at: radius)
            guard extent.half.width <= available.width && extent.half.height <= available.height else { return false }
            guard !controls.isEmpty else { return true }
            // Use the same upright artwork frames as rendering. The corners are
            // usually empty, so only reduce the fit for a real collision.
            for port in ports {
                let shore = CGPoint(x: size.width / 2 + (port.shore.x - center.x) * radius,
                                    y: size.height / 2 + extent.shift + (port.shore.y - center.y) * radius)
                let boat = port.layout(at: shore, scale: radius, portArtwork: portArtwork, docks: docks).frame
                if controls.contains(where: { $0.intersects(boat) }) { return false }
            }
            return true
        }

        var upper = max(1, min(available.width * 2 / max(1, content.width), available.height * 2 / max(1, content.height)))
        var lower: CGFloat = 1
        if fits(upper) {
            lower = upper
        } else {
            // Artwork has a minimum point size, so fit the actual port frames at each scale.
            for _ in 0..<14 {
                let candidate = (lower + upper) / 2
                if fits(candidate) { lower = candidate } else { upper = candidate }
            }
        }
        let extent = fit(at: lower)
        self.board = board
        self.rotation = rotation
        self.orientation = orientation
        self.size = size
        self.center = CGPoint(x: center.x, y: center.y - extent.shift / lower)
        self.scale = lower
        self.fittedSize = CGSize(width: extent.half.width * 2, height: extent.half.height * 2)
        self.ports = ports
        self.docks = docks
        self.portArtwork = portArtwork
    }

    func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
        screenPoint(CGPoint(x: x, y: y).applying(rotation))
    }

    private func screenPoint(_ projected: CGPoint) -> CGPoint {
        CGPoint(x: size.width / 2 + (projected.x - center.x) * scale,
                y: size.height / 2 + (projected.y - center.y) * scale)
    }

    func portLayout(_ port: BoardPortPosition) -> (frame: CGRect, landing: Game.Board.Landing?) {
        port.layout(at: screenPoint(port.shore), scale: scale, portArtwork: portArtwork, docks: docks)
    }

    // A playable ship on the port edge must clear the upright sail and its cargo.
    func shipRadius(on edge: Int) -> CGFloat {
        guard let id = board.edges[edge].seas?.first, let berths = docks[id],
              berths.contains(where: { $0.port.edge == edge }) else { return scale }
        return scale * (berths.count > 1 ? 0.75 : 0.95)
    }

    func vertex(_ id: Int) -> CGPoint {
        let vertex = board.vertices[id]
        return point(vertex.x, vertex.y)
    }

    func edge(_ id: Int) -> (CGPoint, CGPoint) {
        let edge = board.edges[id]
        return (vertex(edge.a), vertex(edge.b))
    }

    func midpoint(_ id: Int) -> CGPoint {
        let (a, b) = edge(id)
        return CGPoint(x: (a.x + b.x) / 2, y: (a.y + b.y) / 2)
    }
}

struct BoardSurface: View {
    let game: Game
    let flagPalette: [String]
    let fadedEdges: Bool
    let cornerRadius: CGFloat
    let showRoad: Bool
    let hasCorners: Bool
    let canvasHeight: CGFloat?
    let autoOrient: Bool
    let selection: String?
    let selectedTile: Int?
    let select: (Int) -> Void
    let localize: (String) -> String
    @Environment(\.gameTheme) private var theme
    @ScaledMetric(relativeTo: .caption2) private var labelSize = 12.0
    @Environment(\.displayScale) private var displayScale
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @Environment(\.layoutDirection) private var direction
    @AppStorage(DiceTotalSetting.key) private var showTotal = false

    // In board-local points, inside the device safe area. Keep the dice
    // footprint during rolls so the map never jumps as they land.
    private func cornerFrames(in size: CGSize) -> [CGRect] {
        guard hasCorners else { return [] }
        let trailing: CGFloat = game.event == nil ? 36 : 80
        var frames = [
            CGRect(x: 6, y: 6, width: 84, height: 53),
            CGRect(x: size.width - 7 - trailing, y: 7, width: trailing, height: 36),
            CGRect(x: size.width - (showTotal ? 90 : 68), y: size.height - 34, width: showTotal ? 88 : 66, height: 32)
        ]
        if game.timerSeconds > 0 || game.discardTimerSeconds > 0 {
            frames.append(CGRect(x: 6, y: size.height - 33, width: 65, height: 27))
        }
        guard direction == .rightToLeft else { return frames }
        return frames.map { $0.offsetBy(dx: size.width - 2 * $0.midX, dy: 0) }
    }

    private var rolledNumber: Int? {
        game.phase == "roll" || game.phase == "setup" ? nil : game.dice?.reduce(0, +)
    }

    private struct ArtworkKey: Equatable {
        let board: Game.Board
        let orientation: BoardOrientation
        let roads: [String: Int]
        let ships: [String: Int]
        let occupied: Set<Int>
        let winningRoad: [Int]
        let blindPieces: [Game.HiddenPiece]
        let blindSeat: Int?
        let playerColors: [Int: String]
        let roll: Int?
        let theme: GameTheme
        let fadedEdges: Bool
        let labelSize: Double
        let size: CGSize
        let displayScale: CGFloat
        let tileRadius: CGFloat
    }

    var body: some View {
        let portArtwork = BoardPortArtwork(theme: theme, labelSize: labelSize)
        func coordinates(_ size: CGSize, _ orientation: BoardOrientation) -> BoardCoordinates {
            BoardCoordinates(board: game.board, size: size, portArtwork: portArtwork,
                             seafaring: game.seafaring, orientation: orientation,
                             controls: cornerFrames(in: size))
        }
        // A wide window with a side rail can still have a tall board. Pick
        // the orientation from its resting canvas, never from a moving tray.
        func restingMap(_ size: CGSize) -> BoardCoordinates {
            let upright = autoOrient ? size.height > size.width : theme.uprightBoard
            let preferred = coordinates(size, upright ? .upright : .original)
            guard autoOrient, abs(size.width - size.height) < min(size.width, size.height) * 0.12 else { return preferred }
            let alternate = coordinates(size, upright ? .original : .upright)
            return alternate.scale > preferred.scale * 1.02 ? alternate : preferred
        }
        return GeometryReader { geometry in
            let size = geometry.size
            // Houses and the roads beneath them share one coordinate system for
            // the whole slide, including the first and last resting frames.
            let canvas = restingMap(CGSize(width: size.width, height: canvasHeight ?? size.height))
            let layout = size == canvas.size ? canvas : coordinates(size, canvas.orientation)
            let pieces = buildings(canvas)
            let occupied = Set(pieces.map(\.vertex))
            let key = ArtworkKey(board: game.board, orientation: canvas.orientation,
                                 roads: game.roads, ships: game.ships, occupied: occupied,
                                 winningRoad: showRoad ? game.winningRoad : [],
                                 blindPieces: game.blind ?? [], blindSeat: game.blind?.isEmpty == false ? game.seat : nil,
                                 playerColors: Dictionary(uniqueKeysWithValues: game.players.map { ($0.id, $0.color) }),
                                 roll: rolledNumber, theme: theme, fadedEdges: fadedEdges,
                                 labelSize: labelSize, size: canvas.size, displayScale: displayScale, tileRadius: canvas.scale)
            BoardViewport(artworkKey: key, size: canvas.size, canvasRadius: canvas.scale,
                          canvasOffset: CGPoint(x: (canvas.center.x - layout.center.x) * layout.scale,
                                                y: (canvas.center.y - layout.center.y) * layout.scale),
                          ocean: ThemeArt.asset("themes/\(theme.texture)/\(theme.ocean).webp")?.cgImage,
                          fittedSize: layout.fittedSize, tileRadius: layout.scale,
                          orientation: layout.orientation, buildings: pieces, action: game.actions,
                          placedBuilding: reduceMotion ? nil : game.placedBuilding,
                          markers: markers(layout), markerColor: UIColor(theme.color("token")),
                          select: select) {
                renderArtwork(canvas, occupied: occupied)
            }
            .frame(width: size.width, height: size.height)
        }
        .background(theme.color("seaDeep"))
        .clipShape(RoundedRectangle(cornerRadius: cornerRadius))
        .accessibilityElement(children: .contain)
        .accessibilityLabel(localize("Map"))
        .accessibilityIdentifier("match-board")
    }

    private func renderArtwork(_ layout: BoardCoordinates, occupied: Set<Int>) -> CGImage? {
        let size = layout.size
        guard size.width > 0, size.height > 0 else { return nil }
        let canvas = Canvas { context, _ in
            if game.seafaring { drawSea(context, layout: layout) }
            BoardTerrain(theme: theme, fadedEdges: fadedEdges, seafaring: game.seafaring)
                .draw(context, layout: layout, roll: rolledNumber)
            drawPieces(context, layout: layout, occupied: occupied)
        }
        .frame(width: size.width, height: size.height)
        .environment(\.colorScheme, theme.dark ? .dark : .light)
        let renderer = ImageRenderer(content: canvas)
        renderer.scale = max(displayScale, min(displayScale * 2.5, 3200 / max(size.width, size.height)))
        return renderer.cgImage
    }

    private func markers(_ layout: BoardCoordinates) -> [BoardMarker] {
        guard let selection else { return [] }
        if let from = ShipMove.origin(selection) {
            guard game.board.edges.indices.contains(from),
                  let destinations = game.shipMoves[String(from)], !destinations.isEmpty else { return [] }
            let origin = BoardMarker(id: from, point: layout.midpoint(from), label: "", kind: .origin)
            return [origin] + shipMarkers(destinations, layout: layout, moving: false)
        }
        let choices = selectedTile.map { [$0] } ?? game.choices[selection] ?? []
        let label: String
        switch selection {
        case "ship", "placeShip", "moveShip":
            return shipMarkers(choices, layout: layout, moving: selection == "moveShip")
        case "movePirate":
            guard let sea = game.board.sea else { return [] }
            let prompt = localize("Move the pirate")
            return choices.compactMap { id in
                guard sea.indices.contains(id) else { return nil }
                return BoardMarker(id: id, point: layout.point(sea[id].x, sea[id].y),
                                   label: "\(prompt), \(id + 1)", kind: .seaTile)
            }
        case "placeRoad", "road": label = localize("Road location")
        case "moveRobber": label = localize("Robber location")
        default: label = localize("Building location")
        }
        return choices.compactMap { id in
            let point: CGPoint
            switch selection {
            case "placeRoad", "road":
                guard game.board.edges.indices.contains(id) else { return nil }
                point = layout.midpoint(id)
            case "moveRobber":
                guard let tile = game.board.tiles.first(where: { $0.id == id }) else { return nil }
                point = layout.point(tile.x, tile.y)
            default:
                guard game.board.vertices.indices.contains(id) else { return nil }
                point = layout.vertex(id)
            }
            return BoardMarker(id: id, point: point, label: "\(label), \(id + 1)",
                               kind: selection == "moveRobber" ? .tile : .point)
        }
    }

    private func shipMarkers(_ choices: [Int], layout: BoardCoordinates, moving: Bool) -> [BoardMarker] {
        let prompt = localize(moving ? "Select a ship to move" : "Place your ship")
        return choices.compactMap { id in
            guard game.board.edges.indices.contains(id) else { return nil }
            return BoardMarker(id: id, point: layout.midpoint(id), label: "\(prompt), \(id + 1)",
                               kind: moving ? .movableShip : .ship)
        }
    }
}

// The menu and a match share the same coastline, tile, and harbor artwork.
private struct BoardTerrain {
    let theme: GameTheme
    let fadedEdges: Bool
    let seafaring: Bool

    private func drawCoast(_ context: GraphicsContext, layout: BoardCoordinates) {
        if theme.paintedCoast, let coast = layout.board.coast {
            let path = coast.shape == "classic" && theme.texture == "tabletop"
                ? "themes/tabletop/classic-coast.webp" : "themes/\(theme.texture)/coasts/\(coast.shape).webp"
            if let painting = ThemeArt.asset(path) {
                let scale = theme.texture == "tabletop" ? coast.tabletopScale ?? 1 : 1
                let origin = layout.point(coast.x / scale, coast.y / scale)
                var layer = context
                layer.translateBy(x: origin.x, y: origin.y)
                layer.rotate(by: .radians(layout.orientation.radians))
                let frame = CGRect(x: 0, y: 0, width: coast.width * layout.scale / scale, height: coast.height * layout.scale / scale)
                ThemeArt.stage(layer, painting, in: frame)
                return
            }
        }
        let coast = Path { path in
            for (index, edge) in layout.board.edges.enumerated() where edge.hexes.count == 1 {
                let (a, b) = layout.edge(index)
                path.move(to: a)
                path.addLine(to: b)
            }
        }
        let scale = layout.scale
        context.stroke(coast, with: .color(theme.color("sea").opacity(0.65)),
                       style: StrokeStyle(lineWidth: scale * 0.36, lineCap: .round))
        context.stroke(coast, with: .color(theme.color("shore")),
                       style: StrokeStyle(lineWidth: scale * 0.15, lineCap: .round))
    }

    func draw(_ context: GraphicsContext, layout: BoardCoordinates, roll: Int? = nil) {
        drawCoast(context, layout: layout)
        let radius = layout.scale
        let visible = CGRect(origin: .zero, size: layout.size).insetBy(dx: -radius, dy: -radius)
        for tile in layout.board.tiles {
            let center = layout.point(tile.x, tile.y)
            guard visible.contains(center) else { continue }
            let hidden = seafaring && tile.res == nil
            let blocked = !hidden && layout.board.robber == tile.id && layout.board.robberHidden != true
            ThemeArt.tile(context, theme: theme, terrain: tile.res.flatMap(Terrain.init(rawValue:)),
                          number: hidden ? nil : tile.num, center: center, radius: radius, soft: fadedEdges,
                          highlighted: !hidden && tile.num != nil && tile.num == roll, blocked: blocked, orientation: layout.orientation)
            if hidden {
                let border = hexPath(center: center, radius: radius * 0.89, orientation: layout.orientation)
                context.stroke(border, with: .color(theme.color("token").opacity(0.56)),
                               style: StrokeStyle(lineWidth: radius * 0.034, lineJoin: .round, dash: [radius * 0.11, radius * 0.08]))
                continue
            }
            if blocked {
                drawRobber(context, at: center, radius: radius, desert: tile.res == Terrain.desert.id)
            }
        }
        for port in layout.ports {
            drawPort(port, context: context, layout: layout)
        }
    }

    // Keep the hood clear of buildings on the two lower corners. On the
    // desert there is no number, so the piece can use the center of the tile.
    private func drawRobber(_ context: GraphicsContext, at center: CGPoint, radius: CGFloat, desert: Bool) {
        var ink = context
        ink.translateBy(x: center.x, y: center.y - (desert ? 0 : radius * 0.53))
        if theme.skeuomorphic, let figure = ThemeArt.asset("themes/tabletop/chart/hood.png") {
            let width = radius * (desert ? 0.435 : 0.318)
            let height = width * figure.size.height / figure.size.width
            ink.addFilter(.shadow(color: .black.opacity(0.46), radius: radius * 0.022, x: radius * 0.035, y: radius * 0.04))
            ink.draw(Image(uiImage: figure), in: CGRect(x: -width / 2, y: -height / 2, width: width, height: height))
            return
        }
        let scale = radius * (desert ? 0.018 : 0.0105)
        ink.scaleBy(x: scale, y: scale)
        let hood = Path { path in
            path.move(to: CGPoint(x: -16, y: 20))
            path.addQuadCurve(to: CGPoint(x: -8, y: -2), control: CGPoint(x: -16, y: 5))
            path.addCurve(to: CGPoint(x: 8, y: -2), control1: CGPoint(x: -21, y: -28), control2: CGPoint(x: 21, y: -28))
            path.addQuadCurve(to: CGPoint(x: 16, y: 20), control: CGPoint(x: 16, y: 7))
            path.addQuadCurve(to: CGPoint(x: -16, y: 20), control: CGPoint(x: 0, y: 26))
            path.closeSubpath()
        }
        // A thin outer rim separates the silhouette from dark terrain.
        ink.stroke(hood, with: .color(.white.opacity(0.8)), style: StrokeStyle(lineWidth: 3.5, lineJoin: .round))
        ink.fill(hood, with: .color(.black))
    }

    private func drawPort(_ position: BoardPortPosition, context: GraphicsContext, layout: BoardCoordinates) {
        let port = position.port
        let (frame, metrics) = layout.portLayout(position)
        let center = CGPoint(x: frame.midX, y: frame.midY)
        let radius = layout.scale
        let (a, b) = layout.edge(port.edge)
        let cargo = Terrain(rawValue: port.type)
        if let boat = layout.portArtwork.boat {
            let hull = frame.size
            if let landing = ThemeArt.asset("themes/\(theme.texture)/port-landing.webp") {
                drawLanding(landing, from: a, to: center, hull: hull, radius: radius, metrics: metrics, context: context)
                drawLanding(landing, from: b, to: center, hull: hull, radius: radius, metrics: metrics, context: context)
            } else {
                drawPier(from: a, and: b, to: center, radius: radius, context: context)
            }
            context.draw(Image(uiImage: boat), in: frame)
            if layout.portArtwork.tallSail {
                let ink = Color(hex: "382211")
                let unit = hull.height / 86
                caption("\(port.ratio):1", at: CGPoint(x: center.x, y: center.y - unit * 18),
                        context: context, size: unit * 21.5, color: ink)
                if let cargo, let icon = ThemeArt.resource(cargo, theme: theme) {
                    let badge = CGRect(x: center.x - unit * 17.5, y: center.y - unit * 10.5, width: unit * 35, height: unit * 35)
                    ThemeArt.stage(context, icon, in: badge)
                } else {
                    caption("?", at: CGPoint(x: center.x, y: center.y + unit * 9), context: context, size: unit * 33, color: Color(hex: "174168"))
                }
                return
            }
            let labelY = center.y - hull.height * (cargo == nil ? 0.04 : 0.17)
            let fontSize = max(6, hull.height * 0.27)
            caption("\(port.ratio):1", at: CGPoint(x: center.x, y: labelY), context: context,
                    size: seafaring ? min(fontSize, hull.height * 0.33) : fontSize, color: Color(hex: "3c2920"))
            if let cargo, let icon = ThemeArt.resource(cargo, theme: theme) {
                // A light backing separates the cargo from the painted hull.
                // Keep the badge within the original boat and dock footprint.
                let diameter = hull.height * 0.56
                let badge = CGRect(x: center.x - diameter / 2, y: frame.minY + hull.height * 0.43,
                                   width: diameter, height: diameter)
                let disk = Path(ellipseIn: badge)
                context.fill(disk, with: .color(Color(hex: "fff3d6")))
                context.stroke(disk, with: .color(Color(hex: "54351e")), lineWidth: diameter * 0.065)
                ThemeArt.stage(context, icon, in: badge.insetBy(dx: diameter * 0.04, dy: diameter * 0.04))
            }
        } else {
            drawPier(from: a, and: b, to: center, radius: radius, context: context)
            let fontSize = layout.portArtwork.signFont(at: radius)
            let sign = Path(roundedRect: frame, cornerRadius: min(4, frame.height * 0.30))
            context.fill(sign, with: .color(theme.color("token")))
            context.stroke(sign, with: .color(theme.color(cargo?.id ?? "edge")), lineWidth: min(1.4, frame.height * 0.10))
            var label = center
            if let cargo, let icon = ThemeArt.resource(cargo, theme: theme) {
                let side = min(frame.height * 0.92, frame.width * 0.45)
                let rect = CGRect(x: frame.minX + frame.width * 0.04, y: frame.midY - side / 2, width: side, height: side)
                ThemeArt.stage(context, icon, in: rect)
                label.x += side * 0.54
            }
            caption("\(port.ratio):1", at: label, context: context,
                    size: seafaring ? min(fontSize, frame.width * 0.30) : fontSize, color: theme.color("tokenInk"))
        }
    }

    private func drawLanding(_ image: UIImage, from corner: CGPoint, to boat: CGPoint,
                             hull: CGSize, radius: CGFloat, metrics: Game.Board.Landing?, context: GraphicsContext) {
        let dx = boat.x - corner.x
        let dy = boat.y - corner.y
        let distance = hypot(dx, dy)
        guard distance > 0 else { return }
        let ux = abs(dx) / distance
        let uy = abs(dy) / distance
        let width = radius * (metrics?.width ?? 0.20)
        let clearance = min((hull.width + uy * width) / (2 * ux),
                            (hull.height + ux * width) / (2 * uy))
        // Upright boats have different projected widths on the diagonals.
        // Keep the two planks the same length on every edge unless space is tight.
        let available = max(0, distance - clearance - radius * 0.03)
        let reach = min(available, (metrics?.reach ?? .infinity) * radius)
        let overlap = radius * 0.05
        var dock = context
        dock.translateBy(x: corner.x, y: corner.y)
        dock.rotate(by: .radians(atan2(dy, dx) - .pi / 2))
        dock.draw(Image(uiImage: image),
                  in: CGRect(x: -width / 2, y: -overlap, width: width, height: reach + overlap))
    }

    private func drawPier(from a: CGPoint, and b: CGPoint, to sign: CGPoint, radius: CGFloat,
                          context: GraphicsContext) {
        let midpoint = CGPoint(x: (a.x + b.x) / 2, y: (a.y + b.y) / 2)
        let split = CGPoint(x: midpoint.x + (sign.x - midpoint.x) * 0.23,
                            y: midpoint.y + (sign.y - midpoint.y) * 0.23)
        let pier = Path { path in
            path.move(to: a)
            path.addLine(to: split)
            path.addLine(to: b)
            path.move(to: split)
            path.addLine(to: sign)
        }
        context.stroke(pier, with: .color(theme.color("edge")),
                       style: StrokeStyle(lineWidth: max(2.5, radius * 0.11), lineCap: .round, lineJoin: .round))
        context.stroke(pier, with: .color(theme.color("shore")),
                       style: StrokeStyle(lineWidth: max(1.25, radius * 0.07), lineCap: .round, lineJoin: .round))
    }

    private func caption(_ text: String, at point: CGPoint, context: GraphicsContext, size: CGFloat, color: Color) {
        let font = theme.skeuomorphic ? Font.custom("Georgia-Bold", fixedSize: size) : .system(size: size, weight: .bold, design: .rounded)
        context.draw(Text(text).font(font).foregroundStyle(color), at: point)
    }
}

extension BoardSurface {
    private struct RouteSegment {
        let id: Int
        let owner: Int
        let ship: Bool

        // Without a building, a road and a ship do not connect even for the
        // same player. Give each fleet a distinct negative key at junctions.
        var junctionKey: Int { ship ? -1 - owner : owner }
    }

    private func drawPieces(_ context: GraphicsContext, layout: BoardCoordinates, occupied: Set<Int>) {
        var roads = game.roads
        for piece in game.blind ?? [] {
            if let id = piece.eid { roads[String(id)] = game.seat }
        }
        var route = Path()
        var all = Path()
        var owners: [Int: Path] = [:]
        let r = layout.scale
        let marked = showRoad ? Set(game.winningRoad) : []
        let segments = roads.compactMap { key, owner -> RouteSegment? in
            guard let id = Int(key), game.board.edges.indices.contains(id) else { return nil }
            return RouteSegment(id: id, owner: owner, ship: game.ships[key] != nil)
        }
        var junctions: [Int: RoadJunction] = [:]
        for piece in segments {
            let edge = game.board.edges[piece.id]
            for vertex in [edge.a, edge.b] where !occupied.contains(vertex) {
                junctions[vertex, default: RoadJunction()].add(owner: piece.junctionKey, highlighted: marked.contains(piece.id))
            }
        }
        var wakes: [Int: Path] = [:]
        for piece in segments {
            let edge = game.board.edges[piece.id]
            let (a, b) = layout.edge(piece.id)
            let key = piece.junctionKey
            let start = junctions[edge.a]?.endpoint(for: key, at: a, toward: b) ?? a
            let end = junctions[edge.b]?.endpoint(for: key, at: b, toward: a) ?? b
            let segment = Path { $0.move(to: start); $0.addLine(to: end) }
            if piece.ship {
                wakes[piece.owner, default: Path()].addPath(segment)
            } else {
                all.addPath(segment)
                owners[piece.owner, default: Path()].addPath(segment)
            }
            if marked.contains(piece.id) { route.addPath(segment) }
        }
        func stroke(_ path: Path, _ color: Color, _ width: CGFloat) {
            context.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: r * width, lineCap: .round))
        }
        if !theme.skeuomorphic { stroke(all.offsetBy(dx: r * 0.03, dy: r * 0.04), .black.opacity(0.32), 0.21) }
        stroke(route, Color(hex: "#422411"), RoadJunction.highlightWidth)
        stroke(route, Color(hex: "#ffcf38"), 0.27)
        if theme.skeuomorphic {
            let roads = Dictionary(uniqueKeysWithValues: segments.filter { !$0.ship }.map { ($0.id, $0.owner) })
            let colors = Dictionary(uniqueKeysWithValues: game.players.map { ($0.id, $0.color) })
            TimberRoads(layout: layout, owners: roads, buildings: occupied, colors: colors, seams: theme.roadSeams).draw(context)
        } else {
            stroke(all, .black.opacity(0.65), RoadJunction.outlineWidth)
            for owner in owners.keys.sorted() {
                stroke(owners[owner, default: Path()], playerColor(owner), 0.15)
            }
        }
        for (owner, wake) in wakes {
            stroke(wake, .black.opacity(0.78), 0.125)
            stroke(wake, playerColor(owner), 0.075)
        }
        for piece in segments where piece.ship {
            drawShip(context, at: layout.midpoint(piece.id), radius: layout.shipRadius(on: piece.id), color: playerColor(piece.owner))
        }
    }

    private func buildings(_ layout: BoardCoordinates) -> [BoardBuilding] {
        var visible = game.buildings
        for piece in game.blind ?? [] {
            if let id = piece.vid {
                visible[String(id)] = Game.Piece(owner: game.seat, type: piece.type ?? "settlement")
            }
        }
        return visible.compactMap { key, piece in
            guard let id = Int(key), game.board.vertices.indices.contains(id),
                  let player = game.players.first(where: { $0.id == piece.owner }) else { return nil }
            return BoardBuilding(vertex: id, center: layout.vertex(id), city: piece.type == "city",
                                 color: player.color.lowercased(), painted: theme.paintedBuildings,
                                 roofFlag: player.hasRoofFlag == true ? player.flag : nil, flagPalette: flagPalette)
        }
    }

    private func playerColor(_ id: Int) -> Color {
        Color(hex: game.players.first(where: { $0.id == id })?.color ?? "ebc673")
    }
}

private extension BoardSurface {
    func drawSea(_ context: GraphicsContext, layout: BoardCoordinates) {
        let radius = layout.scale
        // Variable island shapes have no painted coastline underneath the
        // feathered terrain. Keep water from showing through inland seams.
        if theme.classicArtwork {
            for tile in game.board.tiles {
                let bed = hexPath(center: layout.point(tile.x, tile.y), radius: radius * 1.01, orientation: layout.orientation)
                context.fill(bed, with: .color(theme.color("shore")))
            }
        }
        let lanes = Path { path in
            for (id, edge) in game.board.edges.enumerated() where edge.hexes.isEmpty {
                let (a, b) = layout.edge(id)
                path.move(to: a)
                path.addLine(to: b)
            }
        }
        context.stroke(lanes, with: .color(.white.opacity(0.46)),
                       style: StrokeStyle(lineWidth: radius * 0.032, lineCap: .round, dash: [radius * 0.08, radius * 0.12]))
        guard let id = game.board.pirate, let sea = game.board.sea, sea.indices.contains(id) else { return }
        let center = layout.point(sea[id].x, sea[id].y)
        let blocked = hexPath(center: center, radius: radius * 0.88, orientation: layout.orientation)
        context.fill(blocked, with: .color(Color(hex: "881b23").opacity(0.36)))
        context.stroke(blocked, with: .color(Color(hex: "ffb680")),
                       style: StrokeStyle(lineWidth: radius * 0.045, lineJoin: .round, dash: [radius * 0.14, radius * 0.08]))
        let docks = layout.docks[id] ?? []
        var position = center
        if docks.count == 1, let dock = docks.first {
            position.x += dock.normal.x * radius * 0.36
            position.y += dock.normal.y * radius * 0.36
        }
        let scale: CGFloat = docks.isEmpty ? 1.48 : docks.count == 1 ? 0.84 : 0.56
        drawShip(context, at: position, radius: scale * radius, color: Color(hex: "182330"), pirate: true)
    }

    // Sails stay upright. The colored wake underneath shows the edge and its direction.
    func drawShip(_ context: GraphicsContext, at point: CGPoint, radius: CGFloat, color: Color, pirate: Bool = false) {
        var ink = context
        ink.translateBy(x: point.x, y: point.y)
        ink.scaleBy(x: radius / 100, y: radius / 100)
        let rim = pirate ? Color(hex: "ffe1a4") : Color.black.opacity(0.88)
        let outline = StrokeStyle(lineWidth: 3.3, lineCap: .round, lineJoin: .round)
        let shadow = Path(ellipseIn: CGRect(x: -21, y: 15, width: 48, height: 11))
        ink.fill(shadow, with: .color(.black.opacity(0.38)))
        let mast = Path { path in
            path.move(to: CGPoint(x: 0, y: -26))
            path.addLine(to: CGPoint(x: 0, y: 13))
        }
        ink.stroke(mast, with: .color(rim), style: outline)
        if pirate {
            let flag = Path { path in
                path.move(to: CGPoint(x: -21, y: -20))
                path.addQuadCurve(to: CGPoint(x: 22, y: -20), control: CGPoint(x: 0, y: -24))
                path.addQuadCurve(to: CGPoint(x: 22, y: 6), control: CGPoint(x: 14, y: -7))
                path.addQuadCurve(to: CGPoint(x: -21, y: 6), control: CGPoint(x: 0, y: 2))
                path.addQuadCurve(to: CGPoint(x: -21, y: -20), control: CGPoint(x: -28, y: -7))
                path.closeSubpath()
            }
            ink.fill(flag, with: .color(color))
            ink.stroke(flag, with: .color(rim), style: outline)
            ink.fill(Path(ellipseIn: CGRect(x: -10, y: -17, width: 20, height: 16)), with: .color(.white))
            ink.fill(Path(CGRect(x: -6, y: -5, width: 12, height: 6)), with: .color(.white))
            for x: CGFloat in [-7, 1] {
                ink.fill(Path(ellipseIn: CGRect(x: x, y: -11, width: 6, height: 6)), with: .color(color))
            }
        } else {
            let sails = Path { path in
                path.move(to: CGPoint(x: 0, y: -25))
                path.addQuadCurve(to: CGPoint(x: -22, y: 5), control: CGPoint(x: -5, y: -12))
                path.addQuadCurve(to: CGPoint(x: 0, y: 5), control: CGPoint(x: -11, y: 1))
                path.closeSubpath()
                path.move(to: CGPoint(x: 3, y: -21))
                path.addQuadCurve(to: CGPoint(x: 22, y: 5), control: CGPoint(x: 19, y: -15))
                path.addLine(to: CGPoint(x: 3, y: 5))
                path.closeSubpath()
            }
            ink.fill(sails, with: .color(color))
            ink.stroke(sails, with: .color(rim), style: outline)
            let glint = Path { path in
                path.move(to: CGPoint(x: 7, y: -12))
                path.addQuadCurve(to: CGPoint(x: 12, y: 1), control: CGPoint(x: 14, y: -6))
                path.addLine(to: CGPoint(x: 7, y: 1))
                path.closeSubpath()
            }
            ink.fill(glint, with: .color(.white.opacity(0.55)))
        }
        let hull = Path { path in
            path.move(to: CGPoint(x: -25, y: 8))
            path.addQuadCurve(to: CGPoint(x: 25, y: 8), control: CGPoint(x: 0, y: 13))
            path.addLine(to: CGPoint(x: 15, y: 21))
            path.addQuadCurve(to: CGPoint(x: -15, y: 21), control: CGPoint(x: 0, y: 24))
            path.closeSubpath()
        }
        ink.fill(hull, with: .color(pirate ? color : Color(hex: "bf6332")))
        ink.stroke(hull, with: .color(rim), style: outline)
        if !pirate {
            let trim = Path { path in
                path.move(to: CGPoint(x: -19, y: 12))
                path.addQuadCurve(to: CGPoint(x: 19, y: 12), control: CGPoint(x: 0, y: 16))
            }
            ink.stroke(trim, with: .color(Color(hex: "ffda85")), style: outline)
        }
    }
}

struct HeroIsland: View {
    @Environment(\.gameTheme) private var theme
    let preview: HomePreview?
    let colors: [String]
    let softEdges: Bool

    var body: some View {
        Canvas { context, size in
            let frame = CGRect(origin: .zero, size: size)
            context.fill(Path(frame), with: .color(theme.color("seaDeep")))
            if let image = ThemeArt.asset("themes/\(theme.texture)/\(theme.ocean).webp") {
                ThemeArt.stage(context, image, in: frame, fill: true)
            }
            guard let preview else { return }
            let layout = BoardCoordinates(board: preview.board, size: size, portArtwork: BoardPortArtwork(theme: theme, labelSize: 12),
                                          seafaring: false, orientation: theme.uprightBoard ? .upright : .original, margin: 8)
            BoardTerrain(theme: theme, fadedEdges: softEdges, seafaring: false).draw(context, layout: layout)
            drawPieces(preview, layout: layout, in: context)
        }
    }

    private func drawPieces(_ preview: HomePreview, layout: BoardCoordinates, in context: GraphicsContext) {
        let radius = layout.scale
        var ink = context
        ink.addFilter(.shadow(color: .black.opacity(0.4), radius: radius * 0.025, x: radius * 0.05, y: radius * 0.07))
        var paths: [Int: Path] = [:]
        for (edge, owner) in preview.roads where colors.indices.contains(owner) && preview.board.edges.indices.contains(edge) {
            let (a, b) = layout.edge(edge)
            paths[owner, default: Path()].move(to: a)
            paths[owner, default: Path()].addLine(to: b)
        }
        if theme.skeuomorphic {
            let pigments = Dictionary(uniqueKeysWithValues: colors.enumerated().map { ($0.offset, $0.element) })
            TimberRoads(layout: layout, owners: preview.roads, buildings: Set(preview.buildings.keys), colors: pigments, seams: theme.roadSeams).draw(context)
        }
        for (owner, path) in paths where !theme.skeuomorphic {
            ink.stroke(path, with: .color(.black.opacity(0.75)),
                       style: StrokeStyle(lineWidth: radius * RoadJunction.outlineWidth, lineCap: .round))
            context.stroke(path, with: .color(Color(hex: colors[owner])), style: StrokeStyle(lineWidth: radius * 0.15, lineCap: .round))
        }
        for (id, piece) in preview.buildings where colors.indices.contains(piece.owner) && preview.board.vertices.indices.contains(id) {
            let center = layout.vertex(id)
            let building = BoardBuilding(vertex: id, center: center, city: piece.type == "city",
                                         color: colors[piece.owner].lowercased(), painted: theme.paintedBuildings)
            let side = radius * (building.city ? 0.78 : 0.68)
            building.draw(in: ink, frame: CGRect(x: center.x - side / 2, y: center.y - side * 0.74, width: side, height: side))
        }
    }
}

// Draw the grain in the road's own coordinates, then cast a single shadow
// from the assembled pieces so its direction is independent of the road.
private struct TimberRoads {
    let layout: BoardCoordinates
    let owners: [Int: Int]
    let buildings: Set<Int>
    let colors: [Int: String]
    let seams: Bool

    func draw(_ context: GraphicsContext) {
        let radius = layout.scale
        var ink = context
        ink.addFilter(.shadow(color: Color(hex: "200d06").opacity(0.65), radius: radius * 0.017, x: radius * 0.027, y: radius * 0.027))
        var exits: [Int: [Int]] = [:]
        for id in owners.keys where layout.board.edges.indices.contains(id) {
            let edge = layout.board.edges[id]
            for vertex in [edge.a, edge.b] { exits[vertex, default: []].append(id) }
        }
        ink.drawLayer { layer in
            for id in owners.keys.sorted() where layout.board.edges.indices.contains(id) {
                guard let owner = owners[id], let color = colors[owner], let image = BoardBuilding.road(color) else { continue }
                drawSegment(id, image: image, exits: exits, context: layer)
            }
        }
    }

    private func end(_ id: Int, _ vertex: Int, _ exits: [Int: [Int]], _ x: CGFloat, _ y: CGFloat) -> (gap: CGFloat, slope: CGFloat?) {
        if buildings.contains(vertex) { return (3, nil) }
        guard let links = exits[vertex], links.count > 1 else { return (4, nil) }
        let same = links.filter { $0 != id && owners[$0] == owners[id] }
        guard let next = same.min() else {
            let through = Set(links.compactMap { owners[$0] }).count < links.count
            return (through ? 17.5 : 9.5, nil)
        }
        guard seams else { return (3.6, nil) }
        let edge = layout.board.edges[next]
        let p = layout.vertex(vertex), q = layout.vertex(edge.a == vertex ? edge.b : edge.a)
        let dx = q.x - p.x, dy = q.y - p.y
        let slope = (x * dy - y * dx) / max(0.001, hypot(dx, dy) - (x * dx + y * dy))
        return (-9, same.count > 1 ? 0 : slope)
    }

    private func drawSegment(_ id: Int, image: UIImage, exits: [Int: [Int]], context: GraphicsContext) {
        let edge = layout.board.edges[id]
        let (a, b) = layout.edge(id)
        let dx = b.x - a.x, dy = b.y - a.y
        let length = hypot(dx, dy)
        guard length > 0 else { return }
        let left = end(id, edge.a, exits, dx / length, dy / length)
        let right = end(id, edge.b, exits, -dx / length, -dy / length)
        let start = left.gap, finish = 100 - right.gap
        let half: CGFloat = 9.7
        func point(_ top: CGFloat, _ first: Bool) -> CGPoint {
            let fallback = first ? start : finish
            let slope = first ? left.slope : right.slope
            return CGPoint(x: slope.map { top * $0 + (first ? -0.38 : 100.38) } ?? fallback, y: top)
        }
        var ink = context
        ink.translateBy(x: a.x, y: a.y)
        ink.rotate(by: .radians(atan2(dy, dx)))
        ink.scaleBy(x: length / 100, y: length / 100)
        let shape = Path { path in
            path.move(to: point(-half, true))
            path.addLine(to: point(-half, false))
            path.addLine(to: point(half, false))
            path.addLine(to: point(half, true))
            path.closeSubpath()
        }
        ink.clip(to: shape)
        var grain = ink
        if dx + dy < 0 { grain.translateBy(x: start + finish, y: 0); grain.scaleBy(x: -1, y: 1) }
        if dx - dy < 0 { grain.scaleBy(x: 1, y: -1) }
        grain.draw(Image(uiImage: image), in: CGRect(x: start, y: -half, width: finish - start, height: 2 * half))
        for first in [true, false] where (first ? left : right).slope != nil {
            let seam = Path { path in
                path.move(to: point(-8.4, first))
                path.addLine(to: point(8.4, first))
            }
            ink.stroke(seam, with: .color(Color(hex: "200d05").opacity(0.8)), lineWidth: 1.4)
        }
    }
}
