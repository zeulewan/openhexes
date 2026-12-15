import SwiftUI

struct MatchView: View {
    let game: Game
    let store: GameStore
    let softEdges: Bool
    let landscape: Bool
    let compactPortrait: Bool
    let openSettings: () -> Void
    let openCosts: () -> Void

    @Environment(\.gameTheme) private var theme
    @ScaledMetric(relativeTo: .caption) private var actionBarHeight: CGFloat = 58
    @State private var selection: String?
    @State private var panel: Panel?
    @State private var seatUnlocked: Int?
    @State private var robberTile: Int?
    @State private var victims: [Int] = []
    @State private var showingTurnActions = false

    private enum Panel: String, Identifiable {
        case discard, trade, development, history, seats, results
        var id: String { rawValue }
    }

    private var current: Game.Player? { game.players.first(where: { $0.id == game.current }) }
    private var player: Game.Player? { game.players.first(where: { $0.id == game.seat }) }
    private var locked: Bool { game.hotseat && game.seat != seatUnlocked && game.phase != "gameOver" }
    private var boardSelection: String? {
        if !game.acting || locked || store.snapshot.reconnecting { return nil }
        switch game.phase {
        case "setup": return game.choices["placeSettlement"] != nil ? "placeSettlement" : "placeRoad"
        case "robber": return "moveRobber"
        case "roadBuilding": return "road"
        case "main": return selection
        default: return nil
        }
    }

    private var phaseLabel: String {
        if game.phase == "gameOver", let winner = game.winner {
            return store.t("{name} wins", ["name": playerName(winner)])
        }
        if store.snapshot.reconnecting { return store.t("Disconnected") }
        if game.main, let selection { return buildPrompt(selection) }
        if let trade = game.trade, trade.to.contains(game.seat), trade.response(from: game.seat) == nil {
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
        VStack(spacing: landscape || compactPortrait ? 6 : 10) {
            header.padding(.horizontal, 12)
            if locked {
                passSeat.padding(.horizontal, 12)
            } else if landscape {
                HStack(spacing: 10) {
                    boardWithBank
                    VStack(spacing: 6) {
                        seats
                        Spacer(minLength: 2)
                        hand
                        bottomActions
                    }
                    .frame(width: 218)
                }
                .padding(.horizontal, 12)
            } else {
                seats.padding(.horizontal, 12)
                boardWithBank
                hand
                    .frame(maxHeight: compactPortrait ? (game.players.count > 4 ? 68 : 82) : nil)
                    .padding(.horizontal, 12)
                bottomActions.padding(.horizontal, 12)
            }
        }
        .padding(.bottom, 4)
        .sheet(item: $panel) { kind in
            NavigationStack {
                Group {
                    switch kind {
                    case .trade:
                        TradePanel(game: game, store: store) { panel = nil }
                    case .discard:
                        CardSelection(game: game, store: store, count: game.pendingDiscard) { resources in
                            if store.action("discard", ["res": resources]) { panel = nil }
                        }
                    case .development:
                        DevelopmentPanel(game: game, store: store) { panel = nil }
                    case .history:
                        List(Array(game.history.reversed().enumerated()), id: \.offset) { _, entry in Text(entry) }
                            .navigationTitle(store.t("Game log"))
                    case .results:
                        FinalStandings(game: game, store: store)
                    case .seats:
                        List {
                            ForEach(game.players) { player in
                                playerDetails(player)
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
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button(kind == .results ? store.t("View board") : store.t("Close")) { panel = nil }
                    }
                }
            }
        }
        .confirmationDialog(store.t("Pick who to rob."), isPresented: Binding(
            get: { robberTile != nil }, set: { if !$0 { robberTile = nil } }
        )) {
            ForEach(victims, id: \.self) { id in
                Button(game.players.first(where: { $0.id == id })?.name ?? "?") {
                    if let tile = robberTile { store.action("moveRobber", ["tile": tile, "victim": id]) }
                    robberTile = nil
                }
            }
        }
        .onChange(of: store.snapshot.reconnecting) {
            if store.snapshot.reconnecting {
                panel = nil
                selection = nil
                robberTile = nil
            }
        }
        .onChange(of: game.phase) { _, phase in
            selection = nil
            if panel == .discard && phase != "discard" { panel = nil }
            if phase != "robber" { robberTile = nil }
            if panel == .development && !game.acting { panel = nil }
        }
        .onChange(of: game.seat) {
            seatUnlocked = nil
            selection = nil
            panel = nil
            showingTurnActions = false
        }
        .onChange(of: game.current) {
            if panel == .development { panel = nil }
            selection = nil
            robberTile = nil
        }
        .onChange(of: game.main) { _, main in
            if !main && panel == .trade { panel = nil }
        }
        .onChange(of: game.trade?.id) { _, id in
            showingTurnActions = false
            if id != nil && panel == .trade { panel = nil }
        }
        .onChange(of: game.winner, initial: true) { _, winner in
            if winner != nil && game.phase == "gameOver" { panel = .results }
            if winner == nil && panel == .results { panel = nil }
        }
    }

    private var board: some View {
        BoardSurface(game: game, fadedEdges: softEdges, cornerRadius: landscape ? 22 : 0,
                     selection: boardSelection, select: place, localize: { store.t($0) })
            .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var boardWithBank: some View {
        VStack(spacing: 6) {
            bank.padding(.horizontal, landscape ? 0 : 12)
            board
        }
    }

    private var bank: some View {
        HStack(spacing: 12) {
            ForEach(Terrain.resources) { resource in
                let count = game.bank[resource.id, default: 0]
                let quantity = store.snapshot.role == "client" && count >= 2 ? "2+" : count.formatted()
                HStack(spacing: 3) {
                    if let art = ThemeArt.resource(resource, theme: theme) {
                        Image(uiImage: art).resizable().scaledToFit().frame(width: 15, height: 14)
                    }
                    Text(quantity)
                }
                .accessibilityLabel("\(store.t(resource.name)) \(quantity)")
            }
        }
        .font(.caption2.monospacedDigit().weight(.semibold))
        .foregroundStyle(theme.color("text"))
        .frame(maxWidth: .infinity, minHeight: 23)
        .background(theme.color("panel"), in: RoundedRectangle(cornerRadius: 6))
        .accessibilityElement(children: .contain)
        .accessibilityLabel(store.t("Bank"))
        .accessibilityIdentifier("match-bank")
    }

    private var header: some View {
        HStack(spacing: 5) {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text(current?.name ?? "openhexes")
                        .font(.system(landscape ? .headline : .title2, design: theme.heading).weight(.black))
                        .lineLimit(1)
                    DiceRollView(dice: game.dice, rollCount: game.rollCount ?? 0,
                                 label: store.t("Roll"), compact: landscape)
                }
                Text((game.round > 0 ? "\(store.t("Round")) \(game.round) · " : "") + phaseLabel)
                    .lineLimit(2).minimumScaleFactor(0.85)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(theme.color("muted"))
                    .accessibilityIdentifier("match-phase")
            }
            Spacer(minLength: 3)
            if let due = game.deadline {
                TimelineView(.periodic(from: .now, by: 1)) { timeline in
                    let seconds = max(0, Int(ceil(due / 1000 - timeline.date.timeIntervalSince1970)))
                    Text("\(seconds)s").monospacedDigit().font(.callout.weight(.bold))
                        .foregroundStyle(seconds <= 10 ? .red : .secondary)
                }
            }
            Button(action: openCosts) {
                Image(systemName: "lightbulb").frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel(store.t("Building Costs"))
            .accessibilityIdentifier("match-costs")
            Button {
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
        .padding(.horizontal, 3)
    }

    private var passSeat: some View {
        VStack(spacing: 15) {
            Spacer()
            Image(systemName: "hand.raised.fill")
                .font(.system(size: 44, weight: .light))
            Text(player?.name ?? "").font(.title.bold())
            Button {
                seatUnlocked = game.seat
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

    private var seats: some View {
        Button {
            panel = .seats
        } label: {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 4),
                                            count: min(max(1, game.players.count), landscape ? 3 : 4)), spacing: 4) {
                ForEach(game.players) { player in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 4) {
                            playerBanner(player, height: 12)
                            Text(player.name).font(.caption2.weight(.semibold)).lineLimit(1)
                                .minimumScaleFactor(0.85)
                            if player.connected == false {
                                Image(systemName: "wifi.slash")
                                    .font(.caption2)
                                    .accessibilityLabel(store.t("Disconnected"))
                            }
                        }
                        HStack(spacing: 5) {
                            playerBadge("Victory points", count: player.points, victory: true)
                            playerBadge("Resource cards", count: player.cards, victory: false)
                        }
                    }
                    .frame(maxWidth: .infinity, minHeight: 32, alignment: .leading)
                    .padding(.horizontal, landscape ? 3 : 6)
                    .padding(.vertical, 6)
                    .background(theme.color(player.id == game.current ? "raised" : "panel"),
                                in: RoundedRectangle(cornerRadius: 9))
                    .overlay {
                        let active = player.id == game.current
                        RoundedRectangle(cornerRadius: 9)
                            .strokeBorder(active ? theme.color("accent") : theme.color("border").opacity(0.65),
                                          lineWidth: active ? 2 : 1)
                    }
                    .opacity(player.retired ? 0.46 : 1)
                }
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(store.t("Players"))
        .accessibilityValue(game.players.map { player in
            "\(player.name), \(store.t("Victory points")) \(player.points), \(store.t("Resource cards")) \(player.cards)"
        }.joined(separator: ". "))
        .accessibilityIdentifier("match-players")
    }

    private func playerDetails(_ player: Game.Player) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                playerBanner(player, height: 17)
                Text(player.name)
                    .font(.subheadline.weight(.semibold))
                    .accessibilityAddTraits(.isHeader)
                if player.connected == false {
                    Label(store.t("Disconnected"), systemImage: "wifi.slash").font(.caption)
                }
            }
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 118), alignment: .leading)],
                      alignment: .leading, spacing: 6) {
                playerStat("Victory points", count: player.points, icon: "star.fill")
                playerStat("Resource cards", count: player.cards, icon: "rectangle.portrait.on.rectangle.portrait.fill")
                if let count = player.developmentCards {
                    playerStat("Development cards", count: count, icon: "rectangle.portrait.on.rectangle.portrait.angled")
                }
                if let count = player.knights {
                    playerStat("Knights played", count: count, icon: "shield.fill")
                }
                if let length = player.roadLength {
                    playerStat("Your own longest road", count: length, icon: "road.lanes")
                }
            }
            .font(.caption)
        }
        .padding(.vertical, 4)
    }

    private func playerBanner(_ player: Game.Player, height: CGFloat) -> some View {
        PlayerBanner(flag: player.flag, palette: store.catalog.flagPalette, color: Color(hex: player.color), height: height)
    }

    private func playerBadge(_ label: String, count: Int, victory: Bool) -> some View {
        ZStack {
            if victory {
                Image(systemName: "star.fill")
                    .font(.system(size: 24))
                    .foregroundStyle(theme.color("accent"))
            } else {
                RoundedRectangle(cornerRadius: 2).fill(theme.color("muted"))
                    .frame(width: 15, height: 16)
                    .rotationEffect(.degrees(-14))
                    .offset(x: -2.5, y: -1.5)
                RoundedRectangle(cornerRadius: 2).fill(theme.color("token"))
                    .overlay(RoundedRectangle(cornerRadius: 2).strokeBorder(theme.color("muted"), lineWidth: 1))
                    .frame(width: 16, height: 18)
                    .offset(x: 2, y: 1)
            }
            Text(count.formatted())
                .font(.system(size: 9, weight: .heavy, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(theme.color(victory ? "accentInk" : "tokenInk"))
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .frame(width: victory ? 12 : 13)
                .offset(x: victory ? 0 : 2, y: 1)
        }
        .frame(width: 25, height: 24)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(store.t(label))
        .accessibilityValue(count.formatted())
    }

    private func playerStat(_ label: String, count: Int, icon: String) -> some View {
        HStack(spacing: 3) {
            Image(systemName: icon)
                .foregroundStyle(icon == "star.fill" ? theme.color("accent") : theme.color("muted"))
            Text(count.formatted()).monospacedDigit().fontWeight(.semibold)
                .fixedSize(horizontal: true, vertical: false)
            Text(store.t(label))
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(store.t(label))
        .accessibilityValue(count.formatted())
    }

    private var hand: some View {
        HStack(spacing: 5) {
            ForEach(Terrain.resources) { resource in
                ResourceCard(resource: resource, count: game.hand[resource.id, default: 0],
                             accessibilityName: store.t(resource.name), compact: landscape)
            }
        }
    }

    private var bottomActions: some View {
        HStack(spacing: 6) {
            if store.snapshot.reconnecting {
                ProgressView()
                Text(store.t("No connection to the host: reconnecting..."))
                    .font(.footnote.weight(.semibold))
                    .accessibilityIdentifier("reconnecting")
                Spacer(minLength: 0)
                Button(store.t("Leave")) { store.close() }.buttonStyle(.bordered).controlSize(.large)
            } else if game.vote?.voters.contains(game.seat) == true {
                Button { panel = .seats } label: {
                    Image(systemName: "hand.raised.fill")
                        .frame(width: landscape ? 24 : 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(store.t("Vote"))
            }
            if !store.snapshot.reconnecting {
                if let trade = game.trade, game.phase != "gameOver", !showingTurnActions || !game.main {
                    tradeOffer(trade)
                } else {
                    controls
                }
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: actionBarHeight)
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
                                .frame(minHeight: landscape ? 26 : 36)
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(theme.color("action"))
                    }
                    Button {
                        store.close()
                    } label: {
                        Text(store.t("Leave")).frame(minHeight: landscape ? 26 : 36)
                    }
                    .buttonStyle(.bordered)
                }
            } else if game.pendingDiscard > 0 {
                Button {
                    panel = .discard
                } label: {
                    Label("\(store.t("Discard")) \(game.pendingDiscard)", systemImage: "trash")
                        .foregroundStyle(theme.color("actionInk"))
                        .frame(maxWidth: .infinity, minHeight: landscape ? 28 : 44)
                }
                .buttonStyle(.borderedProminent)
                .tint(theme.color("action"))
                .accessibilityIdentifier("open-discard")
            } else if game.acting, game.phase == "roll" {
                HStack {
                    if !game.playable.isEmpty { developmentButton }
                    Button {
                        store.action("roll")
                    } label: {
                        Label(store.t("Roll dice"), systemImage: "dice.fill")
                            .foregroundStyle(theme.color("actionInk"))
                            .frame(maxWidth: .infinity, minHeight: landscape ? 24 : 34)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(theme.color("action"))
                    .accessibilityIdentifier("roll-dice")
                }
            } else if game.main {
                if selection != nil {
                    HStack {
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
            } else if game.acting, game.phase == "roadBuilding" {
                Button(store.t("Finish placing roads")) { store.action("endRoadBuilding") }.buttonStyle(.bordered)
            }
        }
        .font(landscape ? .caption.weight(.semibold) : .subheadline.weight(.semibold))
        .controlSize(landscape ? .small : .regular)
    }

    private var turnTools: some View {
        HStack(spacing: 4) {
            Menu {
                build("road", "Road", "road.lanes")
                build("settlement", "Settlement", "house.fill")
                build("city", "City", "building.2.fill")
            } label: {
                turnTool("Build", icon: "hammer.fill")
            }
            .accessibilityLabel(store.t("Build"))
            .accessibilityIdentifier("turn-build")
            Button {
                store.action("buyDev")
            } label: {
                turnTool("Buy a card", icon: "plus.rectangle")
            }
            .disabled(!game.canBuy)
            .accessibilityLabel(store.t("Buy a card"))
            .accessibilityIdentifier("turn-buy")
            Button {
                if game.trade != nil { showingTurnActions = false } else { panel = .trade }
            } label: {
                turnTool(game.trade == nil ? "Trade" : "Trade offer", icon: "arrow.left.arrow.right")
            }
            .accessibilityLabel(store.t(game.trade == nil ? "Trade" : "Trade offer"))
            .accessibilityIdentifier("turn-trade")
            if !game.dev.isEmpty { developmentButton }
        }
        .buttonStyle(.plain)
    }

    private func turnTool(_ title: String, icon: String) -> some View {
        VStack(spacing: 3) {
            Image(systemName: icon).font(.subheadline.weight(.semibold))
            if !landscape {
                Text(store.t(title)).font(.caption2.weight(.semibold))
                    .lineLimit(1).minimumScaleFactor(0.70)
            }
        }
        .frame(minWidth: landscape ? 24 : 44, maxWidth: landscape ? 24 : .infinity, minHeight: 44)
        .contentShape(Rectangle())
    }

    private func tradeOffer(_ trade: Game.Trade) -> some View {
        let summary = store.t("{name} gives {give} and asks for {get}", [
            "name": playerName(trade.from), "give": tradeResources(trade.give), "get": tradeResources(trade.get)
        ])
        return HStack(spacing: 4) {
            VStack(alignment: .leading, spacing: 3) {
                Text(playerName(trade.from)).font(.caption.weight(.semibold)).lineLimit(1)
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 4) {
                        tradeIcons(trade.give)
                        Image(systemName: "arrow.right")
                        tradeIcons(trade.get)
                    }
                    VStack(alignment: .leading, spacing: 1) {
                        HStack(spacing: 4) {
                            Image(systemName: "arrow.up.right")
                            tradeIcons(trade.give)
                        }
                        HStack(spacing: 4) {
                            Image(systemName: "arrow.down.left")
                            tradeIcons(trade.get)
                        }
                    }
                }
                .font(.caption2.monospacedDigit().weight(.semibold))
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(summary)
            .accessibilityIdentifier("trade-offer-summary")

            if trade.from == game.seat {
                if game.main {
                    Button {
                        showingTurnActions = true
                    } label: {
                        offerIcon("hammer")
                    }
                    .accessibilityLabel(store.t("Turn actions"))
                    .accessibilityIdentifier("trade-turn-actions")
                }
                Button {
                    store.action("cancelTrade")
                } label: {
                    offerIcon("xmark")
                }
                .accessibilityLabel(store.t("Cancel offer"))
                .accessibilityIdentifier("trade-cancel")

                let accepted = trade.to.filter { trade.response(from: $0) == .accept }
                if accepted.count == 1, let player = accepted.first {
                    Button {
                        store.action("confirmTrade", ["with": player])
                    } label: {
                        offerIcon("checkmark", prominent: true)
                    }
                    .accessibilityLabel(store.t("Trade with {name}", ["name": playerName(player)]))
                    .accessibilityIdentifier("trade-confirm")
                } else if !accepted.isEmpty {
                    Menu {
                        ForEach(accepted, id: \.self) { id in
                            Button(playerName(id)) { store.action("confirmTrade", ["with": id]) }
                        }
                    } label: {
                        offerIcon("checkmark", prominent: true)
                    }
                    .accessibilityLabel(store.t("Trade"))
                    .accessibilityIdentifier("trade-confirm")
                }
            } else if let response = trade.response(from: game.seat) {
                Image(systemName: response == .accept ? "checkmark.circle.fill" : "xmark.circle")
                    .foregroundStyle(theme.color("accent"))
                    .accessibilityLabel(store.t(response == .accept ? "Offer accepted" : "Offer declined"))
            } else {
                Button {
                    store.action("respondTrade", ["accept": false, "tradeId": trade.id])
                } label: {
                    offerIcon("xmark")
                }
                .accessibilityLabel(store.t("Decline"))
                .accessibilityIdentifier("trade-decline")
                Button {
                    store.action("respondTrade", ["accept": true, "tradeId": trade.id])
                } label: {
                    offerIcon("checkmark", prominent: true)
                }
                .disabled(!trade.get.allSatisfy { game.hand[$0.key, default: 0] >= $0.value })
                .accessibilityLabel(store.t("Accept"))
                .accessibilityIdentifier("trade-accept")
            }
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 8)
        .padding(.vertical, 3)
        .background(theme.color("panel"), in: RoundedRectangle(cornerRadius: 8))
    }

    private func offerIcon(_ symbol: String, prominent: Bool = false) -> some View {
        Image(systemName: symbol)
            .font(.caption.weight(.bold))
            .foregroundStyle(theme.color(prominent ? "accentInk" : "text"))
            .frame(width: landscape ? 22 : 34, height: 32)
            .background(theme.color(prominent ? "accent" : "raised"), in: RoundedRectangle(cornerRadius: 6))
            .frame(width: landscape ? 24 : 44, height: 44)
            .contentShape(Rectangle())
    }

    private func tradeIcons(_ cards: [String: Int]) -> some View {
        HStack(spacing: 4) {
            ForEach(Terrain.resources.filter { cards[$0.id, default: 0] > 0 }) { resource in
                HStack(spacing: 2) {
                    if let art = ThemeArt.resource(resource, theme: theme) {
                        Image(uiImage: art).resizable().scaledToFit().frame(width: 13, height: 12)
                    } else {
                        Image(systemName: resource.icon)
                    }
                    Text(cards[resource.id, default: 0].formatted())
                }
                .fixedSize()
            }
        }
    }

    private func playerName(_ id: Int) -> String {
        game.players.first(where: { $0.id == id })?.name ?? store.t("Player")
    }

    private func tradeResources(_ cards: [String: Int]) -> String {
        Terrain.resources.compactMap { resource in
            let count = cards[resource.id, default: 0]
            return count > 0 ? "\(count) \(store.t(resource.name))" : nil
        }.joined(separator: ", ")
    }

    private var endTurn: some View {
        Button {
            store.action("endTurn")
        } label: {
            Label(store.t("End turn"), systemImage: "arrow.right")
                .foregroundStyle(theme.color("actionInk"))
                .lineLimit(1).minimumScaleFactor(0.75)
                .frame(minHeight: landscape ? 24 : 34)
        }
        .buttonStyle(.borderedProminent)
        .tint(theme.color("action"))
        .accessibilityIdentifier("end-turn")
    }

    private var developmentButton: some View {
        Button { panel = .development } label: { Image(systemName: "rectangle.portrait.on.rectangle.portrait.angled").frame(width: landscape ? 24 : 44, height: 44) }
            .accessibilityLabel(store.t("Development cards"))
    }

    private func build(_ key: String, _ name: String, _ icon: String) -> some View {
        Button {
            selection = key
        } label: {
            Label(store.t(name), systemImage: icon)
        }.disabled(game.choices[key, default: []].isEmpty)
    }

    private func buildPrompt(_ selection: String) -> String {
        switch selection {
        case "road": store.t("Place a road")
        case "city": store.t("Choose a settlement to upgrade")
        default: store.t("Place a settlement")
        }
    }

    private func place(_ id: Int) {
        switch boardSelection {
        case "placeSettlement":
            store.action("placeSettlement", ["vid": id])
        case "placeRoad":
            store.action("placeRoad", ["eid": id])
        case "moveRobber":
            victims = store.victims(id)
            if victims.count > 1 { robberTile = id } else { store.action("moveRobber", ["tile": id]) }
        case let key?:
            if store.action("build", ["what": key, "at": id]) { selection = nil }
        default:
            break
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
                        Label(store.t("{name} wins!", ["name": winner.name]), systemImage: "trophy.fill")
                            .font(.system(.title2, design: theme.heading).weight(.bold))
                            .foregroundStyle(theme.color("accent"))
                            .accessibilityAddTraits(.isHeader)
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
    @Environment(\.gameTheme) private var theme
    let resource: Terrain
    let count: Int
    let accessibilityName: String
    let compact: Bool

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
            Text(count.formatted())
                .font(.caption2.monospacedDigit().weight(.black))
                .foregroundStyle(theme.color("tokenInk"))
                .lineLimit(1)
                .minimumScaleFactor(0.75)
                .padding(.horizontal, compact ? 3 : 5).padding(.vertical, 2)
                .background(theme.color("token"), in: RoundedRectangle(cornerRadius: 4))
                .padding(3)
        }
        .aspectRatio(cardRatio, contentMode: .fit)
        .frame(maxWidth: compact ? 32 : .infinity)
        .accessibilityLabel("\(accessibilityName) \(count)")
    }
}

private struct CardSelection: View {
    @Environment(\.gameTheme) private var theme
    let game: Game
    let store: GameStore
    let count: Int
    let done: ([String: Int]) -> Void
    @State private var cards: [String: Int] = [:]
    private var total: Int { cards.values.reduce(0, +) }

    var body: some View {
        Form {
            Section("\(total) / \(count)") {
                ForEach(Terrain.resources) { resource in
                    let selected = cards[resource.id, default: 0]
                    let capacity = min(game.hand[resource.id, default: 0], selected + max(count - total, 0))
                    Stepper(value: Binding(get: { cards[resource.id, default: 0] }, set: { cards[resource.id] = $0 }),
                            in: 0...capacity) {
                        Label("\(store.t(resource.name)) · \(selected)", systemImage: resource.icon)
                    }
                }
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            Button {
                done(cards)
            } label: {
                Text(store.t("Discard"))
                    .foregroundStyle(theme.color("actionInk"))
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
            .tint(theme.color("action"))
            .disabled(total != count)
            .accessibilityIdentifier("confirm-discard")
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(theme.color("panel"))
        }
        .navigationTitle(store.t("Discard"))
    }
}

private struct DevelopmentPanel: View {
    let game: Game
    let store: GameStore
    let done: () -> Void
    @State private var selected: String?
    @State private var first = Terrain.wood
    @State private var second = Terrain.brick

    var body: some View {
        Form {
            ForEach(Array(game.dev.enumerated()), id: \.offset) { _, card in
                Button(card.name) {
                    if card.type == "monopoly" || card.type == "yearOfPlenty" { selected = card.type } else if store.action("playDev", ["card": card.type]) { done() }
                }
                .disabled(!game.playable.contains(card.type))
                if let reason = card.unavailable {
                    Text(reason).font(.footnote).foregroundStyle(.secondary)
                }
            }
            if let selected {
                resourcePicker(store.t("Resource"), choice: $first)
                if selected == "yearOfPlenty" { resourcePicker(store.t("Second resource"), choice: $second) }
                Button(store.t("Play")) {
                    let values: Any = selected == "yearOfPlenty" ? [first.id, second.id] : first.id
                    if store.action("playDev", ["card": selected, "res": values]) { done() }
                }
                .disabled(!game.playable.contains(selected) || (selected == "yearOfPlenty" && !canCollect))
                if selected == "yearOfPlenty", !canCollect {
                    Text(store.t("The bank doesn't have enough.")).font(.footnote).foregroundStyle(.secondary)
                }
            }
        }
        .navigationTitle(store.t("Development cards"))
    }

    private var canCollect: Bool {
        let required = first == second ? 2 : 1
        return game.bank[first.id, default: 0] >= required && game.bank[second.id, default: 0] > 0
    }

    private func resourcePicker(_ title: String, choice: Binding<Terrain>) -> some View {
        Picker(title, selection: choice) {
            ForEach(Terrain.resources) { Text(store.t($0.name)).tag($0) }
        }
    }
}

private struct TradePanel: View {
    let game: Game
    let store: GameStore
    let done: () -> Void
    @State private var give = Terrain.wood
    @State private var get = Terrain.brick
    @State private var offered: [String: Int] = [:]
    @State private var requested: [String: Int] = [:]

    var body: some View {
        Form {
            Section {
                Picker(store.t("You give"), selection: $give) {
                    ForEach(Terrain.resources) { resource in
                        Text("\(game.ratios[resource.id, default: 4]) × \(store.t(resource.name))").tag(resource)
                    }
                }
                Picker(store.t("You get"), selection: $get) {
                    ForEach(Terrain.resources) { Text(store.t($0.name)).tag($0) }
                }
                Button(store.t("Trade")) { act("bankTrade", ["give": give.id, "get": get.id]) }
                    .disabled(bankTradeError != nil)
            } header: {
                Text(store.t("Bank"))
            } footer: {
                if let bankTradeError { Text(bankTradeError) }
            }
            Section(store.t("Offer a trade")) {
                DisclosureGroup(store.t("You give")) {
                    counters($offered, offered, limit: game.hand)
                }
                DisclosureGroup(store.t("You get")) {
                    counters($requested, requested, limit: nil)
                }
                Button(store.t("Offer")) { act("proposeTrade", ["give": offered, "get": requested]) }
                    .disabled(offered.values.reduce(0, +) == 0 || requested.values.reduce(0, +) == 0 ||
                        Terrain.resources.contains { offered[$0.id, default: 0] > 0 && requested[$0.id, default: 0] > 0 })
            }
        }
        .navigationTitle(store.t("Trade"))
    }

    private var bankTradeError: String? {
        if give == get { return store.t("You can't give and ask for the same resource.") }
        let required = game.ratios[give.id, default: 4]
        if game.hand[give.id, default: 0] < required {
            return store.t("You have {have} {resource}. The bank requires {need}.", [
                "have": game.hand[give.id, default: 0], "resource": store.t(give.name), "need": required
            ])
        }
        if game.bank[get.id, default: 0] < 1 { return store.t("The bank doesn't have that resource.") }
        return nil
    }

    private func counters(_ binding: Binding<[String: Int]>, _ values: [String: Int], limit: [String: Int]?) -> some View {
        ForEach(Terrain.resources) { resource in
            Stepper("\(store.t(resource.name)) · \(values[resource.id, default: 0])",
                    value: Binding(get: { binding.wrappedValue[resource.id, default: 0] },
                                   set: { binding.wrappedValue[resource.id] = $0 }), in: 0...(limit.map { $0[resource.id, default: 0] } ?? 19))
        }
    }

    private func act(_ type: String, _ values: [String: Any] = [:]) {
        if store.action(type, values) { done() }
    }
}
