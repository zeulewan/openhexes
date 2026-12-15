import SwiftUI

struct MapEditor: View {
    let map: CustomMap?
    let store: GameStore
    let softEdges: Bool
    let save: (CustomMap) -> Void

    @Environment(\.gameTheme) private var theme
    @Environment(\.dismiss) private var dismiss
    @State private var account = AccountStore.shared
    @State private var terrain: Terrain? = .wood
    @State private var editing: [CustomMap.Tile] = []
    @State private var number: Int?
    @State private var remove = false
    @State private var name = ""
    @State private var showingLibrary = false
    @State private var importing = false
    @State private var code = ""
    @State private var invalid = false
    @State private var replacing = false
    @State private var started = false

    private let grid = (-5...5).flatMap { q in
        (max(-5, -q - 5)...min(5, -q + 5)).map { r in CustomMap.Tile(q: q, r: r) }
    }

    private var current: CustomMap {
        let clean = CustomMap.label(name)
        return CustomMap(name: clean.isEmpty ? store.t("Custom map") : clean, tiles: editing)
    }

    var body: some View {
        VStack(spacing: 10) {
            HStack {
                TextField(store.t("Name"), text: $name)
                    .textFieldStyle(.roundedBorder)
                    .accessibilityIdentifier("map-name")
                    .onChange(of: name) { _, value in
                        if value.unicodeScalars.count > 24 { name = CustomMap.label(value) }
                    }
                Button { showingLibrary = true } label: {
                    Label(store.t("My maps"), systemImage: "folder")
                }
                .accessibilityIdentifier("my-maps")
            }
            board.frame(minHeight: 160)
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
                Spacer()
                Text("\(editing.count) / 91").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
            }
            .disabled(remove)
            Toggle(store.t("Erase tile"), isOn: $remove).font(.subheadline).frame(minHeight: 44)
            HStack {
                Button { code = ""; importing = true } label: {
                    Label(store.t("Import map"), systemImage: "square.and.arrow.down")
                }
                .accessibilityIdentifier("import-map")
                Spacer()
                if let link = current.shareLink {
                    ShareLink(item: link) { Label(store.t("Share"), systemImage: "square.and.arrow.up") }
                        .accessibilityIdentifier("share-map")
                }
            }
            .buttonStyle(.bordered)
            if let message = account.mapMessage { Text(store.t(message)).font(.footnote).foregroundStyle(.secondary) }
        }
        .padding()
        .disabled(account.busy || account.syncingMaps)
        .navigationTitle(store.t("Map editor"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button(store.t("Close")) { dismiss() } }
            ToolbarItem(placement: .confirmationAction) {
                Button(store.t("Save")) {
                    if account.maps.contains(where: { $0.name == current.name && $0 != current }) { replacing = true } else { persist() }
                }
                .disabled(editing.count < 3 || !current.valid || account.busy || account.syncingMaps)
                .accessibilityIdentifier("save-map")
            }
        }
        .onAppear {
            if !started {
                started = true
                if let map { load(map) }
            }
        }
        .task { if account.profile != nil { await account.updateMaps() } }
        .sheet(isPresented: $showingLibrary) { library }
        .alert(store.t("Paste a map link or code"), isPresented: $importing) {
            TextField(store.t("Paste a map link or code"), text: $code)
                .textInputAutocapitalization(.never).autocorrectionDisabled()
            Button(store.t("Import map")) {
                guard let map = CustomMap.imported(code) else { invalid = true; return }
                load(map)
            }
            Button(store.t("Cancel"), role: .cancel) {}
        }
        .alert(store.t("Invalid code"), isPresented: $invalid) { Button("OK") {} }
        .confirmationDialog(store.t("Replace \"{name}\"?", ["name": current.name]), isPresented: $replacing, titleVisibility: .visible) {
            Button(store.t("Save"), role: .destructive) { persist() }
            Button(store.t("Cancel"), role: .cancel) {}
        }
    }

    private var library: some View {
        NavigationStack {
            List {
                Section(account.profile?.username ?? store.t("This device")) {
                    ForEach(account.maps) { item in
                        HStack {
                            Button {
                                load(item)
                                showingLibrary = false
                            } label: {
                                VStack(alignment: .leading) {
                                    Text(item.name)
                                    Text(store.t("{n} hexes", ["n": item.tiles.count])).font(.caption).foregroundStyle(.secondary)
                                }
                                .frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            if let link = item.shareLink {
                                ShareLink(item: link) { Image(systemName: "square.and.arrow.up").frame(width: 44, height: 44) }
                                    .accessibilityLabel(store.t("Share"))
                            }
                        }
                        .buttonStyle(.borderless)
                        .swipeActions {
                            Button(store.t("Delete"), role: .destructive) {
                                Task { await account.updateMaps(item, remove: true) }
                            }
                        }
                    }
                    Button(store.t("Create map")) {
                        name = ""
                        editing = []
                        showingLibrary = false
                    }
                }
                if let message = account.mapMessage { Text(store.t(message)).foregroundStyle(.secondary) }
            }
            .disabled(account.syncingMaps)
            .navigationTitle(store.t("My maps"))
            .toolbar { Button(store.t("Close")) { showingLibrary = false } }
        }
    }

    private var board: some View {
        GeometryReader { proxy in
            let radius = max(18, min(proxy.size.width / 19.5, proxy.size.height / 17.4))
            let size = CGSize(width: max(proxy.size.width, 19.5 * radius), height: max(proxy.size.height, 17.4 * radius))
            ScrollView([.horizontal, .vertical]) {
                ZStack {
                    theme.color("seaDeep")
                    if let water = ThemeArt.asset("themes/\(theme.texture)/\(theme.ocean).webp") {
                        Image(uiImage: water).resizable().scaledToFill()
                            .frame(width: size.width, height: size.height).clipped()
                    }
                    ForEach(grid) { tile in
                        cell(tile, radius: radius)
                            .position(x: size.width / 2 + sqrt(3) * (Double(tile.q) + Double(tile.r) / 2) * radius,
                                      y: size.height / 2 + 1.5 * Double(tile.r) * radius)
                    }
                }
                .frame(width: size.width, height: size.height)
            }
            .defaultScrollAnchor(.center)
            .clipShape(RoundedRectangle(cornerRadius: 21))
        }
    }

    private func cell(_ tile: CustomMap.Tile, radius: CGFloat) -> some View {
        let painted = editing.first { $0.id == tile.id }
        return Button {
            editing.removeAll { $0.id == tile.id }
            if !remove {
                editing.append(CustomMap.Tile(q: tile.q, r: tile.r, res: terrain?.id, num: terrain == .desert ? nil : number))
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
        .accessibilityLabel("\(tile.q), \(tile.r)")
        .accessibilityValue(painted.map { entry in
            let material = entry.res.flatMap(Terrain.init(rawValue:)).map { store.t($0.name) } ?? store.t("Random")
            return [material, entry.num.map(String.init)].compactMap { $0 }.joined(separator: ", ")
        } ?? "")
    }

    private func load(_ map: CustomMap) {
        editing = map.tiles
        name = map.name
    }

    private func persist() {
        let map = current
        Task {
            if await account.updateMaps(map) { save(map) }
        }
    }
}

private struct HexCell: Shape {
    func path(in rect: CGRect) -> Path {
        hexPath(center: CGPoint(x: rect.midX, y: rect.midY), radius: rect.width / 2 - 1)
    }
}
