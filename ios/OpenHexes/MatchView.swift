import SwiftUI

struct MatchView: View {
    let game: Game
    let store: GameStore
    let softEdges: Bool
    let landscape: Bool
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
        case discard, trade, development, history, seats
        var id: String { rawValue }
    }

    private var current: Game.Player? { game.players.first(where: { $0.id == game.current }) }
    private var player: Game.Player? { game.players.first(where: { $0.id == game.seat }) }
    private var locked: Bool { game.hotseat && game.seat != seatUnlocked && game.phase != "gameOver" }
    private var boardSelection: String? {
        if !game.acting || locked { return nil }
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
            return store.t("Gana {name}", ["name": playerName(winner)])
        }
        if game.main, let selection { return buildPrompt(selection) }
        if let trade = game.trade, trade.to.contains(game.seat), trade.response(from: game.seat) == nil {
            return store.t("Oferta de intercambio")
        }
        let titles = [
            "setup": boardSelection == "placeRoad" ? "Coloca un camino" : "Coloca un poblado",
            "roll": "Tirar dados", "main": "Construir y comerciar", "discard": "Descartar",
            "robber": "Mover el ladrón", "roadBuilding": "Caminos gratis", "gameOver": "Fin de la partida"
        ]
        return store.t(titles[game.phase] ?? game.phase)
    }

    var body: some View {
        VStack(spacing: landscape ? 6 : 10) {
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
                hand.padding(.horizontal, 12)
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
                        List(Array(game.history.enumerated()), id: \.offset) { _, entry in Text(entry) }
                            .navigationTitle(store.t("Registro de partida"))
                    case .seats:
                        List {
                            ForEach(game.players) { player in
                                playerDetails(player)
                            }
                            if let vote = game.vote, vote.voters.contains(game.seat) {
                                Section(vote.name) {
                                    Button(store.t("Esperar")) { store.vote("wait"); panel = nil }
                                    Button(store.t("Reemplazar con un bot")) { store.vote("bot"); panel = nil }
                                    Button(store.t("Retirar jugador"), role: .destructive) { store.vote("remove"); panel = nil }
                                }
                            }
                        }
                        .navigationTitle(store.t("Jugadores"))
                    }
                }
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button(store.t("Cerrar")) { panel = nil }
                    }
                }
            }
        }
        .confirmationDialog(store.t("Elige a quién robar."), isPresented: Binding(
            get: { robberTile != nil }, set: { if !$0 { robberTile = nil } }
        )) {
            ForEach(victims, id: \.self) { id in
                Button(game.players.first(where: { $0.id == id })?.name ?? "?") {
                    if let tile = robberTile { store.action("moveRobber", ["tile": tile, "victim": id]) }
                    robberTile = nil
                }
            }
        }
        .onChange(of: game.phase) { _, phase in
            selection = nil
            if panel == .discard && phase != "discard" { panel = nil }
        }
        .onChange(of: game.seat) {
            seatUnlocked = nil
            selection = nil
            panel = nil
            showingTurnActions = false
        }
        .onChange(of: game.main) { _, main in
            if !main && panel == .trade { panel = nil }
        }
        .onChange(of: game.trade?.id) { _, id in
            showingTurnActions = false
            if id != nil && panel == .trade { panel = nil }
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
        .accessibilityLabel(store.t("Banco"))
        .accessibilityIdentifier("match-bank")
    }

    private var header: some View {
        HStack(spacing: 5) {
            VStack(alignment: .leading, spacing: 4) {
                Text(current?.name ?? "openhexes")
                    .font(.system(landscape ? .headline : .title2, design: theme.heading).weight(.black))
                    .lineLimit(1)
                HStack(spacing: 6) {
                    Text((game.round > 0 ? "\(store.t("Ronda")) \(game.round) · " : "") + phaseLabel)
                        .lineLimit(1)
                        .accessibilityIdentifier("match-phase")
                    if let dice = game.dice, !dice.isEmpty {
                        let result = dice.reduce(0, +)
                        Label("\(result)", systemImage: "dice")
                            .monospacedDigit()
                            .fixedSize()
                            .accessibilityElement(children: .ignore)
                            .accessibilityLabel(store.t("Tirada"))
                            .accessibilityValue(result.formatted())
                            .accessibilityIdentifier("dice-result")
                    }
                }
                .font(.caption.weight(.semibold))
                .foregroundStyle(theme.color("muted"))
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
            .accessibilityLabel(store.t("Costos de construcción"))
            .accessibilityIdentifier("match-costs")
            Button {
                panel = .history
            } label: {
                Image(systemName: "clock.arrow.circlepath").frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel(store.t("Registro de partida"))
            .accessibilityIdentifier("match-history")
            Button(action: openSettings) {
                Image(systemName: "slider.horizontal.3").frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel(store.t("Ajustes"))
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
                Label(store.t("Listo"), systemImage: "play.fill")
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
                            if player.connected == false {
                                Image(systemName: "wifi.slash")
                                    .font(.caption2)
                                    .accessibilityLabel(store.t("Desconectado"))
                            }
                        }
                        HStack(spacing: 5) {
                            playerBadge("Puntos de victoria", count: player.points, victory: true)
                            playerBadge("Cartas de recurso", count: player.cards, victory: false)
                        }
                    }
                    .frame(maxWidth: .infinity, minHeight: 32, alignment: .leading)
                    .padding(.horizontal, landscape ? 3 : 6)
                    .padding(.vertical, 6)
                    .background(theme.color(player.id == game.current ? "raised" : "panel"),
                                in: RoundedRectangle(cornerRadius: 9))
                    .overlay(RoundedRectangle(cornerRadius: 9).strokeBorder(theme.color("border").opacity(0.65)))
                    .opacity(player.retired ? 0.46 : 1)
                }
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(store.t("Jugadores"))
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
                    Label(store.t("Desconectado"), systemImage: "wifi.slash").font(.caption)
                }
            }
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 118), alignment: .leading)],
                      alignment: .leading, spacing: 6) {
                playerStat("Puntos de victoria", count: player.points, icon: "star.fill")
                playerStat("Cartas de recurso", count: player.cards, icon: "rectangle.portrait.on.rectangle.portrait.fill")
                if let count = player.developmentCards {
                    playerStat("Cartas de desarrollo", count: count, icon: "rectangle.portrait.on.rectangle.portrait.angled")
                }
                if let count = player.knights {
                    playerStat("Caballeros jugados", count: count, icon: "shield.fill")
                }
                if let length = player.roadLength {
                    playerStat("Camino más largo propio", count: length, icon: "road.lanes")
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
            if game.vote?.voters.contains(game.seat) == true {
                Button { panel = .seats } label: {
                    Image(systemName: "hand.raised.fill")
                        .frame(width: landscape ? 24 : 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(store.t("Votar"))
            }
            if let trade = game.trade, game.phase != "gameOver", !showingTurnActions || !game.main {
                tradeOffer(trade)
            } else {
                controls
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: actionBarHeight)
    }

    private var controls: some View {
        VStack(spacing: 6) {
            if game.phase == "gameOver" {
                HStack {
                    if store.snapshot.role != "client" {
                        Button {
                            store.rematch()
                        } label: {
                            Label(store.t("Revancha"), systemImage: "arrow.clockwise")
                                .foregroundStyle(theme.color("actionInk"))
                                .frame(minHeight: landscape ? 26 : 36)
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(theme.color("action"))
                    }
                    Button {
                        store.close()
                    } label: {
                        Text(store.t("Salir")).frame(minHeight: landscape ? 26 : 36)
                    }
                    .buttonStyle(.bordered)
                }
            } else if game.pendingDiscard > 0 {
                Button {
                    panel = .discard
                } label: {
                    Label("\(store.t("Descartar")) \(game.pendingDiscard)", systemImage: "trash")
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
                    } label: { Label(store.t("Tirar dados"), systemImage: "dice.fill").foregroundStyle(theme.color("actionInk")).frame(maxWidth: .infinity, minHeight: landscape ? 24 : 34) }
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
                            Text(store.t("Cancelar"))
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
                Button(store.t("Terminar caminos")) { store.action("endRoadBuilding") }.buttonStyle(.bordered)
            }
        }
        .font(landscape ? .caption.weight(.semibold) : .subheadline.weight(.semibold))
        .controlSize(landscape ? .small : .regular)
    }

    private var turnTools: some View {
        HStack(spacing: 4) {
            Menu {
                build("road", "Camino", "road.lanes")
                build("settlement", "Poblado", "house.fill")
                build("city", "Ciudad", "building.2.fill")
            } label: {
                turnTool("Construir", icon: "hammer.fill")
            }
            .accessibilityLabel(store.t("Construir"))
            .accessibilityIdentifier("turn-build")
            Button {
                store.action("buyDev")
            } label: {
                turnTool("Comprar carta", icon: "plus.rectangle")
            }
            .disabled(!game.canBuy)
            .accessibilityLabel(store.t("Comprar carta"))
            .accessibilityIdentifier("turn-buy")
            Button {
                if game.trade != nil { showingTurnActions = false }
                else { panel = .trade }
            } label: {
                turnTool(game.trade == nil ? "Intercambiar" : "Oferta de intercambio", icon: "arrow.left.arrow.right")
            }
            .accessibilityLabel(store.t(game.trade == nil ? "Intercambiar" : "Oferta de intercambio"))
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
        let summary = store.t("{name} da {give} y pide {get}", [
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
                    .accessibilityLabel(store.t("Acciones del turno"))
                    .accessibilityIdentifier("trade-turn-actions")
                }
                Button {
                    store.action("cancelTrade")
                } label: {
                    offerIcon("xmark")
                }
                .accessibilityLabel(store.t("Cancelar oferta"))
                .accessibilityIdentifier("trade-cancel")

                let accepted = trade.to.filter { trade.response(from: $0) == .accept }
                if accepted.count == 1, let player = accepted.first {
                    Button {
                        store.action("confirmTrade", ["with": player])
                    } label: {
                        offerIcon("checkmark", prominent: true)
                    }
                    .accessibilityLabel(store.t("Cambiar con {name}", ["name": playerName(player)]))
                    .accessibilityIdentifier("trade-confirm")
                } else if !accepted.isEmpty {
                    Menu {
                        ForEach(accepted, id: \.self) { id in
                            Button(playerName(id)) { store.action("confirmTrade", ["with": id]) }
                        }
                    } label: {
                        offerIcon("checkmark", prominent: true)
                    }
                    .accessibilityLabel(store.t("Intercambiar"))
                    .accessibilityIdentifier("trade-confirm")
                }
            } else if let response = trade.response(from: game.seat) {
                Image(systemName: response == .accept ? "checkmark.circle.fill" : "xmark.circle")
                    .foregroundStyle(theme.color("accent"))
                    .accessibilityLabel(store.t(response == .accept ? "Oferta aceptada" : "Oferta rechazada"))
            } else {
                Button {
                    store.action("respondTrade", ["accept": false, "tradeId": trade.id])
                } label: {
                    offerIcon("xmark")
                }
                .accessibilityLabel(store.t("Rechazar"))
                .accessibilityIdentifier("trade-decline")
                Button {
                    store.action("respondTrade", ["accept": true, "tradeId": trade.id])
                } label: {
                    offerIcon("checkmark", prominent: true)
                }
                .disabled(!trade.get.allSatisfy { game.hand[$0.key, default: 0] >= $0.value })
                .accessibilityLabel(store.t("Aceptar"))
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
        game.players.first(where: { $0.id == id })?.name ?? store.t("Jugador")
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
            Label(store.t("Fin de turno"), systemImage: "arrow.right")
                .foregroundStyle(theme.color("actionInk"))
                .fixedSize(horizontal: true, vertical: false)
                .frame(minHeight: landscape ? 24 : 34)
        }
        .buttonStyle(.borderedProminent)
        .tint(theme.color("action"))
        .accessibilityIdentifier("end-turn")
    }

    private var developmentButton: some View {
        Button { panel = .development } label: { Image(systemName: "rectangle.portrait.on.rectangle.portrait.angled").frame(width: landscape ? 24 : 44, height: 44) }
            .accessibilityLabel(store.t("Cartas de desarrollo"))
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
        case "road": store.t("Coloca un camino")
        case "city": store.t("Elige un poblado para mejorar")
        default: store.t("Coloca un poblado")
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
            if victims.count > 1 { robberTile = id }
            else { store.action("moveRobber", ["tile": id]) }
        case let key?:
            if store.action("build", ["what": key, "at": id]) { selection = nil }
        default:
            break
        }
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
                Text(store.t("Descartar"))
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
        .navigationTitle(store.t("Descartar"))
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
                    if card.type == "monopoly" || card.type == "yearOfPlenty" { selected = card.type }
                    else if store.action("playDev", ["card": card.type]) { done() }
                }
                .disabled(!game.playable.contains(card.type))
            }
            if let selected {
                resourcePicker(store.t("Recurso"), choice: $first)
                if selected == "yearOfPlenty" { resourcePicker(store.t("Segundo recurso"), choice: $second) }
                Button(store.t("Jugar")) {
                    let values: Any = selected == "yearOfPlenty" ? [first.id, second.id] : first.id
                    if store.action("playDev", ["card": selected, "res": values]) { done() }
                }
            }
        }
        .navigationTitle(store.t("Cartas de desarrollo"))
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
                Picker(store.t("Das"), selection: $give) {
                    ForEach(Terrain.resources) { resource in
                        Text("\(game.ratios[resource.id, default: 4]) × \(store.t(resource.name))").tag(resource)
                    }
                }
                Picker(store.t("Recibes"), selection: $get) {
                    ForEach(Terrain.resources) { Text(store.t($0.name)).tag($0) }
                }
                Button(store.t("Intercambiar")) { act("bankTrade", ["give": give.id, "get": get.id]) }
                    .disabled(bankTradeError != nil)
            } header: {
                Text(store.t("Banco"))
            } footer: {
                if let bankTradeError { Text(bankTradeError) }
            }
            Section(store.t("Ofrecer intercambio")) {
                DisclosureGroup(store.t("Das")) {
                    counters($offered, offered, limit: game.hand)
                }
                DisclosureGroup(store.t("Recibes")) {
                    counters($requested, requested, limit: nil)
                }
                Button(store.t("Ofrecer")) { act("proposeTrade", ["give": offered, "get": requested]) }
                    .disabled(offered.values.reduce(0, +) == 0 || requested.values.reduce(0, +) == 0 ||
                        Terrain.resources.contains { offered[$0.id, default: 0] > 0 && requested[$0.id, default: 0] > 0 })
            }
        }
        .navigationTitle(store.t("Intercambiar"))
    }

    private var bankTradeError: String? {
        if give == get { return store.t("No puedes dar y pedir el mismo recurso.") }
        let required = game.ratios[give.id, default: 4]
        if game.hand[give.id, default: 0] < required {
            return store.t("Tienes {have} de {resource}. El banco requiere {need}.", [
                "have": game.hand[give.id, default: 0], "resource": store.t(give.name), "need": required
            ])
        }
        if game.bank[get.id, default: 0] < 1 { return store.t("El banco no tiene ese recurso.") }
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
