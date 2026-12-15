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

func seatLetter(_ id: Int) -> String {
    guard (0..<8).contains(id) else { return "?" }
    return String(UnicodeScalar(65 + id)!)
}

private struct BoardPortArtwork {
    let boat: UIImage?
    let labelSize: CGFloat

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
    }

    func frame(at shoreline: CGPoint, artworkSize: CGSize) -> CGRect {
        let halfWidth = artworkSize.width / 2
        let halfHeight = artworkSize.height / 2
        let clearance = abs(normal.x) * halfWidth + abs(normal.y) * halfHeight + 2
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
    let portArtwork: BoardPortArtwork

    init(board: Game.Board, size: CGSize, portArtwork: BoardPortArtwork) {
        let halfHexWidth = sqrt(3.0) / 2
        let land = board.tiles.reduce(CGRect.null) { bounds, tile in
            bounds.union(CGRect(x: tile.x - halfHexWidth, y: tile.y - 1, width: halfHexWidth * 2, height: 2))
        }
        let b = board.bounds
        let content = land.isNull
            ? CGRect(x: b.minX, y: b.minY, width: b.maxX - b.minX, height: b.maxY - b.minY)
            : land
        let center = CGPoint(x: content.midX, y: content.midY)
        let ports = board.ports.compactMap { BoardPortPosition(port: $0, board: board) }

        func halfExtent(at radius: CGFloat) -> CGSize {
            var width = content.width * radius / 2
            var height = content.height * radius / 2
            if !ports.isEmpty {
                let artworkSize = portArtwork.size(at: radius)
                for port in ports {
                    let relativeShore = CGPoint(x: (port.shore.x - center.x) * radius, y: (port.shore.y - center.y) * radius)
                    let frame = port.frame(at: relativeShore, artworkSize: artworkSize)
                    width = max(width, -frame.minX, frame.maxX)
                    height = max(height, -frame.minY, frame.maxY)
                }
            }
            return CGSize(width: width, height: height)
        }

        let available = CGSize(width: max(0, size.width / 2 - 2), height: max(0, size.height / 2 - 2))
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
        self.portArtwork = portArtwork
    }

    func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
        CGPoint(x: size.width / 2 + (x - center.x) * scale,
                y: size.height / 2 + (y - center.y) * scale)
    }

    func portFrame(_ port: BoardPortPosition) -> CGRect {
        port.frame(at: point(port.shore.x, port.shore.y), artworkSize: portArtwork.size(at: scale))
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
    let colorblind: Bool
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
        let winningRoad: [Int]
        let colorblind: Bool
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
        let boat = theme.texture == "competitive" ? nil : ThemeArt.asset("themes/\(theme.texture)/port-boat.webp")
        let portArtwork = BoardPortArtwork(boat: boat, labelSize: labelSize)
        return GeometryReader { geometry in
            let size = geometry.size
            let layout = BoardCoordinates(board: game.board, size: size, portArtwork: portArtwork)
            let key = ArtworkKey(board: game.board, roads: game.roads,
                                 winningRoad: showRoad ? game.winningRoad : [], colorblind: colorblind,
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
                              buildings: buildings(layout), action: game.actions,
                              placedBuilding: reduceMotion ? nil : game.placedBuilding,
                              markers: markers(layout), markerColor: UIColor(theme.color("token")),
                              select: select) {
                    renderArtwork(layout)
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

    private func renderArtwork(_ layout: BoardCoordinates) -> CGImage? {
        let size = layout.size
        guard size.width > 0, size.height > 0 else { return nil }
        let canvas = Canvas { context, _ in
            drawCoast(context, layout: layout)
            drawTerrain(context, layout: layout)
            drawPieces(context, layout: layout)
        }
        .frame(width: size.width, height: size.height)
        .environment(\.colorScheme, theme.dark ? .dark : .light)
        let renderer = ImageRenderer(content: canvas)
        renderer.scale = max(displayScale, min(displayScale * 2.5, 3200 / max(size.width, size.height)))
        return renderer.cgImage
    }

    private func markers(_ layout: BoardCoordinates) -> [BoardMarker] {
        guard let selection else { return [] }
        let choices = game.choices[selection] ?? []
        let label: String
        switch selection {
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

    private func drawCoast(_ context: GraphicsContext, layout: BoardCoordinates) {
        if theme.paintedCoast, let coast = game.board.coast {
            let path = coast.shape == "classic" && theme.texture == "tabletop"
                ? "themes/tabletop/classic-coast.webp" : "themes/\(theme.texture)/coasts/\(coast.shape).webp"
            if let painting = ThemeArt.asset(path) {
                let frame = CGRect(origin: layout.point(coast.x, coast.y),
                                   size: CGSize(width: coast.width * layout.scale, height: coast.height * layout.scale))
                ThemeArt.stage(context, painting, in: frame, shade: theme.artShade)
                return
            }
        }
        let coast = Path { path in
            for (index, edge) in game.board.edges.enumerated() where edge.hexes.count == 1 {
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

    private func drawTerrain(_ context: GraphicsContext, layout: BoardCoordinates) {
        let radius = layout.scale
        let visible = CGRect(origin: .zero, size: layout.size).insetBy(dx: -radius, dy: -radius)
        let roll = rolledNumber
        for tile in game.board.tiles {
            let center = layout.point(tile.x, tile.y)
            guard visible.contains(center) else { continue }
            ThemeArt.tile(context, theme: theme, terrain: tile.res.flatMap(Terrain.init(rawValue:)),
                          number: tile.num, center: center, radius: radius, soft: fadedEdges,
                          highlighted: tile.num != nil && tile.num == roll)
            if colorblind, let name = tile.res, let terrain = Terrain(rawValue: name), Terrain.resources.contains(terrain),
               let art = ThemeArt.resource(terrain, theme: theme) {
                let diameter = radius * 0.36
                let frame = CGRect(x: center.x - diameter / 2, y: center.y - radius * 0.71,
                                   width: diameter, height: diameter)
                context.fill(Path(ellipseIn: frame), with: .color(Color(hex: "#fff8de")))
                context.stroke(Path(ellipseIn: frame), with: .color(Color(hex: "#221909")), lineWidth: radius * 0.02)
                ThemeArt.stage(context, art, in: frame.insetBy(dx: radius * 0.03, dy: radius * 0.03))
            }
            if game.board.robber == tile.id && game.board.robberHidden != true {
                drawRobber(context, at: center, radius: radius)
            }
        }
        for port in layout.ports {
            drawPort(port, context: context, layout: layout)
        }
    }

    // Draw the same hood and mask as the web board, clear of the production number.
    private func drawRobber(_ context: GraphicsContext, at center: CGPoint, radius: CGFloat) {
        var ink = context
        ink.translateBy(x: center.x + radius * 0.46, y: center.y + radius * 0.28)
        ink.scaleBy(x: radius / 100, y: radius / 100)
        let hood = Path { path in
            path.move(to: CGPoint(x: -16, y: 20))
            path.addQuadCurve(to: CGPoint(x: -8, y: -2), control: CGPoint(x: -16, y: 5))
            path.addCurve(to: CGPoint(x: 8, y: -2), control1: CGPoint(x: -21, y: -28), control2: CGPoint(x: 21, y: -28))
            path.addQuadCurve(to: CGPoint(x: 16, y: 20), control: CGPoint(x: 16, y: 7))
            path.addQuadCurve(to: CGPoint(x: -16, y: 20), control: CGPoint(x: 0, y: 26))
            path.closeSubpath()
        }
        ink.fill(hood.offsetBy(dx: 5, dy: 7), with: .color(.black.opacity(0.32)))
        ink.fill(hood, with: .color(Color(hex: "263f52")))
        ink.stroke(hood, with: .color(Color(hex: "f5e3b5")), style: StrokeStyle(lineWidth: 3, lineJoin: .round))
        ink.fill(Path(roundedRect: CGRect(x: -8, y: -12, width: 16, height: 6), cornerRadius: 3),
                 with: .color(Color(hex: "e4aa6a")))
    }

    private func drawPort(_ position: BoardPortPosition, context: GraphicsContext, layout: BoardCoordinates) {
        let port = position.port
        let frame = layout.portFrame(position)
        let center = CGPoint(x: frame.midX, y: frame.midY)
        let radius = layout.scale
        let (a, b) = layout.edge(port.edge)
        let cargo = Terrain(rawValue: port.type)
        if let boat = layout.portArtwork.boat {
            let hull = frame.size
            if let landing = ThemeArt.asset("themes/\(theme.texture)/port-landing.webp") {
                drawLanding(landing, from: a, to: center, hull: hull, radius: radius, context: context)
                drawLanding(landing, from: b, to: center, hull: hull, radius: radius, context: context)
            } else {
                drawPier(from: a, and: b, to: center, radius: radius, context: context)
            }
            context.draw(Image(uiImage: boat), in: frame)
            let labelY = center.y - hull.height * (cargo == nil ? 0.04 : 0.12)
            caption("\(port.ratio):1", at: CGPoint(x: center.x, y: labelY),
                    context: context, size: max(6, hull.height * 0.24), color: Color(hex: "3c2920"))
            if let cargo, let icon = ThemeArt.resource(cargo, theme: theme) {
                ThemeArt.stage(context, icon, in: CGRect(x: center.x - hull.width * 0.19, y: center.y - hull.height * 0.01,
                                                       width: hull.width * 0.38, height: hull.height * 0.19))
            }
        } else {
            drawPier(from: a, and: b, to: center, radius: radius, context: context)
            let fontSize = layout.portArtwork.signFont(at: radius)
            let sign = Path(roundedRect: frame, cornerRadius: 4)
            context.fill(sign, with: .color(theme.color("token")))
            context.stroke(sign, with: .color(theme.color(cargo?.id ?? "edge")), lineWidth: 1.4)
            caption("\(port.ratio):1", at: center, context: context, size: fontSize, color: theme.color("tokenInk"))
        }
    }

    private func drawLanding(_ image: UIImage, from corner: CGPoint, to boat: CGPoint,
                             hull: CGSize, radius: CGFloat, context: GraphicsContext) {
        let dx = boat.x - corner.x
        let dy = boat.y - corner.y
        let distance = hypot(dx, dy)
        guard distance > 0 else { return }
        let ux = abs(dx) / distance
        let uy = abs(dy) / distance
        let width = radius * 0.20
        let clearance = min((hull.width + uy * width) / (2 * ux),
                            (hull.height + ux * width) / (2 * uy))
        let reach = max(0, distance - clearance - radius * 0.03)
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

    private func drawPieces(_ context: GraphicsContext, layout: BoardCoordinates) {
        var roads = game.roads
        for piece in game.blind ?? [] {
            if let id = piece.eid { roads[String(id)] = game.seat }
        }
        var route = Path()
        var all = Path()
        var owners: [Int: Path] = [:]
        let r = layout.scale
        let marked = showRoad ? Set(game.winningRoad) : []
        for (key, owner) in roads {
            guard let id = Int(key), game.board.edges.indices.contains(id) else { continue }
            let (a, b) = layout.edge(id)
            let segment = Path { $0.move(to: a); $0.addLine(to: b) }
            all.addPath(segment)
            owners[owner, default: Path()].addPath(segment)
            if marked.contains(id) { route.addPath(segment) }
        }
        func stroke(_ path: Path, _ color: Color, _ width: CGFloat) {
            context.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: r * width, lineCap: .round))
        }
        stroke(all.offsetBy(dx: r * 0.03, dy: r * 0.04), .black.opacity(0.32), 0.21)
        stroke(route, Color(hex: "#422411"), 0.31)
        stroke(route, Color(hex: "#ffcf38"), 0.27)
        stroke(all, .black.opacity(0.65), 0.20)
        for owner in owners.keys.sorted() {
            stroke(owners[owner, default: Path()], playerColor(owner), 0.15)
        }
        guard colorblind else { return }
        for (key, owner) in roads {
            guard let id = Int(key), game.board.edges.indices.contains(id) else { continue }
            let point = layout.midpoint(id)
            let radius = r * 0.15
            let badge = Path(ellipseIn: CGRect(x: point.x - radius, y: point.y - radius,
                                              width: 2 * radius, height: 2 * radius))
            context.fill(badge, with: .color(Color(hex: "#192535")))
            context.stroke(badge, with: .color(.white), lineWidth: r * 0.024)
            caption(seatLetter(owner), at: point, context: context, size: r * 0.21, color: .white)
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
                                 color: player.color.lowercased(), painted: ["tabletop", "atlas"].contains(theme.texture),
                                 badge: colorblind ? seatLetter(piece.owner) : nil)
        }
    }

    private func playerColor(_ id: Int) -> Color {
        Color(hex: game.players.first(where: { $0.id == id })?.color ?? "ebc673")
    }

    private func caption(_ text: String, at point: CGPoint, context: GraphicsContext, size: CGFloat, color: Color) {
        context.draw(Text(text).font(.system(size: size, weight: .bold, design: .rounded)).foregroundStyle(color), at: point)
    }
}
