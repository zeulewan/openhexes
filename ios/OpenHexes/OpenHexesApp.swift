import SwiftUI
import UniformTypeIdentifiers

@main
struct OpenHexesApp: App {
    @State private var store = GameStore()
    @AppStorage("OpenHexes.appearance") private var appearance = "system"
    @AppStorage("OpenHexes.boardStyle") private var boardStyle = BoardStyle.tabletop
    @AppStorage("OpenHexes.softTileEdges") private var softEdges = false

    var body: some Scene {
        WindowGroup {
            OpenHexesRoot(store: store, appearance: $appearance, boardStyle: $boardStyle, softEdges: $softEdges)
                .preferredColorScheme(appearance == "dark" ? .dark : appearance == "light" ? .light : nil)
        }
    }
}

struct OpenHexesRoot: View {
    let store: GameStore
    @Binding var appearance: String
    @Binding var boardStyle: BoardStyle
    @Binding var softEdges: Bool
    @Environment(\.colorScheme) private var scheme
    @Environment(\.verticalSizeClass) private var sizeClass
    @AppStorage("OpenHexes.playerName") private var playerName = "Player 1"
    @AppStorage("OpenHexes.customMap") private var storedMap = Data()
    @State private var options = GameOptions()
    @State private var sheet: Screen?
    @State private var settingsTab = "appearance"
    @AppStorage("OpenHexes.activeCustomTheme") private var customThemeID = ""
    @AppStorage("OpenHexes.customThemes.v1") private var customThemeData = Data()
    @State private var importingTheme = false
    @State private var exportingTheme = false
    @State private var exportDocument: ThemeDocument?


    private enum Screen: String, Identifiable {
        case local, online, settings, map, help
        var id: String { rawValue }
    }

    private var importedThemes: [ImportedTheme] {
        (try? JSONDecoder().decode([ImportedTheme].self, from: customThemeData)) ?? []
    }
    private var activeCustomTheme: ImportedTheme? {
        importedThemes.first { $0.id.uuidString == customThemeID }
    }
    private var theme: GameTheme {
        store.theme(boardStyle, custom: activeCustomTheme, dark: scheme == .dark)
    }
    private var themeSelection: Binding<String> {
        Binding(get: { activeCustomTheme?.id.uuidString ?? boardStyle.rawValue }, set: { id in
            if let style = BoardStyle(rawValue: id) {
                boardStyle = style
                customThemeID = ""
            } else {
                customThemeID = id
            }
        })
    }
    private var custom: CustomMap? { try? JSONDecoder().decode(CustomMap.self, from: storedMap) }

    var body: some View {
        GeometryReader { geometry in
            let landscape = geometry.size.width > geometry.size.height && geometry.size.width > 570
            Group {
                if let game = store.snapshot.game, store.snapshot.screen == "game" {
                    MatchView(game: game, store: store, softEdges: softEdges, landscape: landscape,
                              openSettings: { settingsTab = "appearance"; sheet = .settings },
                              openHelp: { sheet = .help })
                } else if store.snapshot.screen == "room" || store.snapshot.screen == "online" {
                    room(landscape: landscape)
                } else {
                    home(landscape: landscape)
                }
            }
            .padding(.horizontal, landscape ? 12 : 16)
            .padding(.vertical, 6)
        }
        .foregroundStyle(theme.color("text"))
        .background {
            if store.snapshot.screen == "game" {
                theme.color("background").ignoresSafeArea()
            } else {
                themedBackground
            }
        }
        .sheet(item: $sheet) { content in
            NavigationStack {
                switch content {
                case .local: setup
                case .online: online
                case .settings: settings
                case .map: MapEditor(map: custom, store: store, softEdges: softEdges) { map in
                    if let data = try? JSONEncoder().encode(map) { storedMap = data }
                    sheet = nil
                }
                case .help: help
                }
            }
            .background(themedBackground)
            .scrollContentBackground(.hidden)
        }
        .environment(\.gameTheme, theme)
        .tint(theme.color("accent"))
        .alert(store.t("Error"), isPresented: Binding(get: { store.error != nil }, set: { if !$0 { store.error = nil } })) {
            Button("OK") { store.error = nil }
        } message: {
            Text(store.error ?? "")
        }
        .overlay(alignment: .bottom) {
            if let notice = store.notice {
                Button {
                    store.notice = nil
                } label: {
                    Text(notice).font(.footnote.weight(.medium)).padding(.horizontal, 15).padding(.vertical, 9)
                        .background(.regularMaterial, in: Capsule())
                }
                .buttonStyle(.plain)
                .padding(.bottom, 5)
                .task(id: notice) {
                    try? await Task.sleep(for: .seconds(2))
                    if !Task.isCancelled { store.notice = nil }
                }
                .allowsHitTesting(false)
            }
        }
    }

    private var themedBackground: some View {
        GeometryReader { geometry in
            theme.color("background")
            if let wood = ThemeArt.asset("home-wood-table.webp") {
                Image(uiImage: wood)
                    .resizable().scaledToFill()
                    .frame(width: geometry.size.width, height: geometry.size.height)
                    .clipped()
                    .overlay(theme.color("background").opacity(theme.dark ? 0.72 : 0.52))
            }
        }
        .ignoresSafeArea()
    }

    func home(landscape: Bool) -> some View {
        ScrollView {
            ViewThatFits(in: .horizontal) {
                if landscape {
                    HStack(alignment: .top, spacing: 16) {
                        VStack(alignment: .trailing, spacing: 8) {
                            menuSettings
                            hero.frame(height: 250)
                        }.frame(width: 326)
                        homeActions.frame(width: 320)
                    }.frame(maxWidth: .infinity)
                }
                VStack(spacing: 14) {
                    HStack {
                        OpenHexesMark(color: theme.color("text"))
                        Spacer()
                        menuSettings
                    }
                    hero.frame(height: 238)
                    VStack(alignment: .leading, spacing: 8) {
                        Text("openhexes").font(.system(size: 42, weight: .black, design: theme.heading))
                            .tracking(-1.5)
                            .accessibilityAddTraits(.isHeader)
                        homeActions
                    }
                }.frame(maxWidth: 470)
            }
            .frame(maxWidth: .infinity)
            .padding(.bottom, 12)
        }
        .scrollBounceBehavior(.basedOnSize)
        .accessibilityIdentifier("native-home")
    }

    private var menuSettings: some View {
        HStack(spacing: 8) {
            Button {
                settingsTab = "language"; sheet = .settings
            } label: {
                HStack(spacing: 5) {
                    Image(systemName: "globe")
                    Text(store.language.uppercased())
                }
                .font(.caption.weight(.semibold))
                .padding(.horizontal, 10)
                .frame(minHeight: 38)
                .background(theme.color("panel"), in: RoundedRectangle(cornerRadius: 8))
            }
            .accessibilityLabel(store.t("Idioma"))
            Button {
                settingsTab = "appearance"; sheet = .settings
            } label: {
                Label(store.t("Apariencia"), systemImage: "circle.lefthalf.filled")
                    .font(.caption.weight(.semibold))
                    .padding(.horizontal, 10)
                    .frame(minHeight: 38)
                    .background(theme.color("panel"), in: RoundedRectangle(cornerRadius: 8))
            }
            .accessibilityLabel(store.t("Ajustes"))
        }
        .buttonStyle(.plain)
    }

    private var hero: some View {
        ZStack(alignment: .topLeading) {
            RoundedRectangle(cornerRadius: 26)
                .fill(LinearGradient(colors: [theme.color("sea"), theme.color("seaDeep")],
                                     startPoint: .bottomLeading, endPoint: .topTrailing))
            HeroIsland(softEdges: softEdges)
                .accessibilityHidden(true)
            LinearGradient(colors: [.black.opacity(0.48), .clear], startPoint: .bottomLeading, endPoint: .center)
                .accessibilityHidden(true)
            if sizeClass == .compact {
                VStack(alignment: .leading, spacing: 6) {
                    Spacer()
                    Text("openhexes")
                        .font(.system(size: 35, weight: .black, design: theme.heading))
                        .accessibilityAddTraits(.isHeader)
                }
                .foregroundStyle(.white)
                .padding(15)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 26))
    }

    private var homeActions: some View {
        VStack(spacing: 9) {
            Button {
                options = GameOptions()
                options.name = playerName
                sheet = .online
            } label: {
                ActionTile(icon: "person.2.fill", title: store.t("Jugar online con amigos"),
                           subtitle: store.t("Código de sala"), prominent: true)
            }
            .disabled(store.snapshot.busy)
            .accessibilityIdentifier("play-online")
            Button {
                options = GameOptions()
                options.name = playerName
                sheet = .local
            } label: {
                ActionTile(icon: "dice.fill", title: store.t("Jugar local"), subtitle: store.t("Jugadores y bots"))
            }
            .accessibilityIdentifier("play-local")
            if store.snapshot.localSave {
                Button { store.resume() } label: {
                    ActionTile(icon: "arrow.uturn.left", title: store.t("Continuar partida"), subtitle: nil)
                }
                .accessibilityIdentifier("resume-local")
            }
            if let code = store.snapshot.savedHost {
                Button { store.room("reopen", options) } label: {
                    ActionTile(icon: "network", title: store.t("Reabrir sala"), subtitle: code)
                }
                .disabled(store.snapshot.busy)
            }
            if let code = store.snapshot.savedGuest {
                Button {
                    options.name = playerName
                    options.code = code
                    store.room("join", options)
                } label: {
                    ActionTile(icon: "person.crop.circle.badge.arrowtriangle.backward", title: store.t("Volver a la sala"), subtitle: code)
                }
                .disabled(store.snapshot.busy)
            }
            HStack(spacing: 12) {
                Button { sheet = .map } label: { Label(store.t("Editor de mapas"), systemImage: "map") }
                Spacer(minLength: 6)
                Button { sheet = .help } label: { Label(store.t("Cómo se juega"), systemImage: "questionmark.circle") }
            }
            .font(.footnote.weight(.semibold))
            .padding(.horizontal, 5)
            .padding(.vertical, 5)
            if store.snapshot.busy { ProgressView() }
        }
        .buttonStyle(.plain)
    }

    private var setup: some View {
        Form {
            Section(store.t("Jugadores")) {
                nameField
                Stepper("\(store.t("Humanos")) · \(options.humans)", value: $options.humans, in: 1...max(1, 8 - options.bots))
                Stepper("\(store.t("Bots")) · \(options.bots)", value: $options.bots, in: max(0, 2 - options.humans)...max(0, 8 - options.humans))
            }
            rules
            Button {
                start()
            } label: {
                Label(store.t("Empezar partida"), systemImage: "sailboat.fill")
                    .foregroundStyle(theme.color("actionInk"))
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .tint(theme.color("action"))
            .accessibilityIdentifier("start-local")
        }
        .navigationTitle(store.t("Jugar local"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { closeButton }
    }

    private var online: some View {
        Form {
            Section(store.t("Jugadores")) { nameField }
            Section(store.t("Crear sala")) {
                Stepper("\(store.t("Jugadores")) · \(options.capacity)", value: $options.capacity, in: 2...8)
                Button {
                    rememberName()
                    sheet = nil
                    store.room("host", options)
                } label: { Label(store.t("Crear sala"), systemImage: "plus.circle.fill") }
                .accessibilityIdentifier("create-room")
            }
            Section(store.t("Código de sala")) {
                TextField("ABCDE", text: $options.code)
                    .font(.system(.title3, design: .monospaced).weight(.semibold))
                    .autocorrectionDisabled().textInputAutocapitalization(.characters)
                    .onChange(of: options.code) { _, newValue in
                        options.code = String(newValue.uppercased().filter { "ABCDEFGHJKLMNPQRSTUVWXYZ23456789".contains($0) }.prefix(5))
                    }
                    .accessibilityLabel(store.t("Código de sala"))
                Button {
                    rememberName()
                    sheet = nil
                    store.room("join", options)
                } label: { Label(store.t("Entrar"), systemImage: "arrow.right.circle.fill") }
                .disabled(options.code.count != 5)
                .accessibilityIdentifier("join-room")
            }
        }
        .navigationTitle(store.t("Jugar online con amigos"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { closeButton }
    }

    private var nameField: some View {
        TextField(store.t("Nombre"), text: $options.name)
            .textContentType(.nickname)
            .onChange(of: options.name) { _, value in options.name = String(value.prefix(16)) }
    }

    private func room(landscape: Bool) -> some View {
        NavigationStack {
            Form {
                if let lobby = store.snapshot.lobby {
                    Section(store.t("Código de sala")) {
                        HStack {
                            Text(lobby.code).font(.system(.largeTitle, design: .monospaced).weight(.black)).tracking(4)
                                .accessibilityIdentifier("room-code")
                            Spacer()
                            ShareLink(item: "https://openhexes.com/?sala=" + lobby.code) {
                                Image(systemName: "square.and.arrow.up")
                            }.accessibilityLabel(store.t("Compartir"))
                            Button {
                                UIPasteboard.general.string = lobby.code
                                store.notice = store.t("Código copiado")
                            } label: { Image(systemName: "document.on.document") }
                            .buttonStyle(.borderless)
                            .accessibilityLabel(store.t("Copiar código"))
                        }
                    }
                    Section("\(store.t("Jugadores")) · \(1 + lobby.players.count)/\(lobby.capacity)") {
                        Label(lobby.host.name, systemImage: "crown")
                        ForEach(Array(lobby.players.enumerated()), id: \.offset) { _, player in
                            Label(player.name, systemImage: "person.fill")
                        }
                    }
                    if store.snapshot.role == "host" {
                        rules
                        Button { start() } label: { Label(store.t("Empezar partida"), systemImage: "sailboat.fill") }
                            .accessibilityIdentifier("start-room")
                    } else {
                        Label(store.t("Esperando al anfitrión"), systemImage: "hourglass")
                    }
                } else {
                    ProgressView(store.t("Conectando…"))
                }
            }
            .navigationTitle(store.t("Sala"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(store.t("Salir")) { store.close() }.disabled(store.snapshot.busy)
                }
            }
        }
    }

    private var rules: some View {
        Section(store.t("Reglas")) {
            Picker(store.t("Mapa"), selection: $options.shape) {
                ForEach(store.catalog.maps.filter { $0.id != "custom" }) { option in
                    Text(store.t(option.name)).tag(option.id)
                }
                if custom != nil { Text(store.t("Mapa personalizado")).tag("custom") }
            }
            Picker(store.t("Modo"), selection: $options.preset) {
                ForEach(store.catalog.presets) { Text(store.t($0.name)).tag($0.id) }
            }
            Stepper("\(store.t("Colocaciones iniciales")) · \(options.placements)", value: $options.placements, in: 1...3)
            Picker(store.t("Temporizador de turno"), selection: $options.timer) {
                Text(store.t("Desactivado")).tag(0)
                ForEach([30, 60, 90, 120, 180], id: \.self) { Text("\($0) s").tag($0) }
            }
            Toggle(store.t("Primer jugador al azar"), isOn: $options.randomStart)
            DisclosureGroup(store.t("Modos de juego")) {
                ForEach(store.catalog.modes) { option in
                    Toggle(store.t(option.name), isOn: Binding(get: { options.modes.contains(option.id) }, set: {
                        if $0 { options.modes.insert(option.id) } else { options.modes.remove(option.id) }
                    }))
                }
            }
        }
    }

    private var settings: some View {
        Form {
            Section(store.t("Apariencia")) {
                Picker(store.t("Modo de color"), selection: $appearance) {
                    Text(store.t("Seguir el sistema")).tag("system")
                    Text(store.t("Claro")).tag("light")
                    Text(store.t("Oscuro")).tag("dark")
                }
                Picker(store.t("Tema visual"), selection: themeSelection) {
                    ForEach(BoardStyle.allCases) { Text($0.name).tag($0.rawValue) }
                    ForEach(importedThemes) { Text($0.name).tag($0.id.uuidString) }
                }
                HeroIsland(softEdges: softEdges)
                    .frame(height: 152)
                    .clipShape(RoundedRectangle(cornerRadius: 13))
                    .accessibilityHidden(true)
                if theme.classicArtwork {
                    Toggle(store.t("Borde suave"), isOn: $softEdges)
                }
                Button(store.t("Importar tema")) { importingTheme = true }
                    .disabled(importedThemes.count >= 24)
                Button(store.t("Exportar tema")) {
                    exportDocument = ThemeDocument(source: store.exportTheme(boardStyle, custom: activeCustomTheme))
                    exportingTheme = true
                }
                if activeCustomTheme != nil {
                    Button(store.t("Eliminar tema"), role: .destructive) {
                        let remaining = importedThemes.filter { $0.id.uuidString != customThemeID }
                        storeImportedThemes(remaining)
                        customThemeID = ""
                    }
                }
            }
            Section(store.t("Idioma")) {
                Picker(store.t("Idioma"), selection: Binding(get: { store.language }, set: store.setLanguage)) {
                    ForEach(store.catalog.languages) { Text($0.name).tag($0.id) }
                }
            }
            if let game = store.snapshot.game, store.snapshot.role != "client", game.phase != "gameOver" {
                Section(store.t("Partida")) {
                    Picker(store.t("Temporizador de turno"), selection: Binding(get: { game.timerSeconds }, set: store.timer)) {
                        Text(store.t("Desactivado")).tag(0)
                        ForEach([30, 60, 90, 120, 180], id: \.self) { Text("\($0) s").tag($0) }
                    }
                    Button(store.t("Guardar y salir al menú"), role: .destructive) {
                        sheet = nil
                        store.close()
                    }
                }
            } else if store.snapshot.game != nil {
                Button(store.t("Salir de la sala"), role: .destructive) {
                    sheet = nil
                    store.close()
                }
            }
        }
        .fileImporter(isPresented: $importingTheme, allowedContentTypes: [.json], onCompletion: importTheme)
        .fileExporter(isPresented: $exportingTheme, document: exportDocument, contentType: .json,
                      defaultFilename: theme.name) { result in
            if case let .failure(error) = result { store.error = error.localizedDescription }
        }
        .navigationTitle(store.t(settingsTab == "language" ? "Idioma" : "Ajustes"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { closeButton }
    }

    private func storeImportedThemes(_ themes: [ImportedTheme]) {
        if let data = try? JSONEncoder().encode(themes) { customThemeData = data }
    }

    private func importTheme(_ result: Result<URL, Error>) {
        do {
            let url = try result.get()
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            let handle = try FileHandle(forReadingFrom: url)
            defer { try? handle.close() }
            let data = try handle.read(upToCount: 16_385) ?? Data()
            guard let imported = store.importTheme(data) else { throw CocoaError(.fileReadCorruptFile) }
            if let existing = importedThemes.first(where: { $0.source == imported.source }) {
                customThemeID = existing.id.uuidString
            } else if importedThemes.count < 24 {
                storeImportedThemes(importedThemes + [imported])
                customThemeID = imported.id.uuidString
            }
        } catch {
            store.error = store.t("No se pudo importar el tema. Elige un archivo JSON de tema válido.")
        }
    }

    private var help: some View {
        List {
            Section(store.t("Cómo se juega")) {
                Text(store.t("Construye poblados, ciudades y caminos. El primero en llegar a los puntos de victoria de la partida (10 por defecto) gana."))
                Label("Settlement · 1 point", systemImage: "house.fill")
                Label("City · 2 points", systemImage: "building.2.fill")
                Label("Longest road and largest army · 2 points each", systemImage: "medal.fill")
            }
            Section("Build costs") {
                Text("Road · Wood + Clay")
                Text("Settlement · Wood + Clay + Wool + Wheat")
                Text("City · 3 Ore + 2 Wheat")
                Text("Development · Ore + Wool + Wheat")
            }
        }
        .navigationTitle(store.t("Cómo se juega"))
        .toolbar { closeButton }
    }

    private var closeButton: some ToolbarContent {
        ToolbarItem(placement: .confirmationAction) { Button(store.t("Cerrar")) { sheet = nil } }
    }

    private func rememberName() {
        options.name = options.name.trimmingCharacters(in: .whitespacesAndNewlines)
        if options.name.isEmpty { options.name = "Player 1" }
        playerName = options.name
    }

    private func start() {
        rememberName()
        options.custom = options.shape == "custom" ? custom : nil
        store.start(options)
        if store.snapshot.game != nil { sheet = nil }
    }
}

struct OpenHexesMark: View {
    let color: Color

    var body: some View {
        Canvas { context, size in
            let scale = size.width / 32
            for (x, y) in [(16.0, 8.0), (8.5, 21.0), (23.5, 21.0)] {
                let position = CGPoint(x: x * scale, y: (y + 1) * scale)
                context.fill(hexPath(center: position, radius: 7 * scale), with: .color(color))
            }
        }
        .frame(width: 21, height: 21)
        .accessibilityHidden(true)
    }
}

struct ActionTile: View {
    @Environment(\.gameTheme) private var theme
    let icon: String
    let title: String
    let subtitle: String?
    var prominent = false

    var body: some View {
        HStack(spacing: 13) {
            Image(systemName: icon)
                .font(.system(size: 17, weight: .semibold))
                .frame(width: 43, height: 43)
                .background((prominent ? theme.color("actionInk") : theme.color("accent")).opacity(0.15), in: RoundedRectangle(cornerRadius: 13))
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.system(.headline, design: .rounded).weight(.bold))
                if let subtitle { Text(subtitle).font(.caption).opacity(0.76) }
            }
            Spacer()
            Image(systemName: "chevron.right").font(.footnote.bold()).opacity(0.68)
        }
        .foregroundStyle(prominent ? theme.color("actionInk") : theme.color("text"))
        .padding(.horizontal, 13)
        .padding(.vertical, 8)
        .background(prominent ? theme.color("action") : theme.color("panel"), in: RoundedRectangle(cornerRadius: 17))
    }
}

struct HeroIsland: View {
    @Environment(\.gameTheme) private var theme
    let softEdges: Bool

    private let samples: [Terrain] = [.wood, .wheat, .brick, .ore, .sheep, .wood, .sheep, .ore, .wheat,
                                               .desert, .wood, .brick, .sheep, .wheat, .ore, .brick, .wood, .sheep, .wheat]
    private let numbers = [8, 6, 5, 9, 3, 10, 4, 11, 12, 0, 5, 4, 8, 2, 10, 11, 9, 3, 6]

    var body: some View {
        Canvas { context, size in
            let frame = CGRect(origin: .zero, size: size)
            context.fill(Path(frame), with: .color(theme.color("seaDeep")))
            if let image = ThemeArt.asset("themes/\(theme.texture)/\(theme.ocean).webp") {
                ThemeArt.stage(context, image, in: frame, fill: true, shade: theme.artShade)
            }
            let radius = min(size.width / 10.2, size.height / 8.8)
            let anchor = CGPoint(x: size.width / 2, y: size.height / 2)
            var points: [CGPoint] = []
            for q in -2...2 {
                for r in max(-2, -q - 2)...min(2, -q + 2) {
                    points.append(CGPoint(x: anchor.x + sqrt(3) * (Double(q) + Double(r) / 2) * radius,
                                          y: anchor.y + 1.5 * Double(r) * radius))
                }
            }
            if theme.paintedCoast {
                let path = theme.texture == "tabletop" ? "themes/tabletop/classic-coast.webp" : "themes/atlas/coasts/classic.webp"
                if let coast = ThemeArt.asset(path) {
                    let rect = CGRect(x: anchor.x - 7.08 * radius, y: anchor.y - 4.72 * radius,
                                      width: 14.16 * radius, height: 9.44 * radius)
                    ThemeArt.stage(context, coast, in: rect, shade: theme.artShade)
                }
            }
            for (id, point) in points.enumerated() {
                if !theme.paintedCoast {
                    context.fill(hexPath(center: point, radius: radius * 1.035), with: .color(theme.color("shore")))
                }
                ThemeArt.tile(context, theme: theme, terrain: samples[id], number: numbers[id],
                              center: point, radius: radius, soft: softEdges)
            }
        }
    }
}
