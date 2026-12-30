import SwiftUI

struct SetupPreview: Decodable {
    let shape: String
    let tiles: [Game.Board.Tile]
    let ports: [Game.Board.Port]
    let target: Int
    let issue: String?
}

extension GameOptions {
    var sailing: Bool { modes.contains("seafaring") }
    var randomizedShape: Bool { ["pangea", "islands"].contains(shape) }
    var hidesBoard: Bool { !modes.isDisjoint(with: ["flipped", "hiddenNumbers", "fog", "discovery"]) }

    mutating func shuffle() { seed = Int.random(in: 1...2_147_483_647) }

    mutating func choose(_ map: String, custom selected: CustomMap? = nil) {
        if map != shape {
            gold = nil
            if !["classic", "seafaring"].contains(preset) { preset = "custom" }
            if inherited == true { target = nil }
        }
        shape = map
        custom = selected
        shuffle()
    }
}

struct SetupInfo: View {
    let title: String
    let detail: String
    @State private var showing = false

    var body: some View {
        Button { showing = true } label: {
            Image(systemName: "info.circle")
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.borderless)
        .accessibilityLabel(title)
        .accessibilityHint(detail)
        .popover(isPresented: $showing) {
            VStack(alignment: .leading, spacing: 10) {
                Text(title).font(.headline)
                Text(detail).font(.body)
            }
            .fixedSize(horizontal: false, vertical: true)
            .padding(18)
            .frame(idealWidth: 300, maxWidth: 320)
            .presentationCompactAdaptation(.popover)
        }
    }
}

struct PlayerNameField: View {
    let store: GameStore
    @Binding var guest: String
    let username: String?

    var body: some View {
        if let username {
            LabeledContent(store.t("Username"), value: username)
        } else {
            TextField(store.t("Name"), text: $guest)
                .textContentType(.nickname)
                .onChange(of: guest) { _, value in guest = String(value.prefix(16)) }
        }
    }
}

struct DiscardTimerPicker: View {
    let store: GameStore
    @Binding var seconds: Int

    var body: some View {
        let title = store.t("Discard timer")
        HStack(spacing: 0) {
            Text(title)
            SetupInfo(title: title, detail: store.t("When time runs out, the game discards at random for anyone still choosing."))
            Spacer(minLength: 4)
            Picker(title, selection: $seconds) {
                ForEach(store.catalog.discardTimerOptions, id: \.self) { value in
                    Text(value == 0 ? store.t("Off") : store.t("{n} s", ["n": value])).tag(value)
                }
            }
            .pickerStyle(.menu)
            .labelsHidden()
            .accessibilityIdentifier("discard-timer-picker")
        }
        .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 16))
    }
}

struct SetupMenu: View {
    @Binding var options: GameOptions
    let store: GameStore
    let online: Bool
    let compact: Bool
    let softEdges: Bool
    let preview: SetupPreview?
    @Binding var panel: SetupPanel?
    @Environment(\.gameTheme) private var theme

    private var kind: Binding<Bool> {
        Binding(get: { options.sailing }, set: { sea in
            guard sea != options.sailing else { return }
            options = store.applyingPreset(sea ? "seafaring" : "classic", to: options)
            options.shuffle()
        })
    }

    static func mapName(_ options: GameOptions, _ preview: SetupPreview?, _ store: GameStore) -> String {
        if let custom = options.custom, options.shape == "custom" { return custom.name }
        let map = store.catalog.maps.first { $0.id == preview?.shape }
        return store.t(map?.name ?? "Map")
    }

    private var goal: Binding<Int> {
        Binding(get: { options.target ?? preview?.target ?? 10 }, set: { options.target = $0 })
    }

    private var advancedLabel: String {
        if !["classic", "seafaring"].contains(options.preset),
           let preset = store.catalog.presets.first(where: { $0.id == options.preset }) {
            return store.t(preset.name)
        }
        if options.preset == "custom" || !options.modes.subtracting(["seafaring"]).isEmpty || options.placements != 2 || !options.randomStart ||
            (options.startBonus ?? 0) > 0 || options.deck == "war" { return store.t("Custom rules") }
        return store.t("Standard")
    }

    var body: some View {
        Section {
            HStack(spacing: 2) {
                Picker(store.t("Game type"), selection: kind) {
                    Text(store.t("Classic")).tag(false)
                    Text(store.t("Seafaring")).tag(true)
                }.pickerStyle(.segmented).accessibilityIdentifier("game-type")
                SetupInfo(title: store.t(options.sailing ? "Seafaring" : "Classic"),
                          detail: options.sailing ? store.t("Ships connect islands. The pirate blocks nearby ships.") :
                            store.t("Single island. Build roads, settlements and cities."))
            }
            .listRowInsets(EdgeInsets(top: 0, leading: 10, bottom: 0, trailing: 4))
            .listRowBackground(Color.clear)
            .listRowSeparator(.hidden)
            if let preview {
                mapCard(preview)
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
            }
        }
        .listSectionSpacing(12)

        Section {
            if !online {
                Button { panel = .people } label: {
                    HStack {
                        Label(store.t("Players"), systemImage: "person.2")
                        Spacer()
                        Text("\(store.t("People")) \(options.humans) · \(store.t("Bots")) \(options.bots)")
                            .foregroundStyle(Color.secondary)
                        Image(systemName: "chevron.right").font(.caption)
                    }
                }
                .accessibilityIdentifier("setup-players")
            }
            HStack(spacing: 0) {
                Text(store.t("Turn timer"))
                SetupInfo(title: store.t("Turn timer"), detail: store.t("Timed games roll automatically after 10 seconds. Discards pause the turn timer."))
                Spacer()
                Picker(store.t("Turn timer"), selection: $options.timer) {
                    ForEach(store.catalog.timerOptions, id: \.self) { seconds in
                        Text(seconds == 0 ? store.t("Off") : store.t("{n} s", ["n": seconds])).tag(seconds)
                    }
                }.labelsHidden().accessibilityIdentifier("turn-timer-picker")
            }
            .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 16))
            if store.snapshot.canAdjustDiscardTimer && (!online || store.snapshot.role == "host") {
                DiscardTimerPicker(store: store, seconds: Binding(
                    get: { options.discardTimer ?? 0 }, set: { options.discardTimer = $0 }
                ))
            }
            Stepper("\(store.t("Points to win")) · \(goal.wrappedValue)", value: goal, in: 4...20)
                .accessibilityIdentifier("target-points")
            Button { panel = .advanced } label: {
                HStack {
                    Label(store.t("Advanced"), systemImage: "slider.horizontal.3")
                    Spacer()
                    Text(advancedLabel).foregroundStyle(Color.secondary)
                    Image(systemName: "chevron.right").font(.caption)
                }
            }
            .accessibilityIdentifier("advanced-rules")
        }
        .listSectionSpacing(12)
    }

    private var previewHeight: CGFloat { compact ? 156 : (online ? 196 : 252) }

    private func mapCard(_ board: SetupPreview) -> some View {
        VStack(spacing: 0) {
            ZStack(alignment: .trailing) {
                Button { panel = .details } label: {
                    SetupBoard(preview: board, softEdges: softEdges, hasControls: true)
                        .frame(height: previewHeight)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel(store.t("Map options"))
                .accessibilityIdentifier("map-preview")
                VStack {
                    if !online {
                        Button { options.shuffle() } label: {
                            Image(systemName: "shuffle").frame(width: 44, height: 44)
                                .background(.black.opacity(0.54), in: Circle())
                        }
                        .accessibilityLabel(store.t("Shuffle board"))
                        .accessibilityIdentifier("shuffle-preview")
                    }
                    Spacer()
                    Button { panel = .details } label: {
                        Image(systemName: "slider.horizontal.3").frame(width: 44, height: 44)
                            .background(.black.opacity(0.54), in: Circle())
                    }.accessibilityLabel(store.t("Map options"))
                }
                .foregroundStyle(.white)
                .padding(8)
            }.frame(height: previewHeight)
            Button { panel = .gallery } label: {
                HStack(spacing: 8) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(Self.mapName(options, preview, store)).font(.headline)
                        Text(store.t("{n} hexes", ["n": board.tiles.count]))
                            .font(.subheadline).foregroundStyle(Color.secondary)
                    }
                    Spacer()
                    Text(store.t("Change map")).font(.subheadline.bold())
                    Image(systemName: "chevron.right").font(.caption)
                }.padding(.horizontal, 14).padding(.vertical, 9).contentShape(Rectangle())
            }
            .accessibilityIdentifier("choose-map")
            if online {
                Text(store.t("The board is randomized when the game starts."))
                    .font(.footnote).foregroundStyle(Color.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 14).padding(.bottom, 10)
            }
        }
        .background(theme.color("raised"), in: RoundedRectangle(cornerRadius: 19))
        .clipShape(RoundedRectangle(cornerRadius: 19))
        .buttonStyle(.plain)
    }
}

enum SetupPanel: String, Identifiable {
    case gallery, details, advanced, people, editor
    var id: String { rawValue }
}

// Attach once outside the form. SwiftUI can otherwise present one sheet for
// every row in the section or dismiss it as a row scrolls out of view.
struct SetupPanels<Backdrop: View>: ViewModifier {
    @Binding var panel: SetupPanel?
    @Binding var options: GameOptions
    let store: GameStore
    let online: Bool
    let maps: [CustomMap]
    let softEdges: Bool
    let editorMap: CustomMap?
    let title: String
    let backdrop: Backdrop
    let saved: (String) -> Void
    @Environment(\.gameTheme) private var theme

    func body(content: Content) -> some View {
        content
            .sheet(item: $panel) { selected in
                NavigationStack {
                    panelContent(selected)
                        .navigationBarTitleDisplayMode(.inline)
                        .toolbar {
                            if selected != .editor {
                                ToolbarItem(placement: .confirmationAction) { Button(store.t("Done")) { panel = nil } }
                            }
                        }
                }
                .background(backdrop)
                .scrollContentBackground(.hidden)
                .environment(\.gameTheme, theme)
                .tint(theme.color("accent"))
                .presentationDetents(selected == .people ? [.medium, .large] : [.large])
            }
    }

    @ViewBuilder private func panelContent(_ selected: SetupPanel) -> some View {
        switch selected {
        case .people:
            Form {
                PlayerNameField(store: store, guest: $options.name,
                                username: options.humans == 1 ? AccountStore.shared.profile?.username : nil)
                Stepper("\(store.t("People")) · \(options.humans)", value: $options.humans, in: max(1, 2 - options.bots)...max(1, 8 - options.bots))
                Stepper("\(store.t("Bots")) · \(options.bots)", value: $options.bots, in: max(0, 2 - options.humans)...max(0, 8 - options.humans))
            }
            .navigationTitle(store.t("Players"))
        case .advanced:
            AdvancedRules(options: $options, store: store)
        case .gallery:
            MapGallery(options: $options, store: store, online: online, maps: maps, softEdges: softEdges) {
                panel = .details
            } edit: {
                panel = .editor
            }
        case .editor:
            MapEditor(map: editorMap, store: store, softEdges: softEdges) { map in
                saved(map.name)
                options.choose("custom", custom: map)
                panel = nil
            }
        case .details:
            MapSetup(options: $options, store: store, online: online, softEdges: softEdges, title: title)
        }
    }
}
