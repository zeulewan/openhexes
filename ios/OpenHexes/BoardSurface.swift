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

func hexPath(center: CGPoint, radius: CGFloat) -> Path {
    Path { path in
        for corner in 0..<6 {
            let angle = Double(corner) * .pi / 3 - .pi / 6
            let point = CGPoint(x: center.x + radius * cos(angle), y: center.y + radius * sin(angle))
            if corner == 0 { path.move(to: point) } else { path.addLine(to: point) }
        }
        path.closeSubpath()
    }
}

private struct BoardPortArtwork {
    let boat: UIImage?
    let labelSize: CGFloat

    init(theme: GameTheme, labelSize: CGFloat) {
        boat = theme.texture == "competitive" ? nil : ThemeArt.asset("themes/\(theme.texture)/port-boat.webp")
        self.labelSize = labelSize
    }

    func signFont(at radius: CGFloat) -> CGFloat {
        min(labelSize, max(6, radius * 0.25))
    }

    func size(at radius: CGFloat) -> CGSize {
        if let boat {
            let scale = max(17, radius * 0.69) / max(boat.size.width, boat.size.height)
            return CGSize(width: boat.size.width * scale, height: boat.size.height * scale)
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

    init?(port: Game.Board.Port, board: Game.Board) {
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
        self.shore = shore
        normal = CGPoint(x: dx / length, y: dy / length)
        sea = edge.seas?.first
        landing = board.coast?.landing
    }

    func frame(at shoreline: CGPoint, artworkSize: CGSize, radius: CGFloat) -> CGRect {
        let halfWidth = artworkSize.width / 2
        let halfHeight = artworkSize.height / 2
        let minimum = abs(normal.x) * halfWidth + abs(normal.y) * halfHeight + 2
        let clearance = max(minimum, (landing?.offset ?? 0) * radius)
        return CGRect(x: shoreline.x + normal.x * clearance - halfWidth,
                      y: shoreline.y + normal.y * clearance - halfHeight,
                      width: artworkSize.width, height: artworkSize.height)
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

    init(board: Game.Board, size: CGSize, portArtwork: BoardPortArtwork, seafaring: Bool, margin: CGFloat = 2) {
        let halfHexWidth = sqrt(3.0) / 2
        func includeHex(_ bounds: CGRect, _ tile: Game.Board.Tile) -> CGRect {
            bounds.union(CGRect(x: tile.x - halfHexWidth, y: tile.y - 1, width: halfHexWidth * 2, height: 2))
        }
        let land = board.tiles.reduce(CGRect.null, includeHex)
        // All the outside edges are playable. Fit the ring and the width of
        // a sail on its boundary before any pieces are placed or moved.
        let sea = seafaring ? board.sea ?? [] : []
        let area = sea.isEmpty ? land : sea.reduce(land, includeHex).insetBy(dx: -0.32, dy: -0.32)
        let b = board.bounds
        let content = area.isNull
            ? CGRect(x: b.minX, y: b.minY, width: b.maxX - b.minX, height: b.maxY - b.minY)
            : area
        let center = CGPoint(x: content.midX, y: content.midY)
        let ports = board.ports.compactMap { BoardPortPosition(port: $0, board: board) }
        var docks: [Int: [BoardPortPosition]] = [:]
        for port in ports {
            if let id = port.sea, sea.indices.contains(id) { docks[id, default: []].append(port) }
        }

        func halfExtent(at radius: CGFloat) -> CGSize {
            var width = content.width * radius / 2
            var height = content.height * radius / 2
            if !ports.isEmpty && sea.isEmpty {
                let artworkSize = portArtwork.size(at: radius)
                for port in ports {
                    let relativeShore = CGPoint(x: (port.shore.x - center.x) * radius, y: (port.shore.y - center.y) * radius)
                    let frame = port.frame(at: relativeShore, artworkSize: artworkSize, radius: radius)
                    width = max(width, -frame.minX, frame.maxX)
                    height = max(height, -frame.minY, frame.maxY)
                }
            }
            return CGSize(width: width, height: height)
        }

        let available = CGSize(width: max(0, size.width / 2 - margin), height: max(0, size.height / 2 - margin))
        func fits(_ radius: CGFloat) -> Bool {
            let extent = halfExtent(at: radius)
            return extent.width <= available.width && extent.height <= available.height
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
        let extent = halfExtent(at: lower)
        self.board = board
        self.size = size
        self.center = center
        self.scale = lower
        self.fittedSize = CGSize(width: extent.width * 2, height: extent.height * 2)
        self.ports = ports
        self.docks = docks
        self.portArtwork = portArtwork
    }

    func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
        CGPoint(x: size.width / 2 + (x - center.x) * scale,
                y: size.height / 2 + (y - center.y) * scale)
    }

    func portFrame(_ port: BoardPortPosition) -> CGRect {
        // A bay can serve several ports. Leave its center for the pirate,
        // and keep the six surrounding edges clear for ships.
        if let id = port.sea, let berths = docks[id], let tile = board.sea?[id] {
            let shared = berths.count > 1
            let offset: CGFloat = shared ? 0.41 : 0.22
            let center = point(tile.x - offset * port.normal.x, tile.y - offset * port.normal.y)
            let height = scale * (shared ? 0.43 : 0.68)
            return CGRect(x: center.x - height * 0.43, y: center.y - height * 0.5, width: height * 0.86, height: height)
        }
        return port.frame(at: point(port.shore.x, port.shore.y), artworkSize: portArtwork.size(at: scale), radius: scale)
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
    let fadedEdges: Bool
    let cornerRadius: CGFloat
    let showRoad: Bool
    let selection: String?
    let select: (Int) -> Void
    let localize: (String) -> String
    @Environment(\.gameTheme) private var theme
    @ScaledMetric(relativeTo: .caption2) private var labelSize = 12.0
    @Environment(\.displayScale) private var displayScale
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var rolledNumber: Int? {
        game.phase == "roll" || game.phase == "setup" ? nil : game.dice?.reduce(0, +)
    }

    private struct ArtworkKey: Equatable {
        let board: Game.Board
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
    }

    var body: some View {
        let portArtwork = BoardPortArtwork(theme: theme, labelSize: labelSize)
        return GeometryReader { geometry in
            let size = geometry.size
            let layout = BoardCoordinates(board: game.board, size: size, portArtwork: portArtwork, seafaring: game.seafaring)
            let pieces = buildings(layout)
            let occupied = Set(pieces.map(\.vertex))
            let key = ArtworkKey(board: game.board, roads: game.roads, ships: game.ships, occupied: occupied,
                                 winningRoad: showRoad ? game.winningRoad : [],
                                 blindPieces: game.blind ?? [], blindSeat: game.blind?.isEmpty == false ? game.seat : nil,
                                 playerColors: Dictionary(uniqueKeysWithValues: game.players.map { ($0.id, $0.color) }),
                                 roll: rolledNumber, theme: theme, fadedEdges: fadedEdges,
                                 labelSize: labelSize, size: size, displayScale: displayScale)
            ZStack {
                if let water = ThemeArt.asset("themes/\(theme.texture)/\(theme.ocean).webp") {
                    Image(uiImage: water).resizable().scaledToFill()
                        .frame(width: size.width, height: size.height)
                        .clipped()
                        .brightness(theme.artShade)
                        .accessibilityHidden(true)
                        .allowsHitTesting(false)
                }
                BoardViewport(artworkKey: key, fittedSize: layout.fittedSize, tileRadius: layout.scale,
                              buildings: pieces, action: game.actions,
                              placedBuilding: reduceMotion ? nil : game.placedBuilding,
                              markers: markers(layout), markerColor: UIColor(theme.color("token")),
                              select: select) {
                    renderArtwork(layout, occupied: occupied)
                }
                .frame(width: size.width, height: size.height)
            }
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
        let choices = game.choices[selection] ?? []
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
                let frame = CGRect(origin: layout.point(coast.x / scale, coast.y / scale),
                                   size: CGSize(width: coast.width * layout.scale / scale, height: coast.height * layout.scale / scale))
                ThemeArt.stage(context, painting, in: frame, shade: theme.artShade)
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
                          highlighted: !hidden && tile.num != nil && tile.num == roll, blocked: blocked)
            if hidden {
                let border = hexPath(center: center, radius: radius * 0.89)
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
        ink.scaleBy(x: radius * (desert ? 0.020 : 0.015), y: radius * (desert ? 0.018 : 0.0105))
        let hood = Path { path in
            path.move(to: CGPoint(x: -16, y: 20))
            path.addQuadCurve(to: CGPoint(x: -8, y: -2), control: CGPoint(x: -16, y: 5))
            path.addCurve(to: CGPoint(x: 8, y: -2), control1: CGPoint(x: -21, y: -28), control2: CGPoint(x: 21, y: -28))
            path.addQuadCurve(to: CGPoint(x: 16, y: 20), control: CGPoint(x: 16, y: 7))
            path.addQuadCurve(to: CGPoint(x: -16, y: 20), control: CGPoint(x: 0, y: 26))
            path.closeSubpath()
        }
        ink.fill(hood.offsetBy(dx: 2, dy: 3), with: .color(.black.opacity(0.45)))
        ink.fill(hood, with: .color(Color(hex: "172635")))
        ink.stroke(hood, with: .color(Color(hex: "fff2cd")), style: StrokeStyle(lineWidth: 3.5, lineJoin: .round))
        ink.fill(Path(roundedRect: CGRect(x: -8, y: -13, width: 16, height: 8), cornerRadius: 4),
                 with: .color(Color(hex: "ffc875")))
    }

    private func drawPort(_ position: BoardPortPosition, context: GraphicsContext, layout: BoardCoordinates) {
        let port = position.port
        let frame = layout.portFrame(position)
        let center = CGPoint(x: frame.midX, y: frame.midY)
        let radius = layout.scale
        let (a, b) = layout.edge(port.edge)
        let cargo = Terrain(rawValue: port.type)
        if seafaring {
            drawSeaPort(context, at: frame, position: position, layout: layout)
            return
        }
        if let boat = layout.portArtwork.boat {
            let hull = frame.size
            if let landing = ThemeArt.asset("themes/\(theme.texture)/port-landing.webp") {
                drawLanding(landing, from: a, to: center, hull: hull, radius: radius, metrics: position.landing, context: context)
                drawLanding(landing, from: b, to: center, hull: hull, radius: radius, metrics: position.landing, context: context)
            } else {
                drawPier(from: a, and: b, to: center, radius: radius, context: context)
            }
            context.draw(Image(uiImage: boat), in: frame)
            let labelY = center.y - hull.height * (cargo == nil ? 0.04 : 0.13)
            caption("\(port.ratio):1", at: CGPoint(x: center.x, y: labelY),
                    context: context, size: max(6, hull.height * 0.27), color: Color(hex: "3c2920"))
            if let cargo, let icon = ThemeArt.resource(cargo, theme: theme) {
                // A light backing separates the cargo from the painted hull.
                // Keep the badge within the original boat and dock footprint.
                let diameter = hull.height * 0.47
                let badge = CGRect(x: center.x - diameter / 2, y: frame.minY + hull.height * 0.50,
                                   width: diameter, height: diameter)
                let disk = Path(ellipseIn: badge)
                context.fill(disk, with: .color(Color(hex: "fff3d6")))
                context.stroke(disk, with: .color(Color(hex: "54351e")), lineWidth: diameter * 0.065)
                ThemeArt.stage(context, icon, in: badge.insetBy(dx: diameter * 0.04, dy: diameter * 0.04))
            }
        } else {
            drawPier(from: a, and: b, to: center, radius: radius, context: context)
            let fontSize = layout.portArtwork.signFont(at: radius)
            let sign = Path(roundedRect: frame, cornerRadius: 4)
            context.fill(sign, with: .color(theme.color("token")))
            context.stroke(sign, with: .color(theme.color(cargo?.id ?? "edge")), lineWidth: 1.4)
            var label = center
            if let cargo, let icon = ThemeArt.resource(cargo, theme: theme) {
                let side = min(frame.height * 0.82, frame.width * 0.40)
                let rect = CGRect(x: frame.minX + frame.width * 0.04, y: frame.midY - side / 2, width: side, height: side)
                ThemeArt.stage(context, icon, in: rect)
                label.x += side * 0.54
            }
            caption("\(port.ratio):1", at: label, context: context, size: fontSize, color: theme.color("tokenInk"))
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
        // Use the same plank length on every classic edge unless space is tight.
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

    // In a navigable bay, use a trading sign rather than a second kind of
    // sailing piece. The two short jetties identify its settlement corners.
    private func drawSeaPort(_ context: GraphicsContext, at frame: CGRect, position: BoardPortPosition, layout: BoardCoordinates) {
        let port = position.port
        let center = CGPoint(x: frame.midX, y: frame.midY)
        let (a, b) = layout.edge(port.edge)
        let dock = Path { path in
            path.move(to: a)
            path.addLine(to: center)
            path.addLine(to: b)
        }
        context.stroke(dock, with: .color(theme.color("edge")), lineWidth: layout.scale * 0.11)
        context.stroke(dock, with: .color(theme.color("shore")), lineWidth: layout.scale * 0.065)
        let cargo = Terrain(rawValue: port.type).flatMap { ThemeArt.resource($0, theme: theme) }
        let sign = Path(roundedRect: cargo == nil ? frame.insetBy(dx: 0, dy: frame.height * 0.24) : frame,
                        cornerRadius: frame.height * 0.12)
        context.fill(sign, with: .color(theme.color("token")))
        context.stroke(sign, with: .color(theme.color("edge")), lineWidth: frame.height * 0.067)
        let label = CGPoint(x: center.x, y: center.y - (cargo == nil ? 0 : frame.height * 0.25))
        caption("\(port.ratio):1", at: label, context: context, size: frame.height * 0.335, color: theme.color("tokenInk"))
        if let cargo {
            let size = frame.height * 0.50
            ThemeArt.stage(context, cargo, in: CGRect(x: center.x - size / 2, y: center.y - size * 0.10, width: size, height: size))
        }
    }

    private func caption(_ text: String, at point: CGPoint, context: GraphicsContext, size: CGFloat, color: Color) {
        context.draw(Text(text).font(.system(size: size, weight: .bold, design: .rounded)).foregroundStyle(color), at: point)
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
        stroke(all.offsetBy(dx: r * 0.03, dy: r * 0.04), .black.opacity(0.32), 0.21)
        stroke(route, Color(hex: "#422411"), RoadJunction.highlightWidth)
        stroke(route, Color(hex: "#ffcf38"), 0.27)
        stroke(all, .black.opacity(0.65), RoadJunction.outlineWidth)
        for owner in owners.keys.sorted() {
            stroke(owners[owner, default: Path()], playerColor(owner), 0.15)
        }
        for (owner, wake) in wakes {
            stroke(wake, .black.opacity(0.78), 0.125)
            stroke(wake, playerColor(owner), 0.075)
        }
        for piece in segments where piece.ship {
            drawShip(context, at: layout.midpoint(piece.id), radius: r, color: playerColor(piece.owner))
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
                                 color: player.color.lowercased(), painted: ["tabletop", "atlas"].contains(theme.texture))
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
                let bed = hexPath(center: layout.point(tile.x, tile.y), radius: radius * 1.01)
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
        let blocked = hexPath(center: center, radius: radius * 0.88)
        context.fill(blocked, with: .color(Color(hex: "881b23").opacity(0.36)))
        context.stroke(blocked, with: .color(Color(hex: "ffb680")),
                       style: StrokeStyle(lineWidth: radius * 0.045, lineJoin: .round, dash: [radius * 0.14, radius * 0.08]))
        let docks = layout.docks[id] ?? []
        var position = center
        if docks.count == 1, let dock = docks.first {
            position.x += dock.normal.x * radius * 0.35
            position.y += dock.normal.y * radius * 0.35
        }
        let scale: CGFloat = docks.isEmpty ? 1.48 : docks.count == 1 ? 0.95 : 0.65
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
                ThemeArt.stage(context, image, in: frame, fill: true, shade: theme.artShade)
            }
            guard let preview else { return }
            let layout = BoardCoordinates(board: preview.board, size: size, portArtwork: BoardPortArtwork(theme: theme, labelSize: 12),
                                          seafaring: false, margin: 8)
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
        for (owner, path) in paths {
            ink.stroke(path, with: .color(.black.opacity(0.75)),
                       style: StrokeStyle(lineWidth: radius * RoadJunction.outlineWidth, lineCap: .round))
            context.stroke(path, with: .color(Color(hex: colors[owner])), style: StrokeStyle(lineWidth: radius * 0.15, lineCap: .round))
        }
        for (id, piece) in preview.buildings where colors.indices.contains(piece.owner) && preview.board.vertices.indices.contains(id) {
            let center = layout.vertex(id)
            let building = BoardBuilding(vertex: id, center: center, city: piece.type == "city",
                                         color: colors[piece.owner].lowercased(), painted: ["tabletop", "atlas"].contains(theme.texture))
            let side = radius * (building.city ? 0.78 : 0.68)
            building.draw(in: ink, frame: CGRect(x: center.x - side / 2, y: center.y - side * 0.74, width: side, height: side))
        }
    }
}
