import SwiftUI

struct MapEditor: View {
    let map: CustomMap?
    let store: GameStore
    let softEdges: Bool
    let save: (CustomMap) -> Void

    @Environment(\.gameTheme) private var theme
    @Environment(\.dismiss) private var dismiss
    @State private var terrain: Terrain? = .wood
    @State private var editing: [CustomMap.Tile] = []
    @State private var number: Int?
    @State private var remove = false

    private let grid = (-3...3).flatMap { q in
        (max(-3, -q - 3)...min(3, -q + 3)).map { r in CustomMap.Tile(q: q, r: r) }
    }

    var body: some View {
        VStack(spacing: 12) {
            GeometryReader { proxy in
                let size = proxy.size
                let radius = min(size.width / 13, size.height / 11.5)
                let center = CGPoint(x: size.width / 2, y: size.height / 2)
                ZStack {
                    theme.color("seaDeep")
                    if let water = ThemeArt.asset("themes/\(theme.texture)/\(theme.ocean).webp") {
                        Image(uiImage: water).resizable().scaledToFill()
                            .frame(width: size.width, height: size.height).clipped()
                    }
                    ForEach(grid) { tile in
                        let painted = editing.first { $0.id == tile.id }
                        Button {
                            editing.removeAll { $0.id == tile.id }
                            if !remove {
                                editing.append(CustomMap.Tile(q: tile.q, r: tile.r, res: terrain?.id,
                                                              num: terrain == .desert ? nil : number))
                            }
                        } label: {
                            Canvas { context, square in
                                let center = CGPoint(x: square.width / 2, y: square.height / 2)
                                if let painted {
                                    ThemeArt.tile(context, theme: theme, terrain: painted.res.flatMap(Terrain.init(rawValue:)),
                                                  number: painted.num, center: center, radius: radius, soft: softEdges)
                                } else {
                                    let cell = hexPath(center: center, radius: radius - 1)
                                    context.fill(cell, with: .color(theme.color("seaDeep").opacity(0.45)))
                                    context.stroke(cell, with: .color(theme.color("token").opacity(0.6)), lineWidth: 1)
                                }
                            }
                            .frame(width: radius * 2, height: radius * 2)
                            .contentShape(HexCell())
                        }
                        .buttonStyle(.plain)
                        .position(x: center.x + sqrt(3) * (Double(tile.q) + Double(tile.r) / 2) * radius,
                                  y: center.y + 1.5 * Double(tile.r) * radius)
                        .accessibilityLabel("\(tile.q), \(tile.r)")
                        .accessibilityValue(painted.map { entry in
                            let material = entry.res.flatMap(Terrain.init(rawValue:)).map { store.t($0.name) } ?? store.t("Random")
                            return [material, entry.num.map(String.init)].compactMap { $0 }.joined(separator: ", ")
                        } ?? "")
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: 21))
            }
            .frame(minHeight: 160)
            HStack {
                Picker(store.t("Resource"), selection: $terrain) {
                    Text(store.t("Random")).tag(nil as Terrain?)
                    ForEach(Terrain.allCases) { Text(store.t($0.name)).tag(Optional($0)) }
                }
                Picker(store.t("Number"), selection: $number) {
                    Text(store.t("Random")).tag(nil as Int?)
                    ForEach([2, 3, 4, 5, 6, 8, 9, 10, 11, 12], id: \.self) { Text(String($0)).tag(Optional($0)) }
                }
                .disabled(terrain == .desert)
            }
            .disabled(remove)
            Toggle(store.t("Erase tile"), isOn: $remove)
                .font(.subheadline)
                .frame(minHeight: 44)
            Text("\(editing.count) / 37").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
        }
        .padding()
        .navigationTitle(store.t("Map editor"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button(store.t("Close")) { dismiss() } }
            ToolbarItem(placement: .confirmationAction) {
                Button(store.t("Save")) { save(CustomMap(tiles: editing)) }.disabled(editing.count < 3)
            }
        }
        .onAppear { editing = map?.tiles ?? [] }
    }
}

private struct HexCell: Shape {
    func path(in rect: CGRect) -> Path {
        hexPath(center: CGPoint(x: rect.midX, y: rect.midY), radius: rect.width / 2 - 1)
    }
}
