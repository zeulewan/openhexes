import SwiftUI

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
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.verticalSizeClass) private var sizeClass
    @AppStorage("OpenHexes.playerName") private var playerName = "Player 1"
    @State private var savedMaps = AccountStore.shared
    @State private var chosenMap = ""
    @AppStorage("OpenHexes.counts") private var showCounts = true
    @State private var options = GameOptions()
    @State private var setupPanel: SetupPanel?
    @State private var sheet: Screen?
    @State private var confirmNewGame = false
    @State private var confirmEndGame = false
    @State private var confirmCloseRoom = false
    @FocusState private var enteringRoomCode: Bool
    @AppStorage("OpenHexes.activeCustomTheme") private var customThemeID = ""
    @AppStorage("OpenHexes.customThemes.v1") private var customThemeData = Data()

    private enum Screen: String, Identifiable {
        case local, online, settings, language, map, help, costs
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
    private var custom: CustomMap? {
        savedMaps.maps.first { $0.name == chosenMap } ?? savedMaps.maps.first
    }
    private var setupMap: CustomMap? {
        // A reopened host may still have a selected map that is not in this device's library.
        options.custom ?? custom
    }
    private var setupMaps: [CustomMap] {
        let maps = savedMaps.maps
        guard let selected = setupMap, !maps.contains(where: { $0.name == selected.name }) else { return maps }
        return [selected] + maps
    }

    var body: some View {
        GeometryReader { geometry in
            let landscape = geometry.size.width > geometry.size.height && geometry.size.width > 570
            if store.snapshot.screen == "room" || store.snapshot.screen == "online" {
                room
            } else {
                Group {
                    if let game = store.snapshot.game, store.snapshot.screen == "game" {
                        MatchView(game: game, store: store, softEdges: softEdges, landscape: landscape,
                                  compactPortrait: !landscape && geometry.size.height < 700,
                                  openSettings: { sheet = .settings }, openCosts: { sheet = .costs })
                    } else {
                        home(landscape: landscape)
                            .padding(.horizontal, landscape ? 12 : 16)
                    }
                }
                .padding(.vertical, 6)
            }
        }
        .foregroundStyle(theme.color("text"))
        .background {
            if store.snapshot.screen != "game" || theme.texture == "tabletop" {
                themedBackground
            } else {
                theme.color("background").ignoresSafeArea()
            }
        }
        .sheet(item: $sheet) { content in
            NavigationStack {
                switch content {
                case .local: setup
                case .online: online
                case .settings: settings
                case .language: languageSettings
                case .map: MapEditor(map: custom, store: store, softEdges: softEdges) { map in
                    chosenMap = map.name
                    sheet = nil
                }
                case .help: help
                case .costs: costs
                }
            }
            .background(tableBackground(tint: theme.color("panel").opacity(0.84)))
            .scrollContentBackground(.hidden)
        }
        .task { await AccountStore.shared.restore() }
        .task(id: savedMaps.profile?.storageKey) {
            chosenMap = ""
            options.custom = nil
            if options.shape == "custom" { options.shape = "classic" }
            if savedMaps.profile != nil { await savedMaps.updateMaps() }
        }
        .environment(\.gameTheme, theme)
        .tint(theme.color("accent"))
        .onChange(of: scenePhase, initial: true) { _, phase in
            store.setVisible(phase == .active)
        }
        .onChange(of: store.snapshot.game?.paused) { _, paused in
            if paused == true { sheet = nil }
        }
        .onChange(of: store.snapshot.screen) { previous, next in
            if next != "room" { confirmCloseRoom = false }
            setupPanel = nil
            if previous == "game" && next != "game" {
                sheet = nil
                confirmEndGame = false
                if next == "room", let setup = store.snapshot.hostSetup { options = setup }
            }
        }
        .onChange(of: store.snapshot.hostSetup) { previous, setup in
            // A new party leader can inherit the lobby without changing screens.
            if previous == nil, store.snapshot.serverRoom == true, let setup { options = setup }
        }
        .alert(store.t("Error"), isPresented: Binding(get: { sheet != .local && store.error != nil }, set: { if !$0 { store.error = nil } })) {
            Button("OK") { store.error = nil }
        } message: {
            Text(store.error ?? "")
        }
        .overlay(alignment: .bottom) {
            if let notice = store.notice {
                Text(notice)
                    .font(.footnote.weight(.medium))
                    .padding(.horizontal, 15).padding(.vertical, 9)
                    .background(.regularMaterial, in: Capsule())
                    .padding(.horizontal, 16)
                    .padding(.bottom, 76)
                    .task(id: notice) {
                        try? await Task.sleep(for: .seconds(2))
                        if !Task.isCancelled { store.notice = nil }
                    }
                    .allowsHitTesting(false)
            }
        }
    }

    private var themedBackground: some View {
        let tint = theme.dark ? Color(hex: "140f0c").opacity(0.62) : Color(hex: "f6dfbb").opacity(0.52)
        return tableBackground(tint: tint)
    }

    private func tableBackground(tint: Color) -> some View {
        GeometryReader { geometry in
            if let wood = ThemeArt.asset("home-wood-table.webp") {
                Image(uiImage: wood)
                    .resizable().scaledToFill()
                    .frame(width: geometry.size.width, height: geometry.size.height)
                    .clipped()
                    .overlay(tint)
            } else {
                theme.color("background")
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
                sheet = .language
            } label: {
                HStack(spacing: 5) {
                    Image(systemName: "globe")
                    Text(store.language.uppercased())
                }
                .font(.caption.weight(.semibold))
                .padding(.horizontal, 10)
                .frame(minHeight: 44)
                .background(theme.color("panel"), in: RoundedRectangle(cornerRadius: 8))
            }
            .accessibilityLabel(store.t("Language"))
            .accessibilityIdentifier("home-language")
            Button {
                sheet = .settings
            } label: {
                Label(store.t("Settings"), systemImage: "slider.horizontal.3")
                    .font(.caption.weight(.semibold))
                    .padding(.horizontal, 10)
                    .frame(minHeight: 44)
                    .background(theme.color("panel"), in: RoundedRectangle(cornerRadius: 8))
            }
            .accessibilityLabel(store.t("Settings"))
            .accessibilityIdentifier("home-appearance")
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
                ActionTile(icon: "person.2.fill", title: store.t("Play online with friends"),
                           subtitle: store.t("Room code"), prominent: true)
            }
            .accessibilityIdentifier("play-online")
            Button {
                options = GameOptions()
                options.name = playerName
                sheet = .local
            } label: {
                ActionTile(icon: "dice.fill", title: store.t("Play locally"), subtitle: store.t("People and bots"))
            }
            .accessibilityIdentifier("play-local")
            if store.snapshot.localSave {
                Button { store.resume() } label: {
                    ActionTile(icon: "arrow.uturn.left", title: store.t("Resume game"), subtitle: nil)
                }
                .accessibilityIdentifier("resume-local")
            }
            if let code = store.snapshot.savedHost {
                Button { store.room("reopen", options) } label: {
                    ActionTile(icon: "network", title: store.t("Reopen room"), subtitle: code)
                }
            }
            if let code = store.snapshot.savedRoom {
                Button { store.room("return", options) } label: {
                    ActionTile(icon: "arrow.uturn.backward.circle.fill", title: store.t("Return to room"), subtitle: code)
                }
                .accessibilityIdentifier("return-to-room")
            }
            if let code = store.snapshot.savedGuest {
                Button {
                    options.name = playerName
                    options.code = code
                    store.room(store.snapshot.savedSpectator == true ? "watch" : "join", options)
                } label: {
                    ActionTile(icon: "arrow.uturn.backward.circle.fill", title: store.t("Return to room"), subtitle: code)
                }
            }
            HStack(spacing: 8) {
                homeUtility(store.t("Map editor"), icon: "map", screen: .map)
                homeUtility(store.t("How to play"), icon: "questionmark.circle", screen: .help)
            }
            if store.sharesUsage == nil { usageInvitation }
            if store.snapshot.busy { ProgressView() }
        }
        .buttonStyle(.plain)
        .disabled(store.snapshot.busy)
    }

    private func homeUtility(_ title: String, icon: String, screen: Screen) -> some View {
        Button {
            sheet = screen
        } label: {
            Label(title, systemImage: icon)
                .font(.footnote.weight(.semibold))
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .background(theme.color("panel"), in: RoundedRectangle(cornerRadius: 10))
        }
    }

    private var setup: some View {
        let board = store.preview(options, online: false)
        return GeometryReader { space in
            Form {
                rules(board, online: false, compact: space.size.height < 630)
            }
            .contentMargins(.top, 6, for: .scrollContent)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            startBar(id: "start-local", preview: board)
        }
        .navigationTitle(store.t("Play locally"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { closeButton }
        .alert(store.t("Replace your saved game? You will lose all progress in that game."), isPresented: $confirmNewGame) {
            Button(store.t("Start game"), role: .destructive, action: start)
            Button(store.t("Cancel"), role: .cancel) {}
        }
        .alert(store.t("Error"), isPresented: Binding(get: { store.error != nil }, set: { if !$0 { store.error = nil } })) {
            Button("OK") { store.error = nil }
        } message: {
            Text(store.error ?? "")
        }
    }
}

private extension OpenHexesRoot {
    var online: some View {
        Form {
            Section(store.t("Players")) { nameField }
            Section(store.t("Create room")) {
                Text(store.t("You pick the map and rules. The game keeps running if you disconnect."))
                    .font(.footnote).foregroundStyle(.secondary)
                Stepper("\(store.t("Players")) · \(options.capacity)", value: $options.capacity, in: 2...8)
                Button {
                    rememberName()
                    sheet = nil
                    store.room("host", options)
                } label: { Label(store.t("Create room"), systemImage: "plus.circle.fill") }
                .accessibilityIdentifier("create-room")
            }
            Section(store.t("Room code")) {
                Text(store.t("Enter the room code or paste an invitation link."))
                    .font(.footnote).foregroundStyle(.secondary)
                TextField("ABC234", text: $options.code)
                    .focused($enteringRoomCode)
                    .submitLabel(.done)
                    .font(.system(.title3, design: .monospaced).weight(.semibold))
                    .autocorrectionDisabled().textInputAutocapitalization(.characters)
                    .onChange(of: options.code) { _, newValue in
                        let invite = URLComponents(string: newValue)?.queryItems?.first { $0.name == "sala" }?.value
                        let code = (invite ?? newValue).uppercased()
                        options.code = String(code.filter { "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".contains($0) }.prefix(6))
                        if options.code.count == 6 { enteringRoomCode = false }
                    }
                    .accessibilityLabel(store.t("Room code"))
                Button {
                    rememberName()
                    sheet = nil
                    store.room("join", options)
                } label: { Label(store.t("Enter"), systemImage: "arrow.right.circle.fill") }
                .disabled(!(5...6).contains(options.code.count))
                .accessibilityIdentifier("join-room")
                Button {
                    rememberName()
                    sheet = nil
                    store.room("watch", options)
                } label: { Label(store.t("Watch as spectator"), systemImage: "eye") }
                .disabled(!(5...6).contains(options.code.count))
                .accessibilityIdentifier("watch-room")
            }
        }
        .navigationTitle(store.t("Play online with friends"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { closeButton }
    }

    private var nameField: some View {
        TextField(store.t("Name"), text: $options.name)
            .textContentType(.nickname)
            .onChange(of: options.name) { _, value in options.name = String(value.prefix(16)) }
    }

    private func roomMember(_ member: Lobby.Member, icon: String) -> some View {
        HStack {
            Label(member.name, systemImage: icon)
            if theme.adaptiveColors, let hex = member.color {
                Spacer()
                Circle().fill(Color(hex: hex))
                    .overlay(Circle().strokeBorder(.primary.opacity(0.45), lineWidth: 0.75))
                    .frame(width: 18, height: 18)
                    .accessibilityHidden(true)
            }
        }
    }

    private var room: some View {
        let board = store.snapshot.role == "host" && store.snapshot.lobby != nil ? store.preview(options, online: true) : nil
        return NavigationStack {
            Form {
                if let lobby = store.snapshot.lobby {
                    Section(store.t("Room code")) {
                        HStack {
                            Text(lobby.code).font(.system(.largeTitle, design: .monospaced).weight(.black)).tracking(4)
                                .lineLimit(1).minimumScaleFactor(0.6)
                                .accessibilityIdentifier("room-code")
                            Spacer()
                            ShareLink(item: "https://openhexes.com/?sala=" + lobby.code) {
                                Image(systemName: "square.and.arrow.up").frame(width: 44, height: 44)
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(.borderless)
                            .accessibilityLabel(store.t("Share"))
                            Button {
                                UIPasteboard.general.string = lobby.code
                                store.notice = store.t("Code copied")
                            } label: {
                                Image(systemName: "document.on.document").frame(width: 44, height: 44)
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(.borderless)
                            .accessibilityLabel(store.t("Copy code"))
                        }
                    }
                    let seats = lobby.guestLimit.map { $0 + 1 } ?? lobby.capacity
                    Section("\(store.t("Players")) · \(1 + lobby.players.count)/\(seats)") {
                        roomMember(lobby.host, icon: "crown")
                        ForEach(Array(lobby.players.enumerated()), id: \.offset) { _, player in
                            roomMember(player, icon: "person.fill")
                        }
                        if seats < lobby.capacity {
                            LabeledContent(store.t("Bots"), value: "\(lobby.capacity - seats)")
                        }
                    }
                    spectatorSettings
                    if store.snapshot.reconnecting {
                        Label(store.t(store.snapshot.connectionStatus), systemImage: "wifi.slash")
                    } else if store.snapshot.role == "host" {
                        Stepper("\(store.t("Room size")) · \(lobby.capacity)", value: $options.capacity,
                                in: max(2, lobby.players.count + 1)...8)
                            .accessibilityIdentifier("room-capacity")
                        rules(board, online: true)
                        if store.snapshot.serverRoom == true {
                            Section {
                                Button(store.t("✖ Close room"), role: .destructive) { confirmCloseRoom = true }
                                    .accessibilityIdentifier("close-room")
                                    .alert(store.t("Close the room? Your friends will be kicked out."), isPresented: $confirmCloseRoom) {
                                        Button(store.t("✖ Close room"), role: .destructive) { store.closeRoom() }
                                        Button(store.t("Cancel"), role: .cancel) {}
                                    }
                            }
                        }
                    } else {
                        Label(store.t("Waiting for the host"), systemImage: "hourglass")
                        if let rows = lobby.rows, !rows.isEmpty {
                            Section(store.t("Rules")) {
                                ForEach(rows.prefix(4), id: \.label) { row in
                                    LabeledContent(row.label, value: row.value)
                                }
                                DisclosureGroup(store.t("Advanced")) {
                                    ForEach(rows.dropFirst(4), id: \.label) { row in
                                        LabeledContent(row.label, value: row.value)
                                    }
                                }
                            }
                        }
                    }
                } else {
                    ProgressView(store.t("Connecting…"))
                }
            }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if store.snapshot.role == "host", store.snapshot.lobby != nil {
                    startBar(id: "start-room", preview: board)
                        .disabled(store.snapshot.busy || store.snapshot.reconnecting)
                }
            }
            .scrollContentBackground(.hidden)
            .background(themedBackground)
            .navigationTitle(store.t("Room"))
            .onChange(of: options) { _, updated in
                guard store.snapshot.role == "host", !store.snapshot.reconnecting, updated != store.snapshot.hostSetup else { return }
                var current = updated
                current.custom = updated.shape == "custom" ? setupMap : nil
                store.updateLobby(current)
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(store.t("Leave")) { store.close() }.disabled(store.snapshot.busy)
                }
            }
        }
    }

    private func startBar(id: String, preview: SetupPreview?) -> some View {
        let lobby = store.snapshot.lobby
        let bots = lobby.map { max(0, $0.capacity - $0.players.count - 1) } ?? 0
        let title = bots > 1 ? store.t("Start with {n} bots", ["n": bots]) :
            bots == 1 ? store.t("Start with 1 bot") : store.t("Start game")
        return VStack(spacing: 5) {
            if let issue = preview?.issue {
                Text(issue).font(.footnote).foregroundStyle(.red)
            }
            Button {
                if sheet == .local && store.snapshot.localSave {
                    confirmNewGame = true
                } else {
                    start()
                }
            } label: {
                Label(title, systemImage: options.sailing ? "sailboat.fill" : "hexagon.fill")
                    .font(.headline)
                    .foregroundStyle(theme.color("actionInk"))
                    .frame(maxWidth: .infinity, minHeight: 40)
            }
            .buttonStyle(.borderedProminent)
            .tint(theme.color("action"))
            .disabled(preview == nil || preview?.issue != nil)
            .accessibilityIdentifier(id)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(theme.color("panel"))
        .overlay(alignment: .top) {
            Rectangle().fill(theme.color("border").opacity(0.5)).frame(height: 1)
        }
        .modifier(SetupPanels(panel: $setupPanel, options: $options, store: store, online: lobby != nil,
                             maps: setupMaps, softEdges: softEdges, editorMap: setupMap,
                             title: SetupMenu.mapName(options, preview, store),
                             backdrop: tableBackground(tint: theme.color("panel").opacity(0.84))) { chosenMap = $0 })
    }

    private func rules(_ preview: SetupPreview?, online: Bool, compact: Bool = false) -> some View {
        SetupMenu(options: $options, store: store, online: online, compact: compact,
                  softEdges: softEdges, preview: preview, panel: $setupPanel)
    }

    private func timerPicker(_ selection: Binding<Int>) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Picker(store.t("Turn timer"), selection: selection) {
                ForEach(store.catalog.timerOptions, id: \.self) { seconds in
                    Text(seconds == 0 ? store.t("Off") : store.t("{n} s", ["n": seconds])).tag(seconds)
                }
            }
            .accessibilityIdentifier("turn-timer-picker")
            Text(store.t("Timed games roll automatically after 10 seconds. Discards pause the turn timer."))
                .font(.footnote).foregroundStyle(.secondary)
        }
    }

    @ViewBuilder private var spectatorSettings: some View {
        let names = store.snapshot.spectators ?? []
        if store.snapshot.role == "host" || !names.isEmpty {
            Section(store.t("Spectators")) {
                if store.snapshot.role == "host" {
                    Toggle(store.t("Allow spectators"), isOn: Binding(get: {
                        store.snapshot.allowSpectators ?? false
                    }, set: store.setSpectators))
                    .accessibilityIdentifier("allow-spectators")
                    .disabled(store.snapshot.reconnecting)
                }
                if !names.isEmpty {
                    Label(names.joined(separator: ", "), systemImage: "eye")
                }
            }
        }
    }

    private var colorVisionPicker: some View {
        let modes = store.catalog.colorModes
        let title = store.t("Colorblind-friendly mode")
        return VStack(alignment: .leading, spacing: 6) {
            Text(title).accessibilityHidden(true)
            Picker(title, selection: Binding(get: { store.colorMode }, set: store.setColorMode)) {
                ForEach(modes) { mode in Text(mode.name).tag(mode.id) }
            }
            .pickerStyle(.menu)
            .labelsHidden()
            .accessibilityIdentifier("colorblind-mode")
            if let selected = modes.first(where: { $0.id == store.colorMode }) {
                HStack(spacing: 5) {
                    ForEach(selected.colors, id: \.self) { hex in
                        RoundedRectangle(cornerRadius: 4).fill(Color(hex: hex))
                            .overlay(RoundedRectangle(cornerRadius: 4).strokeBorder(.primary.opacity(0.4), lineWidth: 0.75))
                    }
                }
                .frame(height: 18)
                .accessibilityHidden(true)
            }
        }
        .padding(.vertical, 4)
    }

    private var settings: some View {
        Form {
            if store.snapshot.game != nil { spectatorSettings }
            if let game = store.snapshot.game, store.snapshot.role != "client", game.phase != "gameOver", !store.snapshot.reconnecting {
                Section(store.t("Game")) {
                    Button {
                        sheet = nil
                        store.setPaused(!game.paused)
                    } label: {
                        Label(store.t(game.paused ? "Resume game" : "Pause game"),
                              systemImage: game.paused ? "play.fill" : "pause.fill")
                    }
                    .accessibilityIdentifier("pause-game")
                    timerPicker(Binding(get: { game.timerSeconds }, set: store.timer))
                    if store.snapshot.role == "host" {
                        Button { confirmEndGame = true } label: {
                            Label(store.t("Return to lobby"), systemImage: "person.3")
                        }
                        .accessibilityIdentifier("return-to-lobby")
                        .alert(store.t("End this game? Everyone will stay in the room to set up the next one."), isPresented: $confirmEndGame) {
                            Button(store.t("Return to lobby"), role: .destructive) {
                                sheet = nil
                                store.returnToLobby()
                            }
                            Button(store.t("Cancel"), role: .cancel) {}
                        }
                    }
                }
            }
            Section {
                NavigationLink { AccountPanel(store: store) } label: {
                    Label(store.t("Account"), systemImage: "person.crop.circle")
                }
                .accessibilityIdentifier("account-settings")
                colorVisionPicker
                Toggle(store.t("Show resource counts"), isOn: $showCounts)
                NavigationLink { AudioSettings(store: store) } label: {
                    Label(store.t("Sound effects"), systemImage: "speaker.wave.2")
                }
            }
            Section(store.t("Appearance")) {
                Picker(store.t("Color mode"), selection: $appearance) {
                    Text(store.t("Follow system")).tag("system")
                    Text(store.t("Light")).tag("light")
                    Text(store.t("Dark")).tag("dark")
                }
                Picker(store.t("Visual theme"), selection: themeSelection) {
                    ForEach(BoardStyle.allCases) { Text($0.name).tag($0.rawValue) }
                    ForEach(importedThemes) { Text($0.name).tag($0.id.uuidString) }
                }
                HeroIsland(softEdges: softEdges)
                    .frame(height: 152)
                    .clipShape(RoundedRectangle(cornerRadius: 13))
                    .accessibilityHidden(true)
                if theme.classicArtwork {
                    Toggle(store.t("Soft tile edges"), isOn: $softEdges)
                }
                if activeCustomTheme != nil {
                    Button(store.t("Remove theme"), role: .destructive) {
                        let remaining = importedThemes.filter { $0.id.uuidString != customThemeID }
                        storeImportedThemes(remaining)
                        customThemeID = ""
                    }
                }
            }
            Section {
                Toggle(store.t("Share anonymous game stats"), isOn: Binding(
                    get: { store.sharesUsage == true }, set: store.setUsageSharing
                ))
                .accessibilityIdentifier("share-usage")
            } footer: {
                usageDetails
            }
            Section {
                Link(destination: URL(string: "https://openhexes.com/support/")!) {
                    Label(store.t("Support"), systemImage: "questionmark.bubble")
                }
                Link(destination: URL(string: "https://openhexes.com/privacy/")!) {
                    Label(store.t("Privacy policy"), systemImage: "hand.raised")
                }
            }
            Section {
                languagePicker
                if store.snapshot.game != nil {
                    NavigationLink {
                        help
                    } label: {
                        Label(store.t("How to play"), systemImage: "questionmark.circle")
                    }
                }
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if let game = store.snapshot.game, game.phase != "gameOver" {
                let leaving = store.snapshot.role == "client" || store.snapshot.serverRoom == true
                Button {
                    sheet = nil
                    store.close()
                } label: {
                    Label(store.t(leaving ? "Leave room" : "Save and exit"),
                          systemImage: leaving ? "rectangle.portrait.and.arrow.right" : "square.and.arrow.down")
                        .font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.bordered)
                .accessibilityIdentifier("exit-match")
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                .background(theme.color("panel"))
                .overlay(alignment: .top) {
                    Rectangle().fill(theme.color("border").opacity(0.5)).frame(height: 1)
                }
            }
        }
        .navigationTitle(store.t("Settings"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { closeButton }
    }

    private var languagePicker: some View {
        Picker(store.t("Language"), selection: Binding(get: { store.language }, set: store.setLanguage)) {
            ForEach(store.catalog.languages) { Text($0.name).tag($0.id) }
        }
        .accessibilityIdentifier("language-picker")
    }

    private var languageSettings: some View {
        Form {
            languagePicker.pickerStyle(.inline).labelsHidden()
        }
        .navigationTitle(store.t("Language"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { closeButton }
    }

    private func storeImportedThemes(_ themes: [ImportedTheme]) {
        if let data = try? JSONEncoder().encode(themes) { customThemeData = data }
    }

    private var help: some View {
        List {
            Section {
                Text(store.t("Build settlements, cities and roads. The first to reach the game's victory points (10 by default) wins."))
                Label(store.t("Settlement 1 · City 2 · Point card 1 (hidden)."), systemImage: "house.fill")
                Text(store.t("🛣️ Longest Road (5+ segments in a row): 2 points. ⚔️ Largest Army (3+ knights): 2 points."))
            }
            Section(store.t("Building Costs")) {
                buildingCosts
            }
            Section(store.t("📡 Server-hosted rooms")) {
                Text(store.t("You pick the map and rules. The game keeps running if you disconnect."))
                Text(store.t("Enter a 5- or 6-character room code."))
                Link(store.t("Privacy policy"), destination: URL(string: "https://openhexes.com/privacy/")!)
            }
        }
        .navigationTitle(store.t("How to play"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { closeButton }
    }

    private var costs: some View {
        List {
            buildingCosts
        }
        .navigationTitle(store.t("Building Costs"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { closeButton }
    }

    @ViewBuilder private var buildingCosts: some View {
        buildingCost("Road", key: "road")
        if store.snapshot.game?.seafaring == true { buildingCost("Ship", key: "ship") }
        buildingCost("Settlement", key: "settlement")
        buildingCost("City", key: "city")
        buildingCost("Development card", key: "dev")
    }

    private func buildingCost(_ title: String, key: String) -> some View {
        let cost = store.catalog.costs[key] ?? [:]
        let cards = Terrain.resources.flatMap { resource in
            Array(repeating: resource, count: cost[resource.id, default: 0])
        }
        let ingredients = Terrain.resources.compactMap { resource in
            cost[resource.id].map { "\($0) × \(store.t(resource.name))" }
        }
        return VStack(alignment: .leading, spacing: 5) {
            Text(store.t(title)).font(.body.weight(.semibold))
            HStack(spacing: 5) {
                ForEach(cards.indices, id: \.self) { index in
                    buildingCostIcon(cards[index])
                        .frame(maxWidth: 42, minHeight: 42, maxHeight: 42)
                }
            }
        }
        .padding(.vertical, 3)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(store.t(title)), \(ingredients.joined(separator: " + "))")
        .accessibilityIdentifier("cost-\(key)")
    }

    @ViewBuilder private func buildingCostIcon(_ resource: Terrain) -> some View {
        if theme.texture == "competitive", let rows = store.catalog.resourceSprites[resource.id] {
            Canvas { context, size in
                let pixel = min(size.width, size.height) / 16
                let x = (size.width - pixel * 16) / 2
                let y = (size.height - pixel * 16) / 2
                for (row, columns) in rows.enumerated() {
                    for (column, hex) in columns.enumerated() {
                        if let hex {
                            let rect = CGRect(x: x + CGFloat(column) * pixel, y: y + CGFloat(row) * pixel,
                                              width: pixel, height: pixel)
                            context.fill(Path(rect), with: .color(Color(hex: hex)), style: FillStyle(antialiased: false))
                        }
                    }
                }
            }
        } else {
            let directory = theme.texture == "tabletop" ? "tabletop/icons" : "resources"
            if let art = ThemeArt.asset("themes/\(directory)/\(resource.id).webp") {
                Image(uiImage: art).resizable().scaledToFit()
            } else {
                Image(systemName: resource.icon)
            }
        }
    }

    private var closeButton: some ToolbarContent {
        ToolbarItem(placement: .confirmationAction) { Button(store.t("Close")) { sheet = nil } }
    }

    private func rememberName() {
        options.name = options.name.trimmingCharacters(in: .whitespacesAndNewlines)
        if options.name.isEmpty { options.name = "Player 1" }
        playerName = options.name
    }

    private func start() {
        rememberName()
        options.custom = options.shape == "custom" ? setupMap : nil
        store.start(options)
        if store.snapshot.game != nil { sheet = nil }
    }
}

private extension OpenHexesRoot {
    var usageDetails: some View {
        Text(store.t("Count games and active devices. Include how often you play, game length, mode, map type, platform and app version. No player or room IDs."))
            .fixedSize(horizontal: false, vertical: true)
    }

    var usageInvitation: some View {
        DisclosureGroup(store.t("Share anonymous game stats?")) {
            usageDetails
            HStack {
                Button(store.t("No")) { store.setUsageSharing(false) }
                Button(store.t("Yes")) { store.setUsageSharing(true) }
            }
            .buttonStyle(.bordered)
            .controlSize(.large)
        }
        .font(.footnote)
        .tint(theme.color("text"))
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .frame(minHeight: 44)
        .background(theme.color("panel"), in: RoundedRectangle(cornerRadius: 10))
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
