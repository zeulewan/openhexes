import SwiftUI

struct MatchView: View {
    let game: Game
    let store: GameStore
    let softEdges: Bool
    let landscape: Bool
    let expandedSidebar: Bool
    let compactPortrait: Bool
    let openSettings: () -> Void
    let openCosts: () -> Void

    @Environment(\.gameTheme) private var theme
    @ScaledMetric(relativeTo: .caption) private var actionBarHeight: CGFloat = 58
    #if OPENHEXES_PREVIEWS
    @Environment(PreviewSession.self) private var preview: PreviewSession?
    @AppStorage("OpenHexes.recentLog") private var recentLog = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    private var inGallery: Bool { preview != nil }
    private var onTable: Bool { !landscape && preview?.handFirst == true && (panel == .trade || panel == .discard) }
    @State private var showStock = false
    private var usesBuildBar: Bool { !landscape && preview?.handFirst == true && !game.seafaring }
    private var inlineBuild: Bool { usesBuildBar && panel == .build }
    private var sheetSelection: Binding<Panel?> {
        Binding(get: { onTable || inlineBuild ? nil : panel }, set: { if !onTable && !inlineBuild { panel = $0 } })
    }
    #else
    private var inGallery: Bool { false }
    private var usesBuildBar: Bool { false }
    private var sheetSelection: Binding<Panel?> { $panel }
    #endif
    @State private var selection: String?
    @State private var panel: Panel?
    @State private var seatUnlocked: Int?
    @State private var robbery: RobberyTarget?
    @State private var resourceFocus: Terrain?
    @State private var showingTurnActions = false
    @State private var showingEvent = false
    @State private var showRoad = false
    @State private var focusedCard = 0

    private enum Panel: String, Identifiable {
        case discard, resources, build, trade, development, history, seats, results
        var id: String { rawValue }
    }

    private var handHeight: CGFloat {
        #if OPENHEXES_PREVIEWS
        if preview?.handFirst == true { return compactPortrait ? 98 : 132 }
        #endif
        return compactPortrait ? (game.players.count > 4 ? 68 : 82) : 132
    }

    private var tableInset: CGFloat {
        #if OPENHEXES_PREVIEWS
        if let preview, [1, 5].contains(preview.style), !PreviewHandAwards.hasAwards(game), !compactPortrait { return 9 }
        #endif
        return 0
    }

    private var compactControls: Bool { landscape && !expandedSidebar }
    private var seatColumns: Int {
        let limit = landscape ? (game.players.count == 4 ? 2 : 3) : ((5...6).contains(game.players.count) ? 3 : 4)
        return min(max(1, game.players.count), limit)
    }

    private var current: Game.Player? { game.players.first(where: { $0.id == game.promptedPlayer }) }
    private var player: Game.Player? { game.players.first(where: { $0.id == game.seat }) }
    private var locked: Bool { game.hotseat && game.seat != seatUnlocked && game.phase != "gameOver" }
    private var waiting: Bool { store.snapshot.awaitingMove == true }
    private var timed: Bool { game.phase != "gameOver" && (game.timerSeconds > 0 || game.heldMs != nil || game.deadline != nil) }
    private var boardSelection: String? {
        if !game.acting || game.paused || locked || store.snapshot.reconnecting || waiting { return nil }
        return game.placement(selected: selection)
    }

    private var phaseLabel: String {
        if game.phase == "gameOver", let winner = game.winner {
            return store.t("{name} wins", ["name": playerName(winner)])
        }
        if store.snapshot.reconnecting { return store.t("Disconnected") }
        if game.phase == "discard" {
            if game.pendingDiscard > 0 { return store.t("Discard {n}", ["n": game.pendingDiscard]) }
            return store.t("Discarding")
        }
        if game.phase == "gold" {
            return game.acting ? store.t("Gold · {n} left", ["n": game.goldCount]) : store.t("Choose a resource")
        }
        if boardSelection == "placeShip" { return store.t("Place your ship") }
        if boardSelection == "movePirate" { return store.t("Move the pirate") }
        if game.phase == "roadBuilding", game.seafaring { return store.t("Free routes: {n}", ["n": game.freeRoads]) }
        if game.main, let selection { return buildPrompt(selection) }
        if game.phase == "main", let trade = game.trade, trade.to.contains(game.seat), trade.response(from: game.seat) == nil {
            return store.t("Trade offer")
        }
        if !game.acting && game.phase == "setup" { return store.t("Initial placement") }
        let titles = [
            "setup": boardSelection == "placeRoad" ? "Place a road" : "Place a settlement",
            "roll": "Roll dice", "main": "Build and trade", "discard": "Discard",
            "robber": "Move the robber", "roadBuilding": "Free roads", "gameOver": "Game over"
        ]
        return store.t(titles[game.phase] ?? game.phase)
    }

    var body: some View {
        VStack(spacing: landscape || compactPortrait || inGallery ? 6 : 10) {
            if !inGallery { header.padding(.horizontal, 12) }
            if locked {
                passSeat.padding(.horizontal, 12)
            } else if landscape {
                HStack(spacing: 10) {
                    board
                    VStack(spacing: 6) {
                        seats
                        Spacer(minLength: 2)
                        hand
                        bottomActions
                    }
                    .frame(width: expandedSidebar ? 320 : 218)
                }
                .padding(.horizontal, 12)
            } else {
                seats.padding(.horizontal, 12)
                #if OPENHEXES_PREVIEWS
                if inGallery && recentLog {
                    PreviewRecentMoves(game: game) { panel = .history }.padding(.horizontal, 12)
                }
                #endif
                board
                    .padding(.vertical, tableInset)
                #if OPENHEXES_PREVIEWS
                if inGallery && PreviewHandAwards.hasAwards(game) {
                    PreviewHandAwards(game: game).padding(.horizontal, 6)
                }
                #endif
                hand
                    .frame(maxHeight: handHeight)
                    .offset(y: inGallery ? -3 : 0)
                    .padding(.horizontal, 12)
                bottomActions.padding(.horizontal, 12)
            }
        }
        .padding(.bottom, 4)
        .disabled(game.paused && !store.snapshot.reconnecting)
        .accessibilityHidden(game.paused && !store.snapshot.reconnecting)
        .overlay {
            if game.paused && !store.snapshot.reconnecting {
                pausedView
            }
        }
        .sheet(item: sheetSelection) { [resourceFocus] kind in
            NavigationStack {
                Group {
                    switch kind {
                    case .trade:
                        if let trade = game.trade, trade.from == game.seat {
                            TradeReplies(game: game, trade: trade, store: store, cards: tradeResources)
                        } else {
                            TradePanel(game: game, store: store, cards: tradeResources) { panel = nil }
                        }
                    case .resources:
                        HandDetails(game: game, store: store, focus: resourceFocus)
                    case .build:
                        BuildChoices(game: game, store: store) { key in
                            if !inGallery { GameAudio.shared.play("click") }
                            panel = nil
                            selection = key
                        }
                    case .discard:
                        CardSelection(game: game, store: store, focus: resourceFocus) { resources in
                            if store.action("discard", ["res": resources]) { panel = nil }
                        }
                    case .development:
                        DevelopmentPanel(game: game, store: store, firstCard: focusedCard) { panel = nil }
                    case .history:
                        List(Array(game.history.reversed().enumerated()), id: \.offset) { _, entry in Text(entry) }
                            .navigationTitle(store.t("Game log"))
                    case .results:
                        FinalStandings(game: game, store: store)
                    case .seats:
                        List {
                            Section {
                                ForEach(game.players) { player in
                                    playerDetails(player)
                                }
                            } footer: {
                                if store.snapshot.role != nil {
                                    Text(store.t("Hiding a name and flag only affects this device."))
                                }
                            }
                            if let vote = game.vote, vote.voters.contains(game.seat) {
                                Section(vote.name) {
                                    Button(store.t("Wait")) { store.vote("wait"); panel = nil }
                                    Button(store.t("Replace with a bot")) { store.vote("bot"); panel = nil }
                                    Button(store.t("Remove player"), role: .destructive) { store.vote("remove"); panel = nil }
                                }
                            }
                        }
                        .navigationTitle(store.t("Players"))
                    }
                }
                .disabled(waiting || store.snapshot.reconnecting)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    if timed && kind != .results && !(inGallery && kind == .discard) {
                        ToolbarItem(placement: .topBarLeading) {
                            MatchCountdown(game: game, label: timerLabel, audible: false)
                        }
                    }
                    if kind == .results, store.snapshot.role != nil {
                        ToolbarItem(placement: .cancellationAction) {
                            Button(store.t(store.snapshot.role == "host" ? "Return to lobby" : "Leave room")) {
                                panel = nil
                                if store.snapshot.role == "host" { store.returnToLobby() } else { store.close() }
                            }
                            .accessibilityIdentifier("results-room-action")
                        }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button(kind == .results ? store.t("View board") : store.t("Close")) { panel = nil }
                    }
                }
            }
            #if OPENHEXES_PREVIEWS
            .modifier(PreviewSheet(isTrade: kind == .trade))
            #endif
        }
        #if OPENHEXES_PREVIEWS
        .modifier(ForegroundTurnCue(game: game, store: store))
        .onAppear {
            guard let preview else { return }
            switch preview.screen {
            case .trade, .offer: panel = .trade
            case .discard: panel = .discard
            case .build: panel = .build
            case .dev: if !preview.handFirst { panel = .development }
            case .steal: place(12)
            default: break
            }
        }
        .onChange(of: panel) {
            if panel == nil && game.pendingDiscard == 0 { preview?.deal = PreviewDeal() }
        }
        .onChange(of: game.pendingDiscard) {
            if game.pendingDiscard > 0 && preview?.handFirst == true {
                preview?.deal = PreviewDeal()
                panel = .discard
            } else if game.pendingDiscard == 0 { preview?.deal = PreviewDeal() }
        }
        #endif
        .confirmationDialog(store.t("Pick who to rob."), isPresented: Binding(
            get: { robbery != nil }, set: { if !$0 { robbery = nil } }
        ), titleVisibility: .visible, presenting: robbery) { target in
            ForEach(target.victims, id: \.self) { id in
                let count = game.players.first(where: { $0.id == id })?.cards ?? 0
                Button(count == 1 ? store.t("{name} (1 card)", ["name": playerName(id)])
                       : store.t("{name} ({n} cards)", ["name": playerName(id), "n": count])) {
                    store.action(target.action, ["tile": target.tile, "victim": id])
                }
            }
        }
        .onChange(of: store.snapshot.reconnecting || game.paused) {
            if store.snapshot.reconnecting || game.paused {
                panel = nil
                selection = nil
                robbery = nil
            }
        }
        .onChange(of: game.phase) { _, phase in
            selection = nil
            if panel == .discard && phase != "discard" || panel == .build && phase != "main" { panel = nil }
            if phase == "discard", game.pendingDiscard > 0 && !inGallery { panel = nil }
            if phase != "robber" { robbery = nil }
            if panel == .development && game.current == game.seat && phase != "main" { panel = nil }
        }
        .onChange(of: game.pendingDiscard) {
            if game.pendingDiscard == 0 && panel == .discard { panel = nil }
        }
        .onChange(of: game.seat) {
            seatUnlocked = nil
            robbery = nil
            selection = nil
            panel = nil
            showingTurnActions = false
        }
        .onChange(of: game.actions) {
            if let selection, !game.hasTargets(selection) { self.selection = nil }
        }
        .onChange(of: game.turn) {
            if panel == .trade || panel == .build { panel = nil }
        }
        .onChange(of: game.current) {
            if panel == .build || (game.current == game.seat && (panel == .development || panel == .resources)) { panel = nil }
            selection = nil
            robbery = nil
        }
        .onChange(of: game.canBankTrade) { _, available in
            if !available && panel == .trade { panel = nil }
        }
        .onChange(of: game.trade?.id) {
            showingTurnActions = false
            if panel == .trade { panel = nil }
        }
        .onChange(of: game.winner, initial: true) { _, winner in
            if winner != nil && game.phase == "gameOver" { panel = .results }
            if winner == nil && panel == .results { panel = nil }
        }
    }

    private var board: some View {
        BoardSurface(game: game, fadedEdges: softEdges, cornerRadius: landscape ? 22 : 0,
                     showRoad: showRoad,
                     selection: boardSelection, select: place, localize: { store.t($0) })
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            #if OPENHEXES_PREVIEWS
            .allowsHitTesting(!onTable).accessibilityHidden(onTable)
            .overlay { if inGallery && !onTable { sampleCorners } }
            .overlay {
                if onTable {
                    PreviewMarket(game: game, store: store, cards: tradeResources) { panel = nil }
                        .transition(.opacity.combined(with: .scale(scale: 0.96, anchor: .bottom)))
                }
            }
            .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: onTable)
            .overlay {
                if inGallery, let live = store.snapshot.game { PreviewRollOverlay(game: live, store: store) }
            }
            #endif
    }

    #if OPENHEXES_PREVIEWS
    private var sampleCorners: some View {
        Color.clear.allowsHitTesting(false)
            .overlay(alignment: .topLeading) { sampleBank.padding(6) }
            .overlay(alignment: .topTrailing) {
                corner("lightbulb.fill", "Building Costs", "match-costs", action: openCosts)
            }
            .overlay(alignment: .bottomLeading) {
                corner("clock.arrow.circlepath", "Game log", "match-history") { panel = .history }
            }
            .overlay(alignment: .bottomTrailing) {
                corner("slider.horizontal.3", "Settings", "match-settings", action: openSettings)
            }
    }

    private func corner(_ icon: String, _ label: String, _ id: String, action: @escaping () -> Void) -> some View {
        Button {
            if !inGallery { GameAudio.shared.play("click") }
            action()
        } label: {
            Image(systemName: icon)
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(Color(hex: "53341c"))
                .frame(width: 36, height: 36)
                .background(LinearGradient(colors: [Color(hex: "fff5d6"), Color(hex: "f1cd94")],
                                           startPoint: .top, endPoint: .bottom), in: Circle())
                .overlay(Circle().strokeBorder(.white.opacity(0.64)))
                .shadow(color: .black.opacity(0.3), radius: 2, y: 2)
                .frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .padding(3).buttonStyle(.plain)
        .accessibilityLabel(store.t(label))
        .accessibilityIdentifier(id)
    }

    private var sampleBank: some View {
        HStack(spacing: 2) {
            Image(systemName: "building.columns.fill")
                .font(.system(size: 14, weight: .semibold))
                .accessibilityHidden(true)
            Grid(horizontalSpacing: 1, verticalSpacing: 1) {
                ForEach([0, 2, 4], id: \.self) { start in
                    GridRow {
                        ForEach(Array(Terrain.resources.dropFirst(start).prefix(2))) { item in
                            let count = game.bank[item.id, default: 0]
                            let quantity = !game.exactBank && count == 2 ? "2+" : count.formatted()
                            HStack(spacing: 1) {
                                if let art = ThemeArt.resource(item, theme: theme) {
                                    Image(uiImage: art).resizable().scaledToFit().frame(width: 12, height: 15)
                                }
                                Text(quantity).lineLimit(1).minimumScaleFactor(0.9)
                            }
                            .frame(width: 28, alignment: .leading)
                            .accessibilityElement(children: .ignore)
                            .accessibilityLabel("\(store.t(item.name)) \(quantity)")
                        }
                        if start == 4, let left = game.deckRemaining {
                            HStack(spacing: 1) {
                                DevelopmentArt(face: "back")
                                    .frame(width: 12, height: 17)
                                Text(left.formatted()).fixedSize().lineLimit(1)
                            }
                            .frame(width: 28, alignment: .leading)
                            .accessibilityElement(children: .ignore)
                            .accessibilityLabel("Development cards left")
                            .accessibilityValue(left.formatted())
                            .accessibilityIdentifier("deck-remaining")
                        }
                    }
                }
            }
        }
        .padding(.horizontal, 3).padding(.vertical, 2)
        .background(Color(hex: "fff0cb").opacity(0.96), in: RoundedRectangle(cornerRadius: 8))
        .font(.system(size: 10.5, weight: .bold, design: .rounded).monospacedDigit())
        .foregroundStyle(Color(hex: "342114"))
        .shadow(color: .black.opacity(0.14), radius: 1, y: 1)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(store.t("Bank"))
        .accessibilityIdentifier("match-bank")
        .allowsHitTesting(false)
    }

    #endif

    private var bank: some View {
        HStack(spacing: 0) {
            ForEach(Terrain.resources) { resource in
                let count = game.bank[resource.id, default: 0]
                let quantity = !game.exactBank && count == 2 ? "2+" : count.formatted()
                VStack(spacing: 1) {
                    Group {
                        if let art = ThemeArt.resource(resource, theme: theme) {
                            Image(uiImage: art).resizable().scaledToFit()
                        } else {
                            Image(systemName: resource.icon).resizable().scaledToFit()
                        }
                    }
                    .frame(maxWidth: 21, maxHeight: 18)
                    Text(quantity).lineLimit(1).minimumScaleFactor(0.8)
                }
                .frame(maxWidth: .infinity)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(store.t(resource.name)) \(quantity)")
            }
        }
        .font(.caption.monospacedDigit().bold())
        .foregroundStyle(theme.color("text"))
        .padding(.horizontal, 3)
        .frame(maxWidth: 184, minHeight: 42)
        .background(theme.color("panel").opacity(0.88), in: RoundedRectangle(cornerRadius: 9))
        .accessibilityElement(children: .contain)
        .accessibilityLabel(store.t("Bank"))
        .accessibilityIdentifier("match-bank")
    }

    @ViewBuilder private var roundEvent: some View {
        if let event = game.event {
            Button {
                if !inGallery { GameAudio.shared.play("click") }
                showingEvent.toggle()
            } label: {
                Text(event.icon).frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .accessibilityLabel(event.name)
            .accessibilityIdentifier("round-event")
            .popover(isPresented: $showingEvent) {
                VStack(alignment: .leading, spacing: 5) {
                    Text(event.name).font(.headline)
                    Text(event.detail).font(.body).fixedSize(horizontal: false, vertical: true)
                }
                .frame(width: 225, alignment: .leading).padding()
                .presentationCompactAdaptation(.popover)
            }
        }
    }

    private var pausedView: some View {
        ZStack {
            Rectangle().fill(.regularMaterial).ignoresSafeArea()
            VStack(spacing: 14) {
                if timed { countdown }
                Label(store.t("Game paused"), systemImage: "pause.circle.fill")
                    .font(.title2.bold())
                if store.snapshot.role == "client" {
                    Text(store.t("Waiting for the host to resume."))
                    Button(store.t("Leave room")) { store.close() }
                        .buttonStyle(.bordered)
                } else {
                    Button {
                        store.setPaused(false)
                    } label: {
                        Label(store.t("Resume game"), systemImage: "play.fill")
                            .foregroundStyle(theme.color("actionInk"))
                    }
                    .buttonStyle(.borderedProminent)
                    .accessibilityIdentifier("resume-game")
                    Button(store.t("Settings"), action: openSettings)
                }
            }
            .controlSize(.large)
            .multilineTextAlignment(.center)
            .padding()
        }
    }

    private var timerLabel: String { store.t(game.autoRoll ? "Auto-roll" : "Turn timer") }
    private var countdown: some View {
        MatchCountdown(game: game, label: timerLabel, audible: !inGallery)
    }

    private var header: some View {
        HStack(spacing: 0) {
            if !locked {
                bank
                roundEvent
            }
            Spacer(minLength: game.event == nil ? 10 : 3)
            VStack(spacing: game.dice == nil ? 0 : 3) {
                DiceRollView(dice: game.dice, rollCount: game.rollCount ?? 0,
                             label: store.t("Roll"), compact: compactControls || compactPortrait)
                    .frame(height: game.dice == nil ? 0 : nil)
                if timed { countdown }
            }
            .fixedSize()
            .frame(minHeight: timed && !compactControls && !compactPortrait ? 54 : 44)
            Spacer(minLength: 3)
            Button {
                if !inGallery { GameAudio.shared.play("click") }
                openCosts()
            } label: {
                Image(systemName: "lightbulb").frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel(store.t("Building Costs"))
            .accessibilityIdentifier("match-costs")
            Button {
                if !inGallery { GameAudio.shared.play("click") }
                panel = .history
            } label: {
                Image(systemName: "clock.arrow.circlepath").frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel(store.t("Game log"))
            .accessibilityIdentifier("match-history")
            Button(action: openSettings) {
                Image(systemName: "slider.horizontal.3").frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel(store.t("Settings"))
            .accessibilityIdentifier("match-settings")
        }
        .buttonStyle(.plain)
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }

    private var passSeat: some View {
        VStack(spacing: 15) {
            Spacer()
            Image(systemName: "hand.raised.fill")
                .font(.system(size: 44, weight: .light))
            Text(player?.name ?? "").font(.title.bold()).pieceName(player?.color ?? "#30251b")
            Button {
                seatUnlocked = game.seat
                if game.canBankTrade && !game.main && current?.kind == "human" { panel = .trade }
            } label: {
                Label(store.t("Ready"), systemImage: "play.fill")
                    .foregroundStyle(theme.color("actionInk"))
                    .frame(minHeight: 40)
            }
            .buttonStyle(.borderedProminent)
            .tint(theme.color("action"))
            Spacer()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(.primary.opacity(0.07), in: RoundedRectangle(cornerRadius: 22))
    }
}

// MARK: - Players and awards

extension MatchView {
    @ViewBuilder private var seats: some View {
        #if OPENHEXES_PREVIEWS
        if let preview, preview.handFirst {
            PreviewRoster(style: preview.style, game: game, store: store, onOwnSeat: { showStock = true })
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("match-players")
                .popover(isPresented: $showStock) {
                    VStack(spacing: 10) {
                        Text("Your pieces left").font(.headline)
                        PreviewPieceStock(game: game, store: store)
                    }
                    .frame(width: 272)
                    .padding()
                    .presentationCompactAdaptation(.popover)
                }
        } else if let preview {
            PreviewRoster(style: preview.style, game: game, store: store)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(store.t("Players"))
                .accessibilityValue(voiceOverTurn + game.players.map { player in
                    "\(player.name), \(player.points) points, \(player.cards) resources, \(player.developmentCards ?? 0) development cards, " +
                        "\(player.knights ?? 0) knights, \(player.roadLength ?? 0) roads"
                }.joined(separator: ". "))
                .accessibilityIdentifier("match-players")
        } else {
            gameSeats
        }
        #else
        gameSeats
        #endif
    }

    private var gameSeats: some View {
        ViewThatFits(in: .vertical) {
            seatList.fixedSize(horizontal: false, vertical: true)
            ScrollView { seatList }
        }
        .frame(maxHeight: landscape ? 142 : 220)
    }

    private var seatList: some View {
        Button {
            panel = .seats
        } label: {
            SeatGrid(maximumColumns: seatColumns) {
                ForEach(game.players) { player in
                    seatCard(player)
                }
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(store.t("Players"))
        .accessibilityValue(voiceOverTurn + game.players.map { player in
            "\(player.name), \(store.t("Victory points")) \(player.points), \(store.t("Resource cards")) \(player.cards), " +
                "\(store.t("Development cards")) \(player.developmentCards ?? 0)" +
                (game.discarding.contains(player.id) ? ", " + store.t("Discarding") : "")
        }.joined(separator: ". "))
        .accessibilityIdentifier("match-players")
    }

    private var voiceOverTurn: String {
        let round = game.round > 0 ? "\(store.t("Round")) \(game.round), " : ""
        return round + (current?.name ?? "") + ", " + phaseLabel + ". "
    }

    private func seatCard(_ player: Game.Player) -> some View {
        let discarding = game.discarding.contains(player.id)
        let active = game.phase == "discard" ? discarding : player.id == game.promptedPlayer
        let ink = theme.dark ? Color.white : Color(hex: "#241c16")
        let tint = Color(hex: player.color)
        let shape = RoundedRectangle(cornerRadius: 8)
        return VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 3) {
                playerBanner(player, height: 11)
                SeatName(name: player.name)
                Spacer(minLength: 0)
                if player.connected == false {
                    Image(systemName: "wifi.slash").accessibilityLabel(store.t("Disconnected"))
                }
                if discarding {
                    Image(systemName: "trash.fill")
                } else if game.roadHolder == player.id {
                    Image(systemName: "road.lanes")
                } else if active {
                    Image(systemName: "play.fill").font(.system(size: 8, weight: .bold))
                }
            }
            .font(.caption2.bold())
            HStack(spacing: 2) {
                seatCount(.victory, player.points)
                Spacer(minLength: 0)
                seatCount(.resources, player.cards)
                if let count = player.developmentCards {
                    Spacer(minLength: 0)
                    seatCount(.development, count)
                }
            }
            .frame(maxWidth: 99, alignment: .leading)
        }
        .dynamicTypeSize(...DynamicTypeSize.large)
        .foregroundStyle(ink)
        .padding(.horizontal, 5)
        .padding(.vertical, 4)
        .frame(maxWidth: .infinity, minHeight: 44, maxHeight: .infinity, alignment: .leading)
        .background {
            shape.fill(theme.dark ? Color(hex: "#18191e") : .white)
                .overlay(shape.fill(tint.opacity(theme.dark ? 0.30 : 0.37)))
        }
        .overlay(shape.strokeBorder(active ? ink : tint.opacity(0.62), lineWidth: active ? 2 : 0.8))
        .opacity(player.retired ? 0.5 : 1)
    }

    private func playerDetails(_ player: Game.Player) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                playerBanner(player, height: 17)
                Text(player.name)
                    .font(.subheadline.weight(.semibold))
                    .pieceName(player.color)
                    .accessibilityAddTraits(.isHeader)
                if game.discarding.contains(player.id) {
                    Label(store.t("Discarding"), systemImage: "trash.fill").font(.caption)
                }
                if player.connected == false {
                    Label(store.t("Disconnected"), systemImage: "wifi.slash").font(.caption)
                }
                if let hidden = player.identityHidden {
                    Spacer()
                    playerSafety(player, hidden: hidden)
                }
            }
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 118), alignment: .leading)],
                      alignment: .leading, spacing: 6) {
                playerStat("Victory points", count: player.points, icon: .victory)
                playerStat("Resource cards", count: player.cards, icon: .resources)
                if let count = player.developmentCards {
                    playerStat("Development cards", count: count, icon: .development)
                }
                if let count = player.knights {
                    playerStat("Knights played", count: count, icon: .knight)
                }
                if let length = player.roadLength {
                    playerStat("Your own longest road", count: length, icon: .road)
                }
            }
            .font(.caption)
            if game.roadHolder == player.id {
                Label(store.t("Longest Road (+2)"), systemImage: "road.lanes").font(.subheadline.weight(.bold))
                if !game.winningRoad.isEmpty {
                    Button(store.t(showRoad ? "Hide longest road" : "Highlight longest road")) {
                        showRoad.toggle()
                        panel = nil
                    }
                    .buttonStyle(.bordered)
                    .accessibilityIdentifier("toggle-longest-road")
                }
            }
        }
        .padding(.vertical, 4)
    }

    private func playerSafety(_ player: Game.Player, hidden: Bool) -> some View {
        let action = store.t(hidden ? "Show name and flag" : "Hide name and flag")
        return Menu {
            Button {
                store.setIdentityHidden(!hidden, for: player.id)
            } label: {
                Label(action, systemImage: hidden ? "eye" : "eye.slash")
            }
            if let url = URL(string: "https://openhexes.com/support/?topic=report") {
                Link(destination: url) {
                    Label(store.t("Report player"), systemImage: "flag")
                }
            }
        } label: {
            Image(systemName: hidden ? "eye.slash" : "ellipsis.circle")
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel("\(player.name), \(action), \(store.t("Report player"))")
        .accessibilityIdentifier("player-safety-\(player.id)")
    }

    private func playerBanner(_ player: Game.Player, height: CGFloat) -> some View {
        PlayerBanner(flag: player.flag, palette: store.catalog.flagPalette, color: Color(hex: player.color), height: height)
    }

    private enum SeatIcon {
        case victory, resources, development, knight, road

        @ViewBuilder var image: some View {
            switch self {
            case .victory:
                art("victory-point.png", fallback: "trophy.fill").clipShape(Circle())
            case .resources:
                art("icons/hand.webp", fallback: "rectangle.stack.fill")
            case .development:
                art("development/back.webp", fallback: "rectangle.portrait.fill")
            case .knight:
                art("icons/knight.webp", fallback: "shield.fill")
            case .road:
                Image(systemName: "road.lanes").resizable().scaledToFit()
            }
        }

        @ViewBuilder private func art(_ path: String, fallback: String) -> some View {
            if let image = ThemeArt.asset("themes/tabletop/" + path) {
                Image(uiImage: image).resizable().scaledToFit()
            } else {
                Image(systemName: fallback).resizable().scaledToFit()
            }
        }
    }

    private func seatCount(_ icon: SeatIcon, _ count: Int) -> some View {
        HStack(spacing: 1) {
            icon.image.frame(width: icon == .development ? 11 : 13, height: icon == .development ? 16 : 13)
            Text(count.formatted()).font(.system(size: 11, weight: .bold, design: .rounded))
                .monospacedDigit().lineLimit(1).minimumScaleFactor(0.78)
        }
    }

    private func playerStat(_ label: String, count: Int, icon: SeatIcon) -> some View {
        HStack(spacing: 3) {
            icon.image.frame(width: 17, height: 18)
            Text(count.formatted()).monospacedDigit().fontWeight(.semibold)
                .fixedSize(horizontal: true, vertical: false)
            Text(store.t(label))
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(store.t(label))
        .accessibilityValue(count.formatted())
    }
}

// MARK: - Hand and turn actions

extension MatchView {
    @ViewBuilder private var hand: some View {
        if store.snapshot.spectating != true {
            #if OPENHEXES_PREVIEWS
            if let preview, preview.style != 6 {
                PreviewHand(style: preview.style, game: game, store: store, onResource: { resource in
                    resourceFocus = resource
                    if preview.handFirst && !landscape && (game.pendingDiscard > 0 || game.main || game.canBankTrade || game.trade != nil) {
                        selection = nil
                        panel = game.pendingDiscard > 0 ? .discard : .trade
                        preview.pick(resource, in: game)
                    } else { panel = game.pendingDiscard > 0 ? .discard : .resources }
                }, onDevelopment: { index in
                    focusedCard = index
                    panel = .development
                }, draft: onTable ? preview.deal : nil)
            } else {
                regularHand
            }
            #else
            regularHand
            #endif
        }
    }

    private var regularHand: some View {
        HStack(spacing: 5) {
            ForEach(Terrain.resources) { resource in
                Button {
                    resourceFocus = resource
                    panel = game.pendingDiscard > 0 ? .discard : .resources
                } label: {
                    ResourceCard(resource: resource, count: game.hand[resource.id, default: 0],
                                 accessibilityName: store.t(resource.name), compact: compactControls,
                                 forceCount: game.pendingDiscard > 0)
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("hand-" + resource.id)
            }
            if !game.dev.isEmpty { developmentButton }
        }
        .disabled(waiting || store.snapshot.reconnecting)
    }

    @ViewBuilder private var bottomActions: some View {
        #if OPENHEXES_PREVIEWS
        if inlineBuild {
            PreviewBuildBar(game: game, store: store, choose: { key in
                panel = nil
                selection = key
            }, back: { panel = nil })
            .frame(height: actionBarHeight)
        } else if onTable, let preview {
            PreviewDealBar(game: game, store: store, draft: preview.deal) { panel = nil }.frame(height: actionBarHeight)
        } else { matchActions }
        #else
        matchActions
        #endif
    }

    private var matchActions: some View {
        HStack(spacing: 6) {
            if store.snapshot.reconnecting {
                ProgressView()
                Text(store.t(store.snapshot.connectionStatus))
                    .font(.footnote.weight(.semibold))
                    .accessibilityIdentifier("reconnecting")
                Spacer(minLength: 0)
                Button(store.t("Leave")) { store.close() }.buttonStyle(.bordered).controlSize(.large)
            } else if waiting {
                ProgressView().controlSize(.regular)
                Text(store.t("Syncing game…")).font(.subheadline.weight(.semibold))
                    .accessibilityIdentifier("move-pending")
            } else if game.vote?.voters.contains(game.seat) == true {
                Button { panel = .seats } label: {
                    Image(systemName: "hand.raised.fill")
                        .frame(width: compactControls ? 24 : 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(store.t("Vote"))
            }
            if !store.snapshot.reconnecting && !waiting {
                if let trade = game.trade, game.phase == "main", !showingTurnActions || !game.main {
                    tradeOffer(trade)
                } else {
                    controls
                }
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: actionBarHeight)
    }

    private var placementHint: some View {
        Text(phaseLabel)
            .lineLimit(2).minimumScaleFactor(0.78)
            .multilineTextAlignment(.center)
            .accessibilityIdentifier("match-phase")
    }

    private var rollLabel: some View {
        Label(store.t("Roll dice"), systemImage: "dice.fill")
            .font(.system(compactControls ? .headline : .title3, design: .rounded, weight: .heavy))
            .foregroundStyle(theme.color("actionInk"))
            .frame(maxWidth: .infinity, minHeight: compactControls ? 44 : 54)
            .background(theme.color("action"), in: RoundedRectangle(cornerRadius: 14))
            .contentShape(Rectangle())
    }

    private var controls: some View {
        VStack(spacing: 6) {
            if game.phase == "gameOver" {
                HStack {
                    Button {
                        panel = .results
                    } label: {
                        Image(systemName: "trophy.fill").frame(width: 44, height: 44)
                    }
                    .accessibilityLabel(store.t("Victory points"))
                    .accessibilityIdentifier("match-results")
                    if store.snapshot.role != "client" {
                        Button {
                            store.rematch()
                        } label: {
                            Label(store.t("Rematch"), systemImage: "arrow.clockwise")
                                .foregroundStyle(theme.color("actionInk"))
                                .frame(minHeight: compactControls ? 26 : 36)
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(theme.color("action"))
                    }
                    let host = store.snapshot.role == "host"
                    Button {
                        if host { store.returnToLobby() } else { store.close() }
                    } label: {
                        Text(store.t(host ? "Return to lobby" : "Leave")).lineLimit(1).minimumScaleFactor(0.7)
                            .frame(minHeight: compactControls ? 26 : 36)
                    }
                    .accessibilityIdentifier("postgame-room-action")
                    .buttonStyle(.bordered)
                }
            } else if store.snapshot.spectating == true {
                HStack {
                    Label(store.t("Spectator"), systemImage: "eye").font(.subheadline.bold())
                    Spacer()
                    Button(store.t("Leave room")) { store.close() }.buttonStyle(.bordered)
                }
                .accessibilityIdentifier("watching-match")
            } else if game.pendingDiscard > 0 {
                Button {
                    resourceFocus = nil
                    panel = .discard
                } label: {
                    Label("\(store.t("Discard")) \(game.pendingDiscard)", systemImage: "trash")
                        .foregroundStyle(theme.color("actionInk"))
                        .frame(maxWidth: .infinity, minHeight: compactControls ? 28 : 44)
                }
                .buttonStyle(.borderedProminent)
                .tint(theme.color("action"))
                .accessibilityIdentifier("open-discard")
            } else if game.phase == "discard" {
                Label(game.discarding.map(playerName).joined(separator: ", ") + " · " + store.t("Discarding"),
                      systemImage: "hourglass")
                    .font(.subheadline.weight(.bold)).lineLimit(2).minimumScaleFactor(0.8)
                    .accessibilityIdentifier("discard-waiting")
            } else if game.acting, game.phase == "roll" {
                Button {
                    store.action("roll")
                } label: {
                    #if OPENHEXES_PREVIEWS
                    if inGallery {
                        WoodenDice(side: compactControls ? 32 : 43)
                            .opacity(store.beforeToss == nil ? 1 : 0)
                            .frame(maxWidth: .infinity, minHeight: 54).contentShape(Rectangle())
                    } else {
                        rollLabel
                    }
                    #else
                    rollLabel
                    #endif
                }
                .buttonStyle(.plain)
                .accessibilityLabel(store.t("Roll dice"))
                .accessibilityIdentifier("roll-dice")
            } else if game.seafaring, game.acting, ["setup", "robber", "roadBuilding", "gold"].contains(game.phase) {
                HStack(spacing: 6) {
                    if game.phase != "gold" && !compactControls { placementHint }
                    VoyageControls(game: game, store: store, selection: $selection, landscape: landscape)
                }
            } else if game.main {
                if selection != nil {
                    HStack {
                        placementHint
                        if ShipMove.origin(selection) != nil {
                            Button(store.t("Back")) { selection = "moveShip" }
                                .frame(minHeight: 44)
                                .accessibilityIdentifier("choose-different-ship")
                        }
                        Spacer()
                        Button {
                            selection = nil
                        } label: {
                            Text(store.t("Cancel"))
                                .padding(.horizontal, 8)
                                .frame(minHeight: 44)
                                .contentShape(Rectangle())
                        }
                        .accessibilityIdentifier("cancel-placement")
                    }
                } else {
                    HStack(spacing: 4) {
                        turnTools
                        endTurn
                    }
                }
            } else if game.canBankTrade {
                HStack {
                    Button { panel = .trade } label: {
                        Label(store.t("Bank"), systemImage: "arrow.left.arrow.right").frame(minHeight: 44)
                    }
                    .accessibilityIdentifier("off-turn-bank")
                    if game.hotseat && current?.kind == "human" {
                        Button { store.passBank(game.current) } label: {
                            Label(playerName(game.current), systemImage: "arrow.uturn.backward").frame(minHeight: 44)
                        }
                        .accessibilityIdentifier("return-turn")
                    }
                }
                .buttonStyle(.plain)
            } else if game.acting, game.pendingKnight {
                HStack {
                    placementHint
                    Button(store.t("Cancel Knight")) { store.action("cancelKnight") }
                        .buttonStyle(.bordered)
                        .accessibilityIdentifier("cancel-knight")
                }
            } else if game.acting, game.phase == "roadBuilding" {
                Button(store.t("Finish placing roads")) { store.action("endRoadBuilding") }.buttonStyle(.bordered)
            } else if game.acting && (game.phase == "setup" || game.phase == "robber") {
                placementHint
            }
        }
        .font(compactControls ? .caption.weight(.semibold) : .subheadline.weight(.semibold))
        .controlSize(compactControls ? .small : .regular)
    }

    private var turnTools: some View {
        HStack(spacing: 4) {
            Button { panel = .build } label: {
                turnTool("Build", icon: "hammer.fill")
            }
            .accessibilityLabel(store.t("Build"))
            .accessibilityIdentifier("turn-build")
            if !usesBuildBar {
                Button { store.action("buyDev") } label: {
                    turnTool("Buy a card", icon: "plus.rectangle")
                }
                .disabled(!game.canBuy)
                .accessibilityLabel(store.t("Buy a card"))
                .accessibilityIdentifier("turn-buy")
            }
            Button {
                if !inGallery { GameAudio.shared.play("click") }
                if game.trade != nil { showingTurnActions = false } else { panel = .trade }
            } label: {
                turnTool(game.trade == nil ? "Trade" : "Trade offer", icon: "arrow.left.arrow.right")
            }
            .accessibilityLabel(store.t(game.trade == nil ? "Trade" : "Trade offer"))
            .accessibilityIdentifier("turn-trade")
        }
        .buttonStyle(.plain)
    }

    private func turnTool(_ title: String, icon: String) -> some View {
        VStack(spacing: 3) {
            Image(systemName: icon).font((usesBuildBar ? Font.title3 : .subheadline).weight(.semibold))
            if !compactControls {
                Text(store.t(title)).font((usesBuildBar ? Font.caption : .caption2).weight(.semibold))
                    .lineLimit(1).minimumScaleFactor(0.70)
            }
        }
        .frame(minWidth: compactControls ? 24 : 44, maxWidth: compactControls ? 24 : .infinity, minHeight: 44)
        .contentShape(Rectangle())
    }

    private func tradeOffer(_ trade: Game.Trade) -> some View {
        let own = trade.from == game.seat
        let narrow = compactControls || game.vote?.voters.contains(game.seat) == true
        return HStack(spacing: 4) {
            Button { panel = .trade } label: {
                TradeSummary(game: game, trade: trade, store: store, cards: tradeResources)
            }
            .accessibilityIdentifier("trade-offer-summary")

            if own {
                Button { showingTurnActions = true } label: { offerIcon("arrow.uturn.backward", store.t("Turn")) }
                    .accessibilityLabel(store.t("Turn actions"))
                    .accessibilityHint(store.t("Building or buying a card cancels this offer."))
                    .accessibilityIdentifier("trade-turn-actions")
                if !narrow {
                    Button { store.action("cancelTrade", ["tradeId": trade.id]) } label: { offerIcon("xmark", store.t("Cancel")) }
                        .accessibilityLabel(store.t("Cancel offer"))
                        .accessibilityIdentifier("trade-cancel")
                }
                let ready = trade.to.contains { trade.response(from: $0) == .accept || trade.response(from: $0) == .counter }
                Button { panel = .trade } label: {
                    offerIcon(ready ? "checklist" : "person.2", store.t("Replies"), prominent: ready)
                        #if OPENHEXES_PREVIEWS
                        .overlay(alignment: .top) {
                            if inGallery { PreviewReplyMarks(trade: trade).offset(y: -5) }
                        }
                        #endif
                }
                #if OPENHEXES_PREVIEWS
                .accessibilityValue(inGallery ? PreviewReplyMarks(trade: trade).description : "")
                #endif
                .accessibilityIdentifier("trade-responses")
            } else {
                tradeReply(trade, narrow: narrow)
            }
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 6)
        .padding(.vertical, 3)
        .background(theme.color("panel"), in: RoundedRectangle(cornerRadius: 8))
    }

    @ViewBuilder
    private func tradeReply(_ trade: Game.Trade, narrow: Bool) -> some View {
        let response = trade.response(from: game.seat)
        let many = [trade.give, trade.get].contains { $0.values.filter { $0 > 0 }.count > 1 }
        if response == .accept || response == .counter {
            Button {
                var values: [String: Any] = ["accept": false, "tradeId": trade.id]
                if let counter = trade.counter(from: game.seat) { values["counterId"] = counter.id }
                store.action("respondTrade", values)
            } label: {
                Text(store.t("Withdraw")).font(.caption.bold()).frame(minHeight: 44)
            }
            .accessibilityIdentifier("trade-withdraw")
        } else {
            if !narrow && response != .reject {
                Button { store.action("respondTrade", ["accept": false, "tradeId": trade.id]) } label: {
                    offerIcon("xmark", store.t("Decline"))
                }
                .accessibilityIdentifier("trade-decline")
            }
            if narrow || many {
                // Require a full view before accepting terms that may be truncated.
                Button { panel = .trade } label: { offerIcon("list.bullet", store.t("Review"), prominent: true) }
                    .accessibilityIdentifier("trade-review")
            } else {
                Button { panel = .trade } label: {
                    offerIcon("arrowshape.turn.up.left", store.t("Counter"), prominent: trade.openEnded)
                }
                .accessibilityLabel(store.t("Counteroffer"))
                .accessibilityIdentifier("trade-counter")
                if !trade.openEnded {
                    let canPay = trade.get.allSatisfy { game.hand[$0.key, default: 0] >= $0.value }
                    Button { store.action("respondTrade", ["accept": true, "tradeId": trade.id]) } label: {
                        offerIcon("checkmark", store.t("Accept"), prominent: true)
                    }
                    .disabled(!canPay)
                    .opacity(canPay ? 1 : 0.45)
                    .accessibilityIdentifier("trade-accept")
                }
            }
        }
    }

    private func offerIcon(_ symbol: String, _ title: String, prominent: Bool = false) -> some View {
        VStack(spacing: 3) {
            Image(systemName: symbol).font(.subheadline.bold()).accessibilityHidden(true)
            Text(title).font(.caption2.bold()).lineLimit(1).minimumScaleFactor(0.75)
        }
        .foregroundStyle(theme.color(prominent ? "accentInk" : "text"))
        .frame(width: compactControls ? 44 : 50, height: 44)
        .background(theme.color(prominent ? "accent" : "raised"), in: RoundedRectangle(cornerRadius: 8))
        .contentShape(Rectangle())
    }

    private func playerName(_ id: Int) -> String {
        game.players.first(where: { $0.id == id })?.name ?? store.t("Player")
    }

    private func tradeResources(_ cards: [String: Int]) -> String {
        if !cards.values.contains(where: { $0 > 0 }) { return store.t("Open to offers") }
        return Terrain.resources.compactMap { resource in
            let count = cards[resource.id, default: 0]
            return count > 0 ? "\(count) \(store.t(resource.name))" : nil
        }.joined(separator: ", ")
    }

    private var endTurn: some View {
        Button {
            store.action("endTurn")
        } label: {
            Group {
                if inGallery { Text(store.t("End turn")).padding(.horizontal, 8) } else { Label(store.t("End turn"), systemImage: "arrow.right") }
            }
                .foregroundStyle(theme.color("actionInk"))
                .lineLimit(1).minimumScaleFactor(0.75)
                .frame(minHeight: compactControls ? 24 : 34)
        }
        .buttonStyle(.borderedProminent)
        .tint(theme.color("action"))
        .accessibilityIdentifier("end-turn")
    }

    private var developmentButton: some View {
        Button {
            if !inGallery { GameAudio.shared.play("click") }
            panel = .development
        } label: {
            DevelopmentArt(face: "back")
                .aspectRatio(2.0 / 3, contentMode: .fit)
                .overlay(alignment: .bottomTrailing) {
                    HandCount(count: game.dev.count, compact: compactControls)
                }
                .frame(maxWidth: compactControls ? 32 : .infinity)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(store.t("Development cards"))
        .accessibilityValue(game.dev.count.formatted())
        .accessibilityIdentifier("turn-cards")
    }

    private func buildPrompt(_ selection: String) -> String {
        switch selection {
        case "road": store.t("Place a road")
        case "ship": store.t("Place your ship")
        case "moveShip": store.t("Select a ship to move")
        case "city": store.t("Choose a settlement to upgrade")
        default: store.t(ShipMove.origin(selection) == nil ? "Place a settlement" : "Choose a destination")
        }
    }

    private func place(_ id: Int) {
        guard let key = boardSelection else { return }
        switch key {
        case "placeSettlement":
            store.action("placeSettlement", ["vid": id])
        case "placeRoad", "placeShip":
            store.action(key, ["eid": id])
        case "moveRobber", "movePirate":
            let victims = store.victims(id, pirate: key == "movePirate")
            if !victims.isEmpty {
                robbery = RobberyTarget(action: key, tile: id, victims: victims)
            } else {
                store.action(key, ["tile": id])
            }
        case "moveShip":
            selection = ShipMove.destination(from: id)
        default:
            if let from = ShipMove.origin(key) {
                if store.action("moveShip", ["from": from, "to": id]) { selection = nil }
            } else if store.action("build", ["what": key, "at": id]) {
                selection = nil
            }
        }
    }
}

struct MatchCountdown: View {
    let game: Game
    let label: String
    let audible: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.gameTheme) private var theme

    var body: some View {
        TimelineView(.periodic(from: .now, by: 0.25)) { timeline in
            let remaining = game.heldMs ?? game.deadline.map { $0 - timeline.date.timeIntervalSince1970 * 1000 }
                ?? 0
            let seconds = max(0, Int(ceil(remaining / 1000)))
            let urgent = game.heldMs == nil && (1...10).contains(seconds)
            let pulse = !reduceMotion && remaining.truncatingRemainder(dividingBy: 1000) < 500
            let text = game.heldMs == nil && game.deadline == nil ? "–:––" : String(format: "%d:%02d", seconds / 60, seconds % 60)
            HStack(spacing: 3) {
                Image(systemName: game.heldMs != nil ? "pause.fill" : game.autoRoll ? "die.face.4" : "timer")
                    .font(.caption2.bold())
                Text(text).monospacedDigit().font(.headline.bold())
            }
            .fixedSize()
            .padding(.horizontal, 5)
            .padding(.vertical, 3)
            .foregroundStyle(urgent ? Color.white : theme.color("text"))
            .background(urgent ? Color(hex: pulse ? "74180f" : "ab251a") : theme.color("panel"), in: RoundedRectangle(cornerRadius: 7))
            .accessibilityElement(children: .ignore)
            .accessibilityIdentifier("turn-countdown")
            .accessibilityLabel(label)
            .accessibilityValue(text)
            .onChange(of: seconds, initial: true) { _, value in
                if audible && urgent && game.current == game.seat && (value <= 3 || (value == 10 && !game.autoRoll)) {
                    GameAudio.shared.timerWarning()
                }
            }
        }
    }
}

private struct FinalStandings: View {
    let game: Game
    let store: GameStore
    @Environment(\.gameTheme) private var theme
    @ScaledMetric(relativeTo: .caption2) private var columnWidth: CGFloat = 22
    @State private var expanded: Set<Int> = []

    private var standings: [Game.Player] {
        game.players.sorted { lhs, rhs in
            if rhs.id == game.winner { return false }
            if lhs.id == game.winner { return true }
            return lhs.points > rhs.points
        }
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                if let winner = game.players.first(where: { $0.id == game.winner }) {
                    VStack(spacing: 5) {
                        VictoryCup(color: Color(hex: winner.color))
                        HStack {
                            PlayerBanner(flag: winner.flag, palette: store.catalog.flagPalette, color: Color(hex: winner.color), height: 20)
                            Text(store.t("{name} wins!", ["name": winner.name]))
                                .font(.system(.title2, design: theme.heading).weight(.bold))
                                .accessibilityAddTraits(.isHeader)
                        }
                        Text(store.t("In {rounds} rounds ({turns} turns).", ["rounds": game.round, "turns": game.turn]))
                            .foregroundStyle(theme.color("muted")).font(.subheadline)
                    }
                    .multilineTextAlignment(.center)
                }
                VStack(spacing: 0) {
                    ForEach(standings) { player in
                        if player.id != game.winner { Divider() }
                        DisclosureGroup(isExpanded: Binding(
                            get: { expanded.contains(player.id) },
                            set: { show in
                                if show { expanded.insert(player.id) } else { expanded.remove(player.id) }
                            }
                        )) {
                            if let score = player.finalScore { breakdown(player, score) }
                        } label: {
                            HStack {
                                PlayerBanner(flag: player.flag, palette: store.catalog.flagPalette, color: Color(hex: player.color), height: 16)
                                Text(player.name).fontWeight(.semibold)
                                Spacer(minLength: 2)
                                Text("\(player.points) \(store.t("VP"))").bold().monospacedDigit()
                            }
                            .frame(minHeight: 44)
                            .accessibilityElement(children: .ignore)
                            .accessibilityLabel("\(player.name), \(player.points) \(store.t("Victory points"))")
                        }
                    }
                }
                .padding(.horizontal, 14)
                .background(theme.color("panel"), in: RoundedRectangle(cornerRadius: 14))
                if let rolls = game.finalRolls { histogram(rolls) }
            }
            .padding(16)
        }
        .onAppear { if let winner = game.winner { expanded.insert(winner) } }
        .foregroundStyle(theme.color("text"))
        .background(theme.color("background"))
        .navigationTitle(store.t("Game over"))
    }

    private func breakdown(_ player: Game.Player, _ score: Game.FinalScore) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            scoringLine("Settlement", "house.fill", score.settlements)
            scoringLine("City", "building.2.fill", score.cities, value: 2)
            scoringLine("Victory Point", "rectangle.portrait.on.rectangle.portrait.angled", score.victoryCards)
            if let points = score.islandPoints, points > 0 {
                scoringLine("Island bonus", "water.waves", points / 2, value: 2)
            }
            if score.largestArmy { Label(store.t("Largest Army (+2)"), systemImage: "shield.fill") }
            if score.longestRoad { Label(store.t("Longest Road (+2)"), systemImage: "road.lanes") }
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 124), alignment: .leading)], spacing: 4) {
                stat("Knights played", player.knights ?? 0)
                stat("Longest Road", player.roadLength ?? 0)
                stat("Stolen", score.stolen)
                stat("Gained", score.gained)
            }
            .padding(.top, 4)
            .foregroundStyle(theme.color("muted"))
        }
        .font(.caption.weight(.medium))
        .padding(.bottom, 12)
    }

    private func scoringLine(_ title: String, _ icon: String, _ count: Int, value: Int = 1) -> some View {
        HStack {
            Label("\(store.t(title)) × \(count)", systemImage: icon)
            Spacer()
            Text("+\(count * value)").monospacedDigit().bold()
        }
        .accessibilityElement(children: .combine)
    }

    private func stat(_ title: String, _ count: Int) -> some View {
        HStack {
            Text(store.t(title))
            Spacer()
            Text(count.formatted()).monospacedDigit().bold()
        }
        .accessibilityElement(children: .combine)
    }

    private func histogram(_ rolls: [Int]) -> some View {
        let peak = CGFloat(max(1, rolls.max() ?? 0))
        return VStack(spacing: 10) {
            Text(store.t("Game dice")).font(.headline).accessibilityAddTraits(.isHeader)
            ScrollView(.horizontal) {
                HStack(alignment: .bottom, spacing: 4) {
                    ForEach(rolls.indices, id: \.self) { index in
                        let total = index + 2
                        let count = rolls[index]
                        VStack(spacing: 4) {
                            Text(count.formatted())
                            RoundedRectangle(cornerRadius: 3)
                                .fill(theme.color(total == 7 ? "hot" : "accent"))
                                .frame(height: 64 * CGFloat(count) / peak)
                            Text(total.formatted()).bold()
                        }
                        .frame(minWidth: columnWidth)
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel("\(store.t("Roll")) \(total)")
                        .accessibilityValue(count.formatted())
                    }
                }
                .font(.caption2.monospacedDigit())
            }
            .defaultScrollAnchor(.center)
        }
        .padding(12)
        .background(theme.color("panel"), in: RoundedRectangle(cornerRadius: 14))
    }
}

private struct ResourceCard: View {
    @AppStorage("OpenHexes.counts") private var showCounts = true
    @Environment(\.gameTheme) private var theme
    let resource: Terrain
    let count: Int
    let accessibilityName: String
    let compact: Bool
    var forceCount = false

    var body: some View {
        let artwork = ThemeArt.resource(resource, theme: theme, card: true)
        let artworkRatio = artwork.map { $0.size.width / $0.size.height }
        let cardRatio = theme.classicArtwork ? artworkRatio ?? 2.0 / 3 : 2.0 / 3
        ZStack(alignment: .bottomTrailing) {
            if !theme.classicArtwork || artwork == nil {
                Rectangle().fill(theme.color(resource.id).opacity(0.48))
            }
            if let image = artwork {
                if theme.classicArtwork {
                    Image(uiImage: image).resizable()
                } else {
                    Image(uiImage: image).resizable().scaledToFit().padding(6)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            } else {
                Image(systemName: resource.icon).font(.headline)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            HandCount(count: count, compact: compact, resource: resource)
                .opacity(showCounts || forceCount ? 1 : 0)
        }
        .aspectRatio(cardRatio, contentMode: .fit)
        .frame(maxWidth: compact ? 32 : .infinity)
        .accessibilityLabel("\(accessibilityName) \(count)")
    }
}
