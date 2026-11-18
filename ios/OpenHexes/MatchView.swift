import SwiftUI

struct MatchView: View {
    let game: Game
    let store: GameStore
    let softEdges: Bool
    let landscape: Bool
    let openSettings: () -> Void
    let openHelp: () -> Void

    @Environment(\.gameTheme) private var theme
    @State private var selection: String?
    @State private var panel: Panel?
    @State private var seatUnlocked: Int?
    @State private var robberTile: Int?
    @State private var victims: [Int] = []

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
        let titles = [
            "setup": boardSelection == "placeRoad" ? "Coloca un camino" : "Coloca un poblado",
            "roll": "Tirar dados", "main": "Construir y comerciar", "discard": "Descartar",
            "robber": "Mover el ladrón", "roadBuilding": "Caminos gratis", "gameOver": "Fin de la partida"
        ]
        return store.t(titles[game.phase] ?? game.phase)
    }

    var body: some View {
        VStack(spacing: landscape ? 6 : 10) {
            header
            if locked {
                passSeat
            } else if landscape {
                HStack(spacing: 10) {
                    board
                    VStack(spacing: 6) {
                        seats
                        Spacer(minLength: 2)
                        hand
                        controls
                    }
                    .frame(width: 218)
                }
            } else {
                seats
                portraitBoard
                hand
                controls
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
                            store.action("discard", ["res": resources])
                            panel = nil
                        }
                    case .development:
                        DevelopmentPanel(game: game, store: store) { panel = nil }
                    case .history:
                        List(Array(game.history.enumerated()), id: \.offset) { _, entry in Text(entry) }
                            .navigationTitle(store.t("Registro de partida"))
                    case .seats:
                        List {
                            ForEach(game.players) { player in
                                Label("\(player.name) · \(player.points) VP", systemImage: player.kind == "bot" ? "cpu" : "person.fill")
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
        .onChange(of: game.phase) { selection = nil }
        .onChange(of: game.seat) { seatUnlocked = nil; selection = nil; panel = nil }
    }

    private var board: some View {
        BoardSurface(game: game, fadedEdges: softEdges, selection: boardSelection, select: place)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var portraitBoard: some View {
        GeometryReader { geometry in
            let ideal = min(geometry.size.width * 1.10, geometry.size.height)
            let activityFits = geometry.size.height - ideal >= 79
            VStack(spacing: 6) {
                board.frame(height: activityFits ? ideal : geometry.size.height)
                if activityFits {
                    bank
                    Button {
                        panel = .history
                    } label: {
                        VStack(alignment: .leading, spacing: 3) {
                            ForEach(Array(game.history.suffix(3).enumerated()), id: \.offset) { _, entry in
                                Text(entry).font(.caption).lineLimit(1)
                            }
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 6)
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(theme.color("muted"))
                    .accessibilityHint(store.t("Registro de partida"))
                }
            }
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
    }

    private var header: some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 4) {
                Text(current?.name ?? "openhexes")
                    .font(.system(landscape ? .headline : .title2, design: theme.heading).weight(.black))
                    .lineLimit(1)
                Text((game.round > 0 ? "\(store.t("Ronda")) \(game.round) · " : "") + phaseLabel)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(theme.color("muted"))
                    .lineLimit(1)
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
            if let dice = game.dice, !dice.isEmpty {
                Label("\(dice.reduce(0, +))", systemImage: "dice")
                    .font(.subheadline.weight(.bold))
                    .monospacedDigit()
                    .accessibilityIdentifier("dice-result")
            }
            Menu {
                Button { panel = .history } label: { Label(store.t("Registro de partida"), systemImage: "clock") }
                Button(action: openHelp) { Label(store.t("Cómo se juega"), systemImage: "questionmark.circle") }
            } label: {
                Image(systemName: "ellipsis").frame(width: 34, height: 38)
                    .accessibilityLabel("More")
            }
            Button(action: openSettings) {
                Image(systemName: "slider.horizontal.3").frame(width: 34, height: 38)
                    .accessibilityLabel(store.t("Ajustes"))
            }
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
            }
            .buttonStyle(.borderedProminent)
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
                            Circle().fill(Color(hex: player.color)).frame(width: 7, height: 7)
                            Text(player.name).font(.caption2.weight(.semibold)).lineLimit(1)
                        }
                        HStack(spacing: 4) {
                            Image(systemName: "star.fill").foregroundStyle(Color(hex: "bd9137"))
                            Text("\(player.points)").monospacedDigit()
                            if player.connected == false { Image(systemName: "wifi.slash") }
                        }
                        .font(.caption2.weight(.bold))
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, landscape ? 3 : 6)
                    .padding(.vertical, 6)
                    .background(theme.color(player.id == game.current ? "raised" : "panel"),
                                in: RoundedRectangle(cornerRadius: 9))
                    .overlay(RoundedRectangle(cornerRadius: 9).strokeBorder(theme.color("border").opacity(0.65)))
                    .opacity(player.retired ? 0.46 : 1)
                    .accessibilityLabel("\(player.name), \(player.points) VP")
                }
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(store.t("Jugadores"))
    }

    private var hand: some View {
        HStack(spacing: 5) {
            ForEach(Terrain.resources) { resource in
                ResourceCard(resource: resource, count: game.hand[resource.id, default: 0],
                             accessibilityName: store.t(resource.name), compact: landscape)
            }
        }
    }

    private var controls: some View {
        VStack(spacing: 6) {
            if game.vote?.voters.contains(game.seat) == true {
                Button(store.t("Votar")) { panel = .seats }
            }
            if game.phase == "gameOver" {
                Text(game.players.first(where: { $0.id == game.winner })?.name ?? "")
                    .font(.headline)
                HStack {
                    if store.snapshot.role != "client" {
                        Button(store.t("Revancha")) { store.rematch() }.buttonStyle(.borderedProminent)
                    }
                    Button(store.t("Salir")) { store.close() }.buttonStyle(.bordered)
                }
            } else if game.pendingDiscard > 0 {
                Button {
                    panel = .discard
                } label: { Label("\(store.t("Descartar")) \(game.pendingDiscard)", systemImage: "trash") }
                .buttonStyle(.borderedProminent)
            } else if let trade = game.trade, trade.to.contains(game.seat) {
                Button { panel = .trade } label: { Label(store.t("Oferta de intercambio"), systemImage: "arrow.left.arrow.right") }
                .buttonStyle(.borderedProminent)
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
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 4) {
                        turnTools
                        Spacer(minLength: 4)
                        endTurn
                    }
                    VStack(spacing: 2) {
                        turnTools
                        endTurn.frame(maxWidth: .infinity)
                    }
                }
                if selection != nil {
                    Button(store.t("Cancelar")) { selection = nil }.font(.caption)
                }
            } else if game.acting, game.phase == "roadBuilding" {
                Button(store.t("Terminar caminos")) { store.action("endRoadBuilding") }.buttonStyle(.bordered)
            } else {
                Label(game.acting ? phaseLabel : store.t("Esperando el turno"),
                      systemImage: game.acting ? "hand.tap" : "hourglass")
                    .font(.footnote.weight(.semibold)).foregroundStyle(theme.color("muted"))
                    .frame(maxWidth: .infinity, minHeight: 32)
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
                Button(store.t("Comprar carta")) { store.action("buyDev") }.disabled(!game.canBuy)
            } label: {
                Image(systemName: "hammer.fill").frame(width: landscape ? 26 : 44, height: 44)
            }
            .accessibilityLabel(store.t("Construir"))
            Button { panel = .trade } label: {
                Image(systemName: "arrow.left.arrow.right").frame(width: landscape ? 26 : 44, height: 44)
            }
            .accessibilityLabel(store.t("Intercambiar"))
            if !game.dev.isEmpty { developmentButton }
        }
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
            store.action("build", ["what": key, "at": id])
            selection = nil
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
        ZStack(alignment: .bottomTrailing) {
            RoundedRectangle(cornerRadius: 6).fill(theme.color(resource.id).opacity(0.48))
            if let image = ThemeArt.resource(resource, theme: theme, card: true) {
                if theme.classicArtwork {
                    GeometryReader { geometry in
                        Image(uiImage: image).resizable().scaledToFill()
                            .frame(width: geometry.size.width, height: geometry.size.height)
                            .clipped()
                    }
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
                .padding(.horizontal, 5).padding(.vertical, 2)
                .background(theme.color("token"), in: RoundedRectangle(cornerRadius: 4))
                .padding(3)
        }
        .frame(height: compact ? 43 : 57)
        .clipShape(RoundedRectangle(cornerRadius: 6))
        .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(theme.color("edge"), lineWidth: 0.7))
        .accessibilityLabel("\(accessibilityName) \(count)")
    }
}

private struct CardSelection: View {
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
                    Stepper(value: Binding(get: { cards[resource.id, default: 0] }, set: { cards[resource.id] = $0 }), in: 0...game.hand[resource.id, default: 0]) {
                        Label("\(store.t(resource.name)) · \(cards[resource.id, default: 0])", systemImage: resource.icon)
                    }
                }
            }
            Button(store.t("Descartar")) { done(cards) }
                .buttonStyle(.borderedProminent)
                .disabled(total != count)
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
                    else { store.action("playDev", ["card": card.type]); done() }
                }
                .disabled(!game.playable.contains(card.type))
            }
            if let selected {
                resourcePicker(store.t("Recurso"), choice: $first)
                if selected == "yearOfPlenty" { resourcePicker(store.t("Segundo recurso"), choice: $second) }
                Button(store.t("Jugar")) {
                    let values: Any = selected == "yearOfPlenty" ? [first.id, second.id] : first.id
                    store.action("playDev", ["card": selected, "res": values])
                    done()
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
            if let trade = game.trade {
                Section(store.t("Oferta de intercambio")) {
                    Text("\(line(trade.give)) ⇄ \(line(trade.get))")
                    if trade.from == game.seat {
                        ForEach(trade.to, id: \.self) { id in
                            if trade.responses[String(id)] == .some("accept") {
                                Button(game.players.first(where: { $0.id == id })?.name ?? "?") {
                                    act("confirmTrade", ["with": id])
                                }
                            }
                        }
                        Button(store.t("Cancelar"), role: .destructive) { act("cancelTrade") }
                    } else {
                        Button(store.t("Aceptar")) { act("respondTrade", ["accept": true, "tradeId": trade.id]) }
                        Button(store.t("Rechazar"), role: .destructive) { act("respondTrade", ["accept": false, "tradeId": trade.id]) }
                    }
                }
            } else {
                Section(store.t("Banco")) {
                    Picker(store.t("Das"), selection: $give) {
                        ForEach(Terrain.resources) { resource in
                            Text("\(game.ratios[resource.id, default: 4]) × \(store.t(resource.name))").tag(resource)
                        }
                    }
                    Picker(store.t("Recibes"), selection: $get) {
                        ForEach(Terrain.resources) { Text(store.t($0.name)).tag($0) }
                    }
                    Button(store.t("Intercambiar")) { act("bankTrade", ["give": give.id, "get": get.id]) }
                        .disabled(give == get || game.hand[give.id, default: 0] < game.ratios[give.id, default: 4] ||
                                  game.bank[get.id, default: 0] < 1)
                }
                Section(store.t("Ofrecer intercambio")) {
                    DisclosureGroup(store.t("Das")) {
                        counters($offered, offered, limit: game.hand)
                    }
                    DisclosureGroup(store.t("Recibes")) {
                        counters($requested, requested, limit: [:])
                    }
                    Button(store.t("Ofrecer")) { act("proposeTrade", ["give": offered, "get": requested]) }
                        .disabled(offered.values.reduce(0, +) == 0 || requested.values.reduce(0, +) == 0 ||
                            Terrain.resources.contains { offered[$0.id, default: 0] > 0 && requested[$0.id, default: 0] > 0 })
                }
            }
        }
        .navigationTitle(store.t("Intercambiar"))
    }

    private func counters(_ binding: Binding<[String: Int]>, _ values: [String: Int], limit: [String: Int]) -> some View {
        ForEach(Terrain.resources) { resource in
            Stepper("\(store.t(resource.name)) · \(values[resource.id, default: 0])",
                    value: Binding(get: { binding.wrappedValue[resource.id, default: 0] },
                                   set: { binding.wrappedValue[resource.id] = $0 }), in: 0...(limit.isEmpty ? 19 : limit[resource.id, default: 0]))
        }
    }

    private func line(_ cards: [String: Int]) -> String {
        Terrain.resources.compactMap { resource in
            let count = cards[resource.id, default: 0]
            return count > 0 ? "\(count) \(store.t(resource.name))" : nil
        }.joined(separator: ", ")
    }

    private func act(_ type: String, _ values: [String: Any] = [:]) {
        store.action(type, values)
        done()
    }
}
