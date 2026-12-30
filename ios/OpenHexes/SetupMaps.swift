import SwiftUI

struct SetupBoard: View {
    let preview: SetupPreview
    let softEdges: Bool
    var thumbnail = false
    var hasControls = false
    @Environment(\.layoutDirection) private var direction
    @Environment(\.gameTheme) private var theme

    var body: some View {
        Canvas { context, size in
            let frame = CGRect(origin: .zero, size: size)
            context.fill(Path(frame), with: .color(theme.color("sea")))
            if let water = ThemeArt.asset("themes/\(theme.texture)/\(theme.ocean).webp") {
                ThemeArt.stage(context, water, in: frame, fill: true, shade: theme.artShade)
            }
            let xs = preview.tiles.map(\.x)
            let ys = preview.tiles.map(\.y)
            guard let left = xs.min(), let right = xs.max(), let top = ys.min(), let bottom = ys.max() else { return }
            let margin = thumbnail ? 3.1 : 4.0
            let width = right - left + margin
            var r = min(size.width / width, size.height / (bottom - top + margin))
            var centerX = frame.midX
            func point(_ x: Double, _ y: Double) -> CGPoint {
                CGPoint(x: centerX + (x - (right + left) / 2) * r, y: frame.midY + (y - (bottom + top) / 2) * r)
            }
            // Keep the board centered unless a tile or boat would meet a 44 pt button inset by 8 pt.
            if hasControls {
                let sign: CGFloat = direction == .rightToLeft ? -1 : 1
                func overlaps(_ p: CGPoint, radius: CGFloat) -> Bool {
                    let dx = frame.midX - 30 - sign * (p.x - frame.midX)
                    let dy = frame.midY - 30 - abs(p.y - frame.midY)
                    return hypot(dx, dy) < 24 + radius
                }
                if preview.tiles.contains(where: { overlaps(point($0.x, $0.y), radius: r * 1.07) }) ||
                    preview.ports.contains(where: { overlaps(point($0.x, $0.y), radius: r * 0.36) }) {
                    r = min(r, max(0, size.width - 52) / width)
                    centerX -= sign * max(0, 52 - (size.width - width * r) / 2)
                }
            }
            for tile in preview.tiles {
                let path = hexPath(center: point(tile.x, tile.y), radius: r * 1.07)
                context.fill(path, with: .color(theme.color("shore")))
            }
            for tile in preview.tiles {
                let center = point(tile.x, tile.y)
                let terrain = tile.res.flatMap(Terrain.init(rawValue:))
                if thumbnail, let terrain, let image = ThemeArt.asset("themes/\(theme.texture)/\(terrain.id).webp") {
                    var layer = context
                    layer.clip(to: hexPath(center: center, radius: r))
                    ThemeArt.stage(layer, image, in: CGRect(x: center.x - r * 0.87, y: center.y - r, width: r * 1.74, height: r * 2), fill: true)
                } else {
                    ThemeArt.tile(context, theme: theme, terrain: terrain, number: tile.num,
                                  center: center, radius: r, soft: softEdges)
                }
            }
            if !thumbnail {
                for port in preview.ports {
                    let p = point(port.x, port.y)
                    if let boat = ThemeArt.asset("themes/\(theme.texture)/port-boat.webp") {
                        ThemeArt.stage(context, boat, in: CGRect(x: p.x - 0.23 * r, y: p.y - 0.27 * r, width: 0.46 * r, height: 0.54 * r))
                    } else {
                        context.draw(Image(systemName: "sailboat.fill"), in: CGRect(x: p.x - 0.2 * r, y: p.y - 0.2 * r, width: 0.4 * r, height: 0.4 * r))
                    }
                }
            }
        }
        .accessibilityHidden(true)
    }
}

struct MapGallery: View {
    @Binding var options: GameOptions
    let store: GameStore
    let online: Bool
    let maps: [CustomMap]
    let softEdges: Bool
    let selected: () -> Void
    let edit: () -> Void

    private var choices: [Option] {
        let ids = options.sailing ? ["homeWaters", "tradeWinds", "islands"] :
            ["classic", "mini", "ring", "extended", "big", "huge", "star", "kingdoms", "islands", "pangea"]
        return ids.compactMap { id in store.catalog.maps.first { $0.id == id } }
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                Button {
                    options.choose("auto")
                    selected()
                } label: {
                    HStack {
                        Label(store.t("Automatic board size"), systemImage: "wand.and.stars")
                        Spacer()
                        if options.shape == "auto" { Image(systemName: "checkmark") }
                    }
                    .frame(minHeight: 44)
                }.accessibilityIdentifier("map-auto")
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 144), spacing: 12)], spacing: 12) {
                    ForEach(choices) { map in
                        card(map.id, store.t(map.name), store.t(map.desc ?? ""))
                    }
                    ForEach(maps) { map in
                        card("custom", map.name, store.t("Custom map"), custom: map)
                    }
                }
                if AccountStore.shared.profile != nil {
                    Button(action: edit) { Label(store.t("Map editor"), systemImage: "map").frame(minHeight: 44) }
                        .accessibilityIdentifier("setup-map-editor")
                }
            }.padding()
        }
        .navigationTitle(store.t("Choose a map"))
    }

    private func card(_ shape: String, _ name: String, _ detail: String, custom: CustomMap? = nil) -> some View {
        var copy = options
        copy.shape = shape
        copy.custom = custom
        if shape != options.shape { copy.gold = nil }
        let board = store.preview(copy, online: online)
        let active = shape == options.shape && (shape != "custom" || options.custom == custom)
        return Button {
            options.choose(shape, custom: custom)
            selected()
        } label: {
            VStack(alignment: .leading, spacing: 5) {
                if let board {
                    SetupBoard(preview: board, softEdges: softEdges, thumbnail: true)
                        .frame(height: 132).clipShape(RoundedRectangle(cornerRadius: 14))
                        .overlay { RoundedRectangle(cornerRadius: 14).strokeBorder(Color.accentColor, lineWidth: active ? 3 : 0) }
                }
                HStack {
                    Text(name).font(.subheadline.bold())
                    if active { Image(systemName: "checkmark.circle.fill").foregroundStyle(.tint) }
                }
                if let board, !detail.contains(String(board.tiles.count)) {
                    Text(store.t("{n} hexes", ["n": board.tiles.count])).font(.caption)
                }
                Text(detail).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
            }.multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .topLeading)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("map-" + (custom?.name ?? shape))
    }
}

struct MapSetup: View {
    @Binding var options: GameOptions
    let store: GameStore
    let online: Bool
    let softEdges: Bool
    let title: String
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @State private var pendingSize: Double?
    @State private var dragging = false

    private var sample: GameOptions {
        var copy = options
        if let pendingSize { copy.size = Int(pendingSize) }
        return copy
    }

    var body: some View {
        Form {
            Section {
                if let board = store.preview(sample, online: online) {
                    SetupBoard(preview: board, softEdges: softEdges)
                        .frame(height: verticalSizeClass == .compact ? 220 : 264).listRowInsets(EdgeInsets())
                    if let issue = board.issue { Text(issue).foregroundStyle(.red).font(.footnote) }
                }
                if options.randomizedShape {
                    sizeControl
                }
                distribution("Resources", field: $options.resources, random: "chaos",
                             detail: store.t("Balanced keeps the usual resource mix. Random varies the amount of each resource."))
                distribution("Numbers", field: $options.numbers, random: "random",
                             detail: store.t("Balanced tries to separate 6s, 8s and matching numbers. Fully random allows them side by side."))
                if !online {
                    Button { options.shuffle() } label: { Label(store.t("Shuffle board"), systemImage: "shuffle") }
                        .accessibilityIdentifier("shuffle-map")
                }
                if let link = options.custom?.shareLink {
                    ShareLink(item: link) { Label(store.t("Share"), systemImage: "square.and.arrow.up") }
                }
            } footer: {
                VStack(alignment: .leading, spacing: 6) {
                    if online { Text(store.t("The board is randomized when the game starts.")) }
                    if !options.randomizedShape && options.shape != "custom" {
                        Text(store.t("Fixed coastline. Shuffle the terrain, numbers and harbors."))
                    }
                    if ["tradeWinds", "homeWaters"].contains(options.shape) || options.sailing && options.shape == "auto" {
                        Text(store.t("Earn 2 extra points for your first settlement on each new island."))
                    }
                }
            }
        }
        .contentMargins(.top, 6, for: .scrollContent)
        .navigationTitle(title)
    }

    private var sizeControl: some View {
        let value = Binding<Double>(get: { pendingSize ?? Double(options.size ?? 24) }, set: { pendingSize = $0 })
        return VStack {
            HStack {
                Text(store.t("Map size"))
                SetupInfo(title: store.t("Map size"), detail: store.t("Choose 12 to 60 hexes. Shuffling changes the coastline."))
                Spacer()
                Text(store.t("{n} hexes", ["n": Int(value.wrappedValue)])).monospacedDigit()
            }
            Slider(value: value, in: 12...60, step: 1) { Text(store.t("Map size")) }
                minimumValueLabel: { Text("12") } maximumValueLabel: { Text("60") }
                onEditingChanged: { changing in
                    dragging = changing
                    if !changing { options.size = Int(value.wrappedValue) }
                }
                .accessibilityIdentifier("map-size")
                .onChange(of: pendingSize) { _, size in
                    // VoiceOver adjustments can arrive without a drag gesture.
                    if !dragging, let size { options.size = Int(size) }
                }
        }
    }

    private func distribution(_ label: String, field: Binding<String?>, random: String, detail: String) -> some View {
        let choice = Binding(get: { field.wrappedValue ?? "balanced" }, set: { field.wrappedValue = $0 })
        return HStack(spacing: 2) {
            Text(store.t(label))
            SetupInfo(title: store.t(label), detail: detail)
            Spacer()
            Picker(store.t(label), selection: choice) {
                Text(store.t("Balanced")).tag("balanced")
                Text(store.t(random == "chaos" ? "Random" : "Fully random")).tag(random)
            }
            .labelsHidden()
            .accessibilityIdentifier("distribution-" + random)
        }
        .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 16))
    }
}
