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
        case .wood: "Madera"
        case .brick: "Arcilla"
        case .sheep: "Lana"
        case .wheat: "Trigo"
        case .ore: "Mineral"
        case .desert: "Desierto"
        case .gold: "Oro"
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

private struct BoardCoordinates {
    let board: Game.Board
    let size: CGSize
    let zoom: CGFloat
    let translation: CGSize
    private let bounds: (minX: Double, maxX: Double, minY: Double, maxY: Double)

    init(board: Game.Board, size: CGSize, zoom: CGFloat, translation: CGSize) {
        self.board = board
        self.size = size
        self.zoom = zoom
        self.translation = translation
        var x: [Double] = []
        var y: [Double] = []
        for tile in board.tiles {
            x.append(contentsOf: [tile.x - 0.9, tile.x + 0.9])
            y.append(contentsOf: [tile.y - 1.05, tile.y + 1.05])
        }
        for port in board.ports {
            x.append(contentsOf: [port.x - 0.5, port.x + 0.5])
            y.append(contentsOf: [port.y - 0.45, port.y + 0.45])
        }
        bounds = (x.min() ?? board.bounds.minX, x.max() ?? board.bounds.maxX,
                  y.min() ?? board.bounds.minY, y.max() ?? board.bounds.maxY)
    }

    var scale: CGFloat {
        let b = bounds
        return max(1, min((size.width - 12) / (b.maxX - b.minX), (size.height - 12) / (b.maxY - b.minY))) * zoom
    }

    func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
        let b = bounds
        return CGPoint(x: size.width / 2 + (x - (b.minX + b.maxX) / 2) * scale + translation.width,
                       y: size.height / 2 + (y - (b.minY + b.maxY) / 2) * scale + translation.height)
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
    let selection: String?
    let select: (Int) -> Void
    @Environment(\.gameTheme) private var theme
    @ScaledMetric(relativeTo: .caption2) private var labelSize = 12.0
    @State private var zoom = 1.0
    @State private var offset = CGSize.zero
    @GestureState private var pinch = 1.0
    @GestureState private var drag = CGSize.zero

    var body: some View {
        GeometryReader { geometry in
            let layout = BoardCoordinates(board: game.board, size: geometry.size, zoom: zoom * pinch,
                                          translation: CGSize(width: offset.width + drag.width, height: offset.height + drag.height))
            ZStack(alignment: .bottomTrailing) {
                Canvas { context, size in
                    drawWater(context, size: size)
                    drawCoast(context, layout: layout)
                    drawTerrain(context, layout: layout)
                    drawPieces(context, layout: layout)
                    drawTargets(context, layout: layout)
                }
                .accessibilityHidden(true)
                .contentShape(Rectangle())
                .gesture(SpatialTapGesture().onEnded { hit($0.location, layout: layout) })
                .simultaneousGesture(MagnifyGesture()
                    .updating($pinch) { value, state, _ in state = value.magnification }
                    .onEnded { zoom = min(4, max(1, zoom * $0.magnification)); if zoom == 1 { offset = .zero } })
                .simultaneousGesture(DragGesture(minimumDistance: 14)
                    .updating($drag) { value, state, _ in if zoom > 1 { state = value.translation } }
                    .onEnded { if zoom > 1 {
                        offset.width = max(-geometry.size.width * zoom, min(geometry.size.width * zoom, offset.width + $0.translation.width))
                        offset.height = max(-geometry.size.height * zoom, min(geometry.size.height * zoom, offset.height + $0.translation.height))
                    } })
                let targets = locations(layout)
                ForEach(targets) { target in
                    Button { select(target.id) } label: { Color.clear.frame(width: 24, height: 24) }
                        .position(target.location)
                        .allowsHitTesting(false)
                        .accessibilityLabel("\(target.label), \(target.id + 1)")
                        .opacity(0.02)
                }
                HStack(spacing: 6) {
                    if zoom > 1 {
                        Button { zoom = 1; offset = .zero } label: {
                            Image(systemName: "viewfinder").frame(width: 33, height: 33)
                        }
                        .accessibilityLabel("Fit board")
                    }
                    Button { zoom = min(4, zoom * 1.35) } label: {
                        Image(systemName: "plus.magnifyingglass").frame(width: 33, height: 33)
                    }
                    .accessibilityLabel("Zoom in")
                }
                .buttonStyle(.plain)
                .foregroundStyle(.white)
                .background(.black.opacity(0.3), in: Capsule())
                .padding(8)
            }
        }
        .background(theme.color("seaDeep"))
        .clipShape(RoundedRectangle(cornerRadius: 22))
        .accessibilityIdentifier("match-board")
    }

    private struct Target: Identifiable {
        let id: Int
        let location: CGPoint
        let label: String
    }

    private func locations(_ layout: BoardCoordinates) -> [Target] {
        guard let selection else { return [] }
        return (game.choices[selection] ?? []).compactMap { id in
            switch selection {
            case "placeRoad", "road":
                guard game.board.edges.indices.contains(id) else { return nil }
                return Target(id: id, location: layout.midpoint(id), label: "Road location")
            case "moveRobber":
                guard let tile = game.board.tiles.first(where: { $0.id == id }) else { return nil }
                return Target(id: id, location: layout.point(tile.x, tile.y), label: "Robber location")
            default:
                guard game.board.vertices.indices.contains(id) else { return nil }
                return Target(id: id, location: layout.vertex(id), label: "Building location")
            }
        }
    }

    private func hit(_ point: CGPoint, layout: BoardCoordinates) {
        let nearest = locations(layout).map { target in
            (target, hypot(point.x - target.location.x, point.y - target.location.y))
        }.min { $0.1 < $1.1 }
        if let (target, distance) = nearest, distance < min(29, max(15, layout.scale * 0.55)) {
            select(target.id)
        }
    }

    private func drawWater(_ context: GraphicsContext, size: CGSize) {
        let frame = CGRect(origin: .zero, size: size)
        context.fill(Path(frame), with: .color(theme.color("seaDeep")))
        if let image = ThemeArt.asset("themes/\(theme.texture)/\(theme.ocean).webp") {
            ThemeArt.stage(context, image, in: frame, fill: true, shade: theme.artShade)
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
        let roll = game.phase == "roll" || game.phase == "setup" ? nil : game.dice?.reduce(0, +)
        for tile in game.board.tiles {
            let center = layout.point(tile.x, tile.y)
            ThemeArt.tile(context, theme: theme, terrain: tile.res.flatMap(Terrain.init(rawValue:)),
                          number: tile.num, center: center, radius: radius, soft: fadedEdges,
                          highlighted: tile.num != nil && tile.num == roll)
            if game.board.robber == tile.id && game.board.robberHidden != true {
                let icon = Text(Image(systemName: "person.crop.circle.fill"))
                    .font(.system(size: max(10, radius * 0.42))).foregroundColor(.black)
                let position = CGPoint(x: center.x + radius * 0.43, y: center.y + radius * 0.43)
                let halo = CGRect(x: position.x - radius * 0.22, y: position.y - radius * 0.22,
                                  width: radius * 0.44, height: radius * 0.44)
                context.fill(Path(ellipseIn: halo), with: .color(theme.color("token")))
                context.draw(icon, at: position)
            }
        }
        for port in game.board.ports {
            drawPort(port, context: context, layout: layout)
        }
    }

    private func drawPort(_ port: Game.Board.Port, context: GraphicsContext, layout: BoardCoordinates) {
        let center = layout.point(port.x, port.y)
        let radius = layout.scale
        let cargo = Terrain(rawValue: port.type)
        if theme.texture != "competitive",
           let boat = ThemeArt.asset("themes/\(theme.texture)/port-boat.webp") {
            let shore = layout.midpoint(port.edge)
            let distance = hypot(center.x - shore.x, center.y - shore.y)
            if let landing = ThemeArt.asset("themes/\(theme.texture)/port-landing.webp") {
                var dock = context
                dock.translateBy(x: shore.x, y: shore.y)
                dock.rotate(by: .radians(atan2(center.y - shore.y, center.x - shore.x) - .pi / 2))
                ThemeArt.stage(dock, landing, in: CGRect(x: -radius * 0.27, y: -1,
                    width: radius * 0.54, height: distance * 0.83))
            }
            let size = max(17, radius * 0.69)
            ThemeArt.stage(context, boat, in: CGRect(x: center.x - size / 2, y: center.y - size / 2, width: size, height: size))
            caption("\(port.ratio):1", at: CGPoint(x: center.x, y: center.y - (cargo == nil ? 1 : size * 0.22)),
                    context: context, size: max(6, radius * 0.18), color: Color(hex: "3c2920"))
            if let cargo, let icon = ThemeArt.resource(cargo, theme: theme) {
                ThemeArt.stage(context, icon, in: CGRect(x: center.x - size * 0.17, y: center.y - size * 0.09,
                                                       width: size * 0.34, height: size * 0.25))
            }
        } else {
            let width = max(18, radius * 0.70)
            let sign = Path(roundedRect: CGRect(x: center.x - width / 2, y: center.y - 7, width: width, height: 14),
                            cornerRadius: 4)
            context.fill(sign, with: .color(theme.color("token")))
            context.stroke(sign, with: .color(theme.color(cargo?.id ?? "edge")), lineWidth: 1.4)
            caption("\(port.ratio):1", at: center, context: context, size: min(labelSize, max(6, radius * 0.3)),
                    color: theme.color("tokenInk"))
        }
    }

    private func drawPieces(_ context: GraphicsContext, layout: BoardCoordinates) {
        for (key, owner) in game.roads {
            if let id = Int(key) { road(id, color: playerColor(owner), context: context, layout: layout) }
        }
        for (key, piece) in game.buildings {
            if let id = Int(key) { building(id, type: piece.type, owner: piece.owner, context: context, layout: layout) }
        }
        for piece in game.blind ?? [] {
            if let id = piece.eid { road(id, color: playerColor(game.seat), context: context, layout: layout) }
            if let id = piece.vid { building(id, type: piece.type ?? "settlement", owner: game.seat, context: context, layout: layout) }
        }
    }

    private func road(_ id: Int, color: Color, context: GraphicsContext, layout: BoardCoordinates) {
        guard game.board.edges.indices.contains(id) else { return }
        let (a, b) = layout.edge(id)
        let path = Path { $0.move(to: a); $0.addLine(to: b) }
        let width = max(3, min(7, layout.scale * 0.15))
        context.stroke(path, with: .color(.black.opacity(0.65)), style: StrokeStyle(lineWidth: width + 2, lineCap: .round))
        context.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: width, lineCap: .round))
    }

    private func building(_ id: Int, type: String, owner: Int, context: GraphicsContext, layout: BoardCoordinates) {
        guard game.board.vertices.indices.contains(id) else { return }
        let position = layout.vertex(id)
        let palette = ["#e53935": "red", "#1e88e5": "blue", "#ff9800": "orange", "#f5f5f5": "white",
                       "#43a047": "green", "#8e24aa": "purple", "#00acc1": "teal", "#795548": "brown"]
        let color = game.players.first(where: { $0.id == owner })?.color.lowercased() ?? ""
        if ["tabletop", "atlas"].contains(theme.texture), let shade = palette[color],
           let painting = ThemeArt.asset("themes/tabletop/buildings/\(type)-\(shade).webp") {
            let size = max(16, min(82, layout.scale * 0.65))
            ThemeArt.stage(context, painting, in: CGRect(x: position.x - size / 2, y: position.y - size * 0.74,
                                                         width: size, height: size))
        } else {
            let symbol = Text(Image(systemName: type == "city" ? "building.2.crop.circle.fill" : "house.circle.fill"))
                .font(.system(size: max(13, min(34, layout.scale * 0.52))))
                .foregroundColor(playerColor(owner))
            context.draw(symbol, at: position)
        }
    }

    private func drawTargets(_ context: GraphicsContext, layout: BoardCoordinates) {
        for target in locations(layout) {
            let radius = max(4, min(9, layout.scale * 0.16))
            let p = target.location
            let mark = Path(ellipseIn: CGRect(x: p.x - radius, y: p.y - radius, width: radius * 2, height: radius * 2))
            context.fill(mark, with: .color(.black.opacity(0.53)))
            context.stroke(mark, with: .color(theme.color("token")), lineWidth: 1.8)
        }
    }

    private func playerColor(_ id: Int) -> Color {
        Color(hex: game.players.first(where: { $0.id == id })?.color ?? "ebc673")
    }

    private func caption(_ text: String, at point: CGPoint, context: GraphicsContext, size: CGFloat, color: Color) {
        context.draw(Text(text).font(.system(size: size, weight: .bold, design: .rounded)).foregroundStyle(color), at: point)
    }
}
