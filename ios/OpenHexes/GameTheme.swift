import ImageIO
import SwiftUI

// The raw values retain the preferences written by the first native build.
enum BoardStyle: String, CaseIterable, Identifiable {
    case tabletop, competitive, atlas, pixel, storybook, moonlit
    var id: String { rawValue }

    var themeID: String {
        switch self {
        case .tabletop: "classic-tabletop"
        case .competitive: "clean-competitive"
        case .atlas: "captains-atlas"
        case .pixel: "modern-hybrid"
        case .storybook: "mediterranean-paint"
        case .moonlit: "moonlit-harbor"
        }
    }

    var name: String {
        switch self {
        case .tabletop: "Classic Tabletop"
        case .competitive: "Clean Competitive"
        case .atlas: "Captain’s Atlas"
        case .pixel: "Modern Hybrid"
        case .storybook: "Mediterranean Paint"
        case .moonlit: "Moonlit Harbor"
        }
    }
}

struct GameTheme: Decodable, Equatable {
    let name: String
    let texture: String
    let typography: String
    let colors: [String: String]
    var dark = false
    var custom = false
    var adaptiveColors = false
    var roadSeams = false
    var tableFrame = TableFrame.walnut
    var showsFrame = true
    var uprightBoard = false
    var physicalDetails = true
    var skeuomorphic: Bool { classicArtwork && physicalDetails }

    enum CodingKeys: String, CodingKey { case name, texture, typography, colors }

    static let classic = GameTheme(name: "Classic Tabletop", texture: "tabletop", typography: "classic", colors: [
        "background": "#ecdbb8", "panel": "#f6e7c5", "raised": "#fff2d8", "border": "#b79666",
        "text": "#30251b", "muted": "#65523d", "accent": "#a23625", "accentInk": "#fff8e9",
        "action": "#b83b27", "actionInk": "#ffffff", "sea": "#328eac", "seaDeep": "#1c6589",
        "shore": "#e7ba74", "edge": "#855731", "token": "#fff0ce", "tokenInk": "#433021", "hot": "#a63a27"
    ])

    func color(_ key: String) -> Color {
        Color(hex: colors[key] ?? Self.classic.colors[key] ?? "#9eaeb1")
    }

    var heading: Font.Design { typography == "modern" ? .default : .serif }
    var classicArtwork: Bool { texture == "tabletop" && !custom }
    var paintedCoast: Bool { !custom && (texture == "tabletop" || texture == "atlas") }
    var ocean: String {
        if texture == "tabletop" { return "sea-panorama" }
        return texture == "atlas" && !custom ? "chart-sea" : "sea"
    }
}

private struct GameThemeKey: EnvironmentKey {
    static let defaultValue = GameTheme.classic
}

extension EnvironmentValues {
    var gameTheme: GameTheme {
        get { self[GameThemeKey.self] }
        set { self[GameThemeKey.self] = newValue }
    }
}

struct ImportedTheme: Codable, Identifiable {
    let id: UUID
    let name: String
    let source: String
}

enum ThemeArt {
    private static let images = NSCache<NSString, UIImage>()

    static func asset(_ path: String) -> UIImage? {
        if let cached = images.object(forKey: path as NSString) { return cached }
        guard let directory = Bundle.main.resourceURL else { return nil }
        let file = directory.appendingPathComponent(path)
        guard let source = CGImageSourceCreateWithURL(file as CFURL, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceThumbnailMaxPixelSize: 1850,
                kCGImageSourceShouldCacheImmediately: true
              ] as CFDictionary) else { return nil }
        let result = UIImage(cgImage: image)
        images.totalCostLimit = 48 * 1024 * 1024
        images.setObject(result, forKey: path as NSString, cost: image.bytesPerRow * image.height)
        return result
    }

    static func stage(_ context: GraphicsContext, _ image: UIImage, in rect: CGRect, fill: Bool = false) {
        let xScale = rect.width / image.size.width
        let yScale = rect.height / image.size.height
        let scale = fill ? max(xScale, yScale) : min(xScale, yScale)
        let dimensions = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        var layer = context
        layer.clip(to: Path(rect))
        layer.draw(Image(uiImage: image), in: CGRect(x: rect.midX - dimensions.width / 2,
                                                     y: rect.midY - dimensions.height / 2,
                                                     width: dimensions.width, height: dimensions.height))
    }

    static func resource(_ resource: Terrain, theme: GameTheme, card: Bool = false) -> UIImage? {
        if theme.skeuomorphic {
            return asset("themes/tabletop/\(card ? "cards" : "icons")/\(resource.id).webp")
        }
        return asset("themes/resources/\(resource.id).webp")
    }

    static func tile(_ context: GraphicsContext, theme: GameTheme, terrain: Terrain?, number: Int?,
                     center: CGPoint, radius: CGFloat, soft: Bool, highlighted: Bool = false, blocked: Bool = false,
                     orientation: BoardOrientation = .original) {
        let hex = hexPath(center: center, radius: radius - 0.3, orientation: orientation)
        let frame = CGRect(x: center.x - radius * 0.88, y: center.y - radius * 1.02,
                           width: radius * 1.76, height: radius * 2.04)
        let resource = terrain?.id ?? "seaDeep"
        let color = theme.color(resource)
        let suffix = theme.classicArtwork ? (soft ? "-edge-soft" : "-edge-natural") : ""
        if let terrain, let painting = asset("themes/\(theme.texture)/\(terrain.id)\(suffix).webp") {
            var mask = context
            let tileEdge = theme.classicArtwork && soft ? radius * 0.985 : radius
            mask.clip(to: hexPath(center: center, radius: tileEdge, orientation: orientation))
            if !theme.classicArtwork { mask.fill(hex, with: .color(color)) }
            // Turn only the painted terrain. Its number, dots, robber and
            // fallback symbols use the original, upright graphics context.
            if orientation == .upright {
                mask.translateBy(x: center.x, y: center.y)
                mask.rotate(by: .radians(orientation.radians))
                mask.translateBy(x: -center.x, y: -center.y)
            }
            stage(mask, painting, in: frame, fill: true)
        } else {
            context.fill(hex, with: .linearGradient(Gradient(colors: [color, color.opacity(0.68)]),
                startPoint: frame.origin, endPoint: CGPoint(x: frame.maxX, y: frame.maxY)))
            if !blocked {
                let glyph = terrain?.icon ?? "questionmark"
                context.draw(Text(Image(systemName: glyph)).font(.system(size: radius * 0.53, weight: .semibold))
                    .foregroundColor(theme.color("token")), at: CGPoint(x: center.x, y: center.y - (number == nil ? 0 : radius * 0.45)))
            }
        }
        if theme.texture == "competitive" || highlighted {
            context.stroke(hex, with: .color(theme.color(highlighted ? "token" : "edge")),
                           lineWidth: max(0.8, radius * (highlighted ? 0.067 : 0.033)))
        }
        guard let terrain, terrain != .desert else { return }
        // On a blocked hex, reserve the upper half for the robber. Keep the
        // number, probability dots and optional color ring together.
        let tokenCenter = CGPoint(x: center.x, y: center.y + (blocked ? radius * 0.14 : 0))
        let tokenSize = max(10, radius * 0.74)
        let tokenRect = CGRect(x: tokenCenter.x - tokenSize / 2, y: tokenCenter.y - tokenSize / 2,
                               width: tokenSize, height: tokenSize)
        if theme.classicArtwork, let token = asset("themes/tabletop/numbers/\(number.map(String.init) ?? "unknown").webp") {
            var face = context
            if theme.skeuomorphic {
                face.addFilter(.shadow(color: .black.opacity(0.45), radius: radius * 0.013, x: radius * 0.017, y: radius * 0.022))
            }
            face.draw(Image(uiImage: token), in: tokenRect)
        } else {
            let ink = theme.color(number == 6 || number == 8 ? "hot" : "tokenInk")
            context.fill(Path(ellipseIn: tokenRect.offsetBy(dx: 0, dy: 1.4)), with: .color(.black.opacity(0.3)))
            context.fill(Path(ellipseIn: tokenRect), with: .color(theme.color("token")))
            context.stroke(Path(ellipseIn: tokenRect), with: .color(theme.color("edge")), lineWidth: 0.85)
            let size = max(7, radius * 0.39)
            context.draw(Text(number.map(String.init) ?? "?").font(.system(size: size, weight: .heavy, design: theme.heading))
                .foregroundColor(ink), at: CGPoint(x: tokenCenter.x, y: tokenCenter.y - (number == nil ? 0 : tokenSize * 0.08)))
            if let number {
                let count = max(0, 6 - abs(7 - number))
                let step = tokenSize * 0.105
                for pip in 0..<count {
                    let x = tokenCenter.x + (Double(pip) - Double(count - 1) / 2) * step
                    let dot = CGRect(x: x - step * 0.27, y: tokenCenter.y + tokenSize * 0.19, width: step * 0.54, height: step * 0.54)
                    context.fill(Path(ellipseIn: dot), with: .color(ink))
                }
            }
        }
        if theme.adaptiveColors, Terrain.resources.contains(terrain) {
            let width = max(1.5, radius * 0.065)
            let ring = Path(ellipseIn: tokenRect.insetBy(dx: -width / 2, dy: -width / 2))
            context.stroke(ring, with: .color(.black.opacity(0.68)), lineWidth: width * 1.5)
            context.stroke(ring, with: .color(color), lineWidth: width)
        }
    }
}
