import SwiftUI

struct MatchView: View {
    let game: Game
    let store: GameStore
    let softEdges: Bool
    let landscape: Bool
    let expandedSidebar: Bool
    let compactPortrait: Bool
    let openMenu: () -> Void

    @Environment(\.gameTheme) var theme
    @AppStorage("OpenHexes.highlightLongestRoad") private var showRoad = false
    @AppStorage("OpenHexes.beginnerMode") var bankHelp = false
    @State var draft = TableDraft()
    @State var showingLog = false
    var actionBarHeight: CGFloat { compactControls ? 48 : 58 }
    var mobileTable: Bool { hasTableLayout && !expandedSidebar }
    private var inlineBuild: Bool { mobileTable && panel == .build }
    @Environment(\.accessibilityReduceMotion) var reduceMotion
    #if OPENHEXES_PREVIEWS
    @Environment(PreviewSession.self) private var preview: PreviewSession?
    @AppStorage("OpenHexes.recentLog") var recentLog = false
    private var hasTableLayout: Bool { preview != nil }
    var onTable: Bool { !landscape && hasTableLayout && panel == .discard }
    var inspectingCard: Bool { !landscape && hasTableLayout && panel == .development }
    #else
    var hasTableLayout: Bool { false }
    var onTable: Bool { false }
    var inspectingCard: Bool { false }
    #endif
    private var sheetSelection: Binding<Panel?> {
        Binding(get: { onTable || inlineBuild || panel == .trade || inspectingCard ? nil : panel }, set: {
            if !onTable && !inlineBuild && panel != .trade && !inspectingCard { panel = $0 }
        })
    }
    @State var selection: String?
    @State var panel: Panel?
    @State private var seatUnlocked: Int?
    @State private var robbery: RobberyTarget?
    @State private var resourceFocus: Terrain?
    @State var showingTurnActions = false
    @State var showingEvent = false
    @State var inspectedSeat: InspectedSeat?
    @State private var focusedCard = 0

    // Retain only a seat ID. Hiding a name and reconnecting both change the live player data.
    struct InspectedSeat: Identifiable { let id: Int? }

    enum Panel: String, Identifiable {
        case discard, build, trade, development, results
        var id: String { rawValue }
    }

    var compactControls: Bool { landscape && !expandedSidebar }
    var current: Game.Player? { game.players.first(where: { $0.id == game.promptedPlayer }) }
    var player: Game.Player? { game.players.first(where: { $0.id == game.seat }) }
    private var locked: Bool { game.hotseat && game.seat != seatUnlocked && game.phase != "gameOver" }
    private var waiting: Bool { store.snapshot.awaitingMove == true }
    var timed: Bool {
        game.hasDiscardCountdown || (game.phase != "gameOver" && (game.timerSeconds > 0 || game.heldMs != nil || game.deadline != nil))
    }
    private var boardSelection: String? {
        if !game.acting || game.paused || locked || store.snapshot.reconnecting || waiting { return nil }
        return game.placement(selected: selection)
    }

    var phaseLabel: String {
        if game.phase == "gameOver", let winner = game.winner {
            return store.t("{name} wins", ["name": playerName(winner)])
        }
        if store.snapshot.reconnecting && store.connectionDelayed { return store.t("Disconnected") }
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
        Group {
            if locked {
                VStack {
                    header
                    passSeat
                }.padding(12)
            } else {
                tableLayout
            }
        }
        .disabled(game.paused && !store.snapshot.reconnecting)
        .accessibilityHidden(game.paused && !store.snapshot.reconnecting)
        .overlay {
            if game.paused && !store.snapshot.reconnecting {
                pausedView
            }
        }
        .sheet(item: $inspectedSeat) { selection in
            PlayerDetailsSheet(game: game, store: store, seatID: selection.id, locked: locked)
        }
        .sheet(item: sheetSelection) { [resourceFocus] kind in
            NavigationStack {
                Group {
                    switch kind {
                    case .trade: EmptyView() // Always edited in the tray.
                    case .build:
                        BuildChoices(game: game, store: store) { key in
                            if !hasTableLayout { GameAudio.shared.play("click") }
                            panel = nil
                            selection = key
                        }
                    case .discard:
                        CardSelection(game: game, store: store, focus: resourceFocus) { resources in
                            if store.action("discard", ["res": resources]) { panel = nil }
                        }
                    case .development:
                        DevelopmentPanel(game: game, store: store, firstCard: focusedCard) { panel = nil }
                    case .results:
                        FinalStandings(game: game, store: store)
                    }
                }
                .disabled(waiting || store.snapshot.reconnecting)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    if timed && kind != .results {
                        ToolbarItem(placement: .topBarLeading) {
                            if game.hasDiscardCountdown {
                                DiscardCountdown(game: game, label: store.t("Discard timer"))
                            } else {
                                MatchCountdown(game: game, label: timerLabel, audible: false)
                            }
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
        }
        #if OPENHEXES_PREVIEWS
        .allowsHitTesting(!inspectingCard)
        .accessibilityHidden(inspectingCard)
        .overlayPreferenceValue(FrontCardBounds.self) { anchor in
            if inspectingCard {
                let stacks = game.developmentStacks
                if stacks.indices.contains(focusedCard) {
                    GeometryReader { bounds in
                        DevelopmentCardReader(game: game, store: store, card: stacks[focusedCard].card,
                                              origin: anchor.map { bounds[$0] },
                                              blocked: waiting || store.snapshot.reconnecting || game.paused) {
                            if inspectingCard { panel = nil }
                        }
                        .accessibilityAddTraits(.isModal)
                    }
                    .coordinateSpace(name: "card-reader")
                } else {
                    Color.clear.onAppear { panel = nil }
                }
            }
        }
        .modifier(ForegroundTurnCue(game: game, store: store))
        .onAppear {
            if !landscape && hasTableLayout && !locked && game.pendingDiscard > 0 { panel = .discard }
        }
        .onChange(of: panel) {
            if panel == nil && game.pendingDiscard == 0 { preview?.deal = PreviewDeal() }
        }
        .onChange(of: game.pendingDiscard) {
            if !landscape && game.pendingDiscard > 0 && hasTableLayout && !locked {
                preview?.deal = PreviewDeal()
                panel = .discard
            } else if game.pendingDiscard == 0 { preview?.deal = PreviewDeal() }
        }
        #endif
        .onChange(of: store.snapshot.reconnecting || game.paused) {
            if store.snapshot.reconnecting || game.paused {
                inspectedSeat = nil
                panel = nil
                selection = nil
                robbery = nil
            }
        }
        .onChange(of: game.phase) { _, phase in
            selection = nil
            if panel == .discard && phase != "discard" || (panel == .build || panel == .trade) && phase != "main" { panel = nil }
            if phase == "discard", game.pendingDiscard > 0 && !hasTableLayout { panel = nil }
            if phase != "robber" { robbery = nil }
            if panel == .development && game.current == game.seat && phase != "main" { panel = nil }
        }
        .onChange(of: game.pendingDiscard) {
            if game.pendingDiscard > 0 { inspectedSeat = nil }
            if game.pendingDiscard == 0 && panel == .discard { panel = nil }
        }
        .onChange(of: game.seat) {
            #if OPENHEXES_PREVIEWS
            preview?.deal = PreviewDeal()
            focusedCard = 0
            #endif
            inspectedSeat = nil
            draft = TableDraft()
            showingLog = false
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
            robbery = nil
            if panel == .trade || panel == .build { panel = nil }
        }
        .onChange(of: game.current) {
            if panel == .build || (game.current == game.seat && panel == .development) { panel = nil }
            selection = nil
            robbery = nil
        }
        .onChange(of: game.canBankTrade) { _, available in
            if !available && panel == .trade { panel = nil }
        }
        .onChange(of: game.trade?.id) {
            showingTurnActions = false
            if panel == .trade { panel = nil }
            draft = TableDraft()
        }
        .onChange(of: panel) {
            if panel != .trade { draft = TableDraft() }
        }
        .onChange(of: store.historyRequest) {
            if store.historyRequest > 0 && (!mobileTable || landscape) { showingLog = true }
        }
        .onChange(of: showingLog) {
            if !showingLog { store.historyRequest = 0 }
        }
        .onChange(of: game.winner, initial: true) { _, winner in
            if winner != nil && game.phase == "gameOver" {
                inspectedSeat = nil
                panel = .results
            }
            if winner == nil && panel == .results { panel = nil }
        }
    }

    func board(canvasHeight: CGFloat? = nil) -> some View {
        BoardSurface(game: game, flagPalette: store.catalog.flagPalette, fadedEdges: softEdges, cornerRadius: 0,
                     showRoad: showRoad, hasCorners: mobileTable, canvasHeight: canvasHeight, autoOrient: hasTableLayout,
                     selection: boardSelection, selectedTile: robbery?.tile, select: place, localize: { store.t($0) })
            .allowsHitTesting(robbery == nil)
            .accessibilityHidden(robbery != nil)
            .overlay {
                if robbery != nil {
                    Rectangle().fill(.black.opacity(0.13))
                        .onTapGesture { robbery = nil }
                        .accessibilityHidden(true)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            #if OPENHEXES_PREVIEWS
            .transformEnvironment(\.gameTheme) { $0.uprightBoard = hasTableLayout && !landscape }
            .allowsHitTesting(!onTable).accessibilityHidden(onTable)
            .overlay { if mobileTable { boardCorners } }
            .overlay {
                if onTable {
                    PreviewMarket(game: game, store: store, cards: tradeResources) { panel = nil }
                        .disabled(waiting || store.snapshot.reconnecting)
                        .transition(.opacity.combined(with: .scale(scale: 0.96, anchor: .bottom)))
                }
            }
            .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: onTable)
            #endif
    }

    #if OPENHEXES_PREVIEWS
    private var boardCorners: some View {
        Color.clear.allowsHitTesting(false)
            .overlay(alignment: .topLeading) {
                if !onTable { CornerBank(game: game, store: store).padding(6) }
            }
            .overlay(alignment: .topTrailing) {
                if !onTable {
                    HStack(spacing: 0) { roundEvent; matchMenu }
                        .buttonStyle(.plain)
                        .padding(3)
                }
            }
            .overlay(alignment: .bottomLeading) {
                if timed && !game.paused && !(onTable && panel == .discard) {
                    countdown
                        .dynamicTypeSize(...DynamicTypeSize.large)
                        .allowsHitTesting(false)
                        .padding(6)
                }
            }
            .overlay(alignment: .bottomTrailing) {
                CornerDice(game: game, store: store, obscured: onTable || inspectingCard || game.paused)
                    .padding(2)
                    .opacity(onTable ? 0 : 1)
                    .accessibilityHidden(onTable)
            }
    }

    #endif

    @ViewBuilder var roundEvent: some View {
        if let event = game.event {
            Button {
                if !hasTableLayout { GameAudio.shared.play("click") }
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
                    Button(store.t("Menu"), action: openMenu)
                }
            }
            .controlSize(.large)
            .multilineTextAlignment(.center)
            .padding()
        }
    }

    private var timerLabel: String { store.t(game.autoRoll ? "Auto-roll" : "Turn timer") }
    @ViewBuilder var countdown: some View {
        if game.hasDiscardCountdown {
            DiscardCountdown(game: game, label: store.t("Discard timer"))
        } else {
            MatchCountdown(game: game, label: timerLabel, audible: true)
        }
    }

    private var header: some View {
        HStack(spacing: 0) {
            if !locked {
                roundEvent
            }
            Spacer(minLength: game.event == nil ? 10 : 3)
            VStack(spacing: game.displayedDice == nil ? 0 : 3) {
                dice
                if timed { countdown }
            }
            .fixedSize()
            .frame(minHeight: timed && !compactControls && !compactPortrait ? 54 : 44)
            Spacer(minLength: 3)
            matchMenu
        }
        .buttonStyle(.plain)
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }

    private var dice: some View {
        DiceRollView(dice: game.displayedDice, rollCount: game.rollCount ?? 0,
                     label: store.t("Roll"), compact: compactControls || compactPortrait)
            .frame(height: game.displayedDice == nil ? 0 : nil)
    }

    private var matchMenu: some View {
        Button(action: openMenu) {
            let icon = Image(systemName: "line.3.horizontal")
                .font(.system(size: 17, weight: .bold))
                .frame(width: 36, height: 36)
            Group {
                if hasTableLayout {
                    icon.tableSurface()
                } else {
                    icon.foregroundStyle(theme.color("text"))
                }
            }
            .frame(width: 44, height: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(store.t("Menu"))
        .accessibilityIdentifier("match-menu")
    }

    private var passSeat: some View {
        VStack(spacing: 15) {
            Spacer()
            Image(systemName: "hand.raised.fill")
                .font(.system(size: 44, weight: .light))
            Text(player?.name ?? "").font(.title.bold()).pieceName(player?.color ?? "#30251b")
            Button {
                seatUnlocked = game.seat
                if !landscape && hasTableLayout && game.pendingDiscard > 0 {
                    panel = .discard
                } else if game.canBankTrade && !game.main && current?.kind == "human" { openTrade(bank: true) }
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
    var robberyPicker: RobberyPicker? {
        guard let target = robbery else { return nil }
        return RobberyPicker(target: target, store: store) { id in
            guard robbery == target, boardSelection == target.action, target.victims.contains(id) else { return }
            robbery = nil
            store.action(target.action, ["tile": target.tile, "victim": id])
        }
    }

    func seatSummary(_ player: Game.Player) -> String {
        var facts = [String]()
        if current?.id == player.id { facts.append(voiceOverTurn) }
        if player.connected == false { facts.append(store.t("Disconnected")) }
        if game.discarding.contains(player.id) { facts.append(store.t("Discarding")) }
        facts.append("\(store.t("Victory points")) \(player.points)")
        facts.append("\(store.t("Resource cards")) \(player.cards)")
        if let count = player.developmentCards { facts.append("\(store.t("Development cards")) \(count)") }
        if let count = player.knights { facts.append("\(store.t("Knights played")) \(count)") }
        if let count = player.roadLength { facts.append("\(store.t("Your own longest road")) \(count)") }
        if game.roadHolder == player.id { facts.append(store.t("Longest Road")) }
        if game.armyHolder == player.id { facts.append(store.t("Largest Army (+2)")) }
        return facts.joined(separator: ", ")
    }

    private var voiceOverTurn: String {
        let round = game.round > 0 ? "\(store.t("Round")) \(game.round), " : ""
        return round + (current?.name ?? "") + ", " + phaseLabel + ". "
    }

    func playerBanner(_ player: Game.Player, height: CGFloat) -> some View {
        PlayerBanner(flag: player.flag, palette: store.catalog.flagPalette, color: Color(hex: player.color), height: height)
    }

}

extension MatchView {
    var hand: some View {
        handCards.allowsHitTesting(robbery == nil)
            .accessibilityHidden(robbery != nil)
            .opacity(robbery == nil ? 1 : 0.78)
            #if OPENHEXES_PREVIEWS
            .modifier(BeginnerHand(game: game, store: store, landscape: landscape, blocked: robbery != nil))
            #endif
    }

    @ViewBuilder private var handCards: some View {
        if store.snapshot.spectating != true {
            #if OPENHEXES_PREVIEWS
            if let preview, !landscape {
                PreviewHand(style: preview.style, game: game, store: store,
                            raised: inspectingCard ? focusedCard : nil, onResource: { resource in
                    if handPayment != nil {
                        if offer == nil { draft.adjust(resource.id, paying: true, in: game) }
                    } else if game.pendingDiscard > 0 {
                        panel = .discard
                        preview.pick(resource, in: game)
                    } else {
                        openTrade(resource: resource)
                    }
                }, onDevelopment: { index in
                    focusedCard = index
                    panel = .development
                }, draft: onTable ? preview.deal : nil, payment: handPayment)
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
                let card = ResourceCard(resource: resource, count: game.hand[resource.id, default: 0],
                                        accessibilityName: store.t(resource.name), compact: compactControls)
                if trading && mobileTable && landscape {
                    landscapePayment(resource)
                } else if game.pendingDiscard > 0 || game.main || game.canBankTrade || game.trade != nil {
                    Button {
                        if game.pendingDiscard > 0 {
                            resourceFocus = resource
                            panel = .discard
                        } else { openTrade(resource: resource) }
                    } label: { card }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("hand-" + resource.id)
                } else {
                    card.accessibilityElement(children: .ignore)
                        .accessibilityLabel(store.t(resource.name))
                        .accessibilityValue(game.hand[resource.id, default: 0].formatted())
                        .accessibilityIdentifier("hand-" + resource.id)
                }
            }
            if !game.dev.isEmpty {
                developmentButton.allowsHitTesting(!trading).accessibilityHidden(trading)
            }
        }
        .disabled(waiting || store.snapshot.reconnecting)
    }

    var actionArea: some View {
        bottomActions
            .frame(maxWidth: .infinity)
            #if OPENHEXES_PREVIEWS
            // Only the local pair needs this space, including auto-rolls.
            // Leave the action area in place while a remote pair spins in its dock.
            .opacity(store.tossingOnWood ? 0 : 1)
            .accessibilityHidden(store.beforeToss != nil)
            .animation(nil, value: store.tossingOnWood)
            .animation(nil, value: game.phase == "roll")
            // Switch the button labels cleanly while the dock above slides.
            .animation(nil, value: trading)
            // Add the row without replacing the two anchors from the roll button.
            .transformAnchorPreference(key: PreviewDiceAnchors.self, value: .bounds) { anchors, row in
                anchors[.actions] = row
            }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("roll-area")
            #endif
    }

    @ViewBuilder private var bottomActions: some View {
        if store.connectionDelayed && store.snapshot.awaitingRoomReply {
            delayedConnection
        } else {
            // Keep the bar in place while a normal move is acknowledged.
            availableActions.disabled(store.snapshot.awaitingRoomReply)
        }
    }

    @ViewBuilder private var availableActions: some View {
        #if OPENHEXES_PREVIEWS
        if mobileTable && trading {
            tradeFooter
                .font(.system(size: compactControls ? 13 : 15, weight: .bold, design: theme.heading))
                .disabled(store.snapshot.awaitingRoomReply)
        } else if inlineBuild {
            HStack(spacing: 4) {
                Button { panel = nil } label: {
                    Image(systemName: "chevron.backward").font(.headline)
                        .frame(width: 40, height: actionBarHeight).contentShape(Rectangle())
                }
                .accessibilityLabel(store.t("Back"))
                .accessibilityIdentifier("build-back")
                buildStrip(height: actionBarHeight)
            }
        } else if onTable, let preview {
            PreviewDealBar(game: game, store: store, draft: preview.deal) { panel = nil }.frame(height: actionBarHeight)
        } else { matchActions }
        #else
        matchActions
        #endif
    }

    private var delayedConnection: some View {
        HStack(spacing: 6) {
            if store.snapshot.reconnecting {
                ProgressView()
                Text(store.t(store.snapshot.connectionStatus))
                    .font(.footnote.weight(.semibold))
                    .accessibilityIdentifier("reconnecting")
                Spacer(minLength: 0)
                Button(store.t("Leave")) { store.close() }.buttonStyle(.bordered).controlSize(.large)
            } else {
                ProgressView().controlSize(.regular)
                Text(store.t("Syncing game…")).font(.subheadline.weight(.semibold))
                    .accessibilityIdentifier("move-pending")
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: actionBarHeight)
    }

    private var matchActions: some View {
        HStack(spacing: 6) {
            if let vote = game.vote, vote.voters.contains(game.seat), store.snapshot.spectating != true {
                Button { inspectedSeat = InspectedSeat(id: vote.seat) } label: {
                    Image(systemName: "hand.raised.fill")
                        .frame(width: compactControls ? 24 : 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(store.t("Vote"))
                .accessibilityIdentifier("match-vote")
            }
            if robbery != nil {
                Button { robbery = nil } label: {
                    Image(systemName: "chevron.backward").frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .accessibilityLabel(store.t("Back"))
                .accessibilityIdentifier("rob-back")
                Label(store.t("Pick who to rob."), systemImage: "hand.tap")
                    .font(.subheadline.weight(.semibold))
                    .lineLimit(2).minimumScaleFactor(0.8)
                    .frame(maxWidth: .infinity)
                    .accessibilityIdentifier("rob-prompt")
            } else if game.trade != nil && game.phase == "main" && store.snapshot.spectating != true {
                Button(store.t("Trade offer")) { showingTurnActions = false }
                    .buttonStyle(TableButton(finish: .rust))
                    .accessibilityIdentifier("trade-review")
            } else {
                controls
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
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .tableSurface(.rust)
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
                    if hasTableLayout {
                        WoodenDice(side: compactControls ? 32 : 43)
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
                .background {
                    if panel == nil && !showingEvent && inspectedSeat == nil { ShakeRollTrigger(store: store, game: game) }
                }
                #if OPENHEXES_PREVIEWS
                .overlay(alignment: .leading) {
                    if hasTableLayout && store.beforeToss == nil {
                        GeometryReader { area in
                            TurnPrompt(store: store)
                                .frame(width: max(0, area.size.width / 2 - 58), height: area.size.height, alignment: .leading)
                        }
                        .allowsHitTesting(false)
                    }
                }
                #endif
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
                    turnTools
                }
            } else if game.canBankTrade {
                HStack {
                    Button { openTrade(bank: true) } label: {
                        Label(store.t("Trade"), systemImage: "arrow.left.arrow.right").frame(minHeight: 44)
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

    func playerName(_ id: Int) -> String {
        game.players.first(where: { $0.id == id })?.name ?? store.t("Player")
    }

    private func tradeResources(_ cards: [String: Int]) -> String {
        if !cards.values.contains(where: { $0 > 0 }) { return store.t("Open to offers") }
        return Terrain.resources.compactMap { resource in
            let count = cards[resource.id, default: 0]
            return count > 0 ? "\(count) \(store.t(resource.name))" : nil
        }.joined(separator: ", ")
    }

    private var developmentButton: some View {
        Button {
            if !hasTableLayout { GameAudio.shared.play("click") }
            panel = .development
        } label: {
            DevelopmentArt(face: "back")
                .aspectRatio(2.0 / 3, contentMode: .fit)
                .overlay(alignment: .bottomTrailing) {
                    HandCount(count: game.dev.count, compact: compactControls)
                }
                .frame(maxWidth: compactControls ? 44 : .infinity)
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
        guard robbery == nil, let key = boardSelection else { return }
        switch key {
        case "placeSettlement":
            store.action("placeSettlement", ["vid": id])
        case "placeRoad", "placeShip":
            store.action(key, ["eid": id])
        case "moveRobber", "movePirate":
            let victims = store.victims(id, pirate: key == "movePirate")
            if victims.count > 1 {
                robbery = RobberyTarget(action: key, tile: id, victims: victims)
            } else if let victim = victims.first {
                store.action(key, ["tile": id, "victim": victim])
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

private struct FinalStandings: View {
    let game: Game
    let store: GameStore
    @Environment(\.gameTheme) var theme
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
