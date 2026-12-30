import SwiftUI

// Every row is from the local seat's perspective. A counteroffer belongs
// to its author, so its two sides reverse when the proposer reviews it.
struct TradeSummary: View {
    let game: Game
    let trade: Game.Trade
    let store: GameStore
    let cards: ([String: Int]) -> String

    var body: some View {
        let counter = trade.counter(from: game.seat)
        let own = trade.from == game.seat
        let payment = counter?.give ?? (own ? trade.give : trade.get)
        let receipt = counter?.get ?? (own ? trade.get : trade.give)
        VStack(alignment: .leading, spacing: 1) {
            HStack(spacing: 3) {
                if own {
                    Text(store.t("Your offer"))
                } else if let sender = game.players.first(where: { $0.id == trade.from }) {
                    Text(sender.name).pieceName(sender.color)
                    switch trade.response(from: game.seat) {
                    case .accept: Text(store.t("Offer accepted"))
                    case .reject: Text(store.t("Offer declined"))
                    case .counter: Text(store.t("Counteroffer"))
                    case nil: EmptyView()
                    }
                }
                Image(systemName: "chevron.forward").font(.caption2).accessibilityHidden(true)
            }
            .font(.caption.bold())
            line(store.t("You give"), payment)
            line(store.t("You get"), receipt)
        }
        .lineLimit(1)
        .minimumScaleFactor(0.82)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private func line(_ title: String, _ amounts: [String: Int]) -> some View {
        HStack(spacing: 4) {
            if amounts.values.contains(where: { $0 > 0 }) {
                Text(title).font(.caption)
            }
            Text(cards(amounts)).font(.caption.monospacedDigit().weight(.semibold))
        }
    }
}

struct TradeReplies: View {
    let game: Game
    let trade: Game.Trade
    let store: GameStore
    let cards: ([String: Int]) -> String

    var body: some View {
        List {
            Section {
                LabeledContent(store.t("You give"), value: cards(trade.give))
                LabeledContent(store.t("You get"), value: cards(trade.get))
            } header: {
                Text(store.t("Your offer"))
            } footer: {
                Text(store.t("Building or buying a card cancels this offer."))
            }
            ForEach(trade.to, id: \.self) { id in
                if let player = game.players.first(where: { $0.id == id }) {
                    reply(player)
                }
            }
            Section {
                Button(store.t("Cancel offer"), role: .destructive) {
                    store.action("cancelTrade", ["tradeId": trade.id])
                }
                .accessibilityIdentifier("trade-cancel")
            }
        }
        .navigationTitle(store.t("Replies"))
    }

    private func reply(_ player: Game.Player) -> some View {
        let id = player.id
        let counter = trade.counter(from: id)
        let response = trade.response(from: id)
        return Section {
            if response == .accept || counter != nil {
                let payment = counter?.get ?? trade.give
                let canPay = payment.allSatisfy { game.hand[$0.key, default: 0] >= $0.value }
                Text(counter == nil ? store.t("Offer accepted") : store.t("Counteroffer")).font(.subheadline.bold())
                LabeledContent(store.t("You give"), value: cards(payment))
                LabeledContent(store.t("You get"), value: cards(counter?.give ?? trade.get))
                if !canPay { Text(store.t("You don't have what they're asking for.")).font(.caption) }
                Button {
                    var values = ["with": id, "tradeId": trade.id]
                    if let counter { values["counterId"] = counter.id }
                    store.action("confirmTrade", values)
                } label: {
                    Text(store.t("Trade with {name}", ["name": player.name])).frame(minHeight: 44)
                }
                .disabled(!canPay)
                .accessibilityIdentifier("trade-confirm-\(id)")
            } else {
                Text(response == .reject ? store.t("Offer declined") : store.t("⏳ Waiting for {name}...", ["name": player.name]))
                    .foregroundStyle(.secondary)
            }
        } header: {
            Text(player.name).pieceName(player.color).textCase(nil)
        }
    }
}

struct TradePanel: View {
    let game: Game
    let store: GameStore
    let cards: ([String: Int]) -> String
    let done: () -> Void
    @State private var withPlayers = false
    @State private var give = Terrain.wood
    @State private var get = Terrain.brick
    @State private var offered: [String: Int] = [:]
    @State private var requested: [String: Int] = [:]
    @State private var showGive = true
    @State private var showGet = false

    private var bankSelected: Bool { game.canBankTrade && (!game.main || !withPlayers) }
    private var giving: Bool { offered.values.contains { $0 > 0 } }
    private var asking: Bool { requested.values.contains { $0 > 0 } }
    private var waiting: Bool {
        let response = game.trade?.response(from: game.seat)
        return response == .accept || response == .counter
    }

    var body: some View {
        Form {
            if game.canBankTrade && game.main {
                Picker(store.t("Trade"), selection: $withPlayers) {
                    Text(store.t("Bank")).tag(false)
                    Text(store.t("Players")).tag(true)
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
            }
            if let trade = game.trade { incoming(trade) }
            if bankSelected {
                bank
            } else if !waiting && (game.main || game.trade != nil) {
                proposal
            }
        }
        .navigationTitle(game.trade == nil ? store.t("Trade") : store.t("Trade offer"))
        .onAppear {
            if let trade = game.trade {
                for resource in Terrain.resources {
                    let key = resource.id
                    offered[key] = min(game.hand[key, default: 0], trade.get[key, default: 0])
                }
                requested = trade.give
                showGive = !giving || asking
                showGet = !showGive
            } else if let available = Terrain.resources.first(where: { game.hand[$0.id, default: 0] >= game.ratios[$0.id, default: 4] }) {
                give = available
                get = Terrain.resources.first { $0 != available && game.bank[$0.id, default: 0] > 0 } ?? (available == .wood ? .brick : .wood)
            } else {
                withPlayers = game.main
            }
        }
    }

    private func incoming(_ trade: Game.Trade) -> some View {
        let canPay = trade.get.allSatisfy { game.hand[$0.key, default: 0] >= $0.value }
        return Section {
            LabeledContent(store.t("You give"), value: cards(trade.get))
            LabeledContent(store.t("You get"), value: cards(trade.give))
            if waiting {
                if let counter = trade.counter(from: game.seat) {
                    Text(store.t("Counteroffer")).font(.subheadline.bold())
                    LabeledContent(store.t("You give"), value: cards(counter.give))
                    LabeledContent(store.t("You get"), value: cards(counter.get))
                } else {
                    Text(store.t("Offer accepted"))
                }
            } else {
                if !trade.openEnded {
                    if !canPay { Text(store.t("You don't have what they're asking for.")).font(.caption) }
                    Button(store.t("Accept")) { act("respondTrade", ["accept": true, "tradeId": trade.id]) }
                        .disabled(!canPay)
                        .accessibilityIdentifier("trade-accept")
                }
                if trade.response(from: game.seat) != .reject {
                    Button(store.t("Decline"), role: .destructive) { act("respondTrade", ["accept": false, "tradeId": trade.id]) }
                        .accessibilityIdentifier("trade-decline")
                }
            }
        } header: {
            if let sender = game.players.first(where: { $0.id == trade.from }) {
                Text(sender.name).pieceName(sender.color).textCase(nil)
            }
        }
    }

    @ViewBuilder private var bank: some View {
        Section {
            Picker(selection: $give) {
                ForEach(Terrain.resources) { resource in
                    Text("\(game.ratios[resource.id, default: 4]) × \(store.t(resource.name))").tag(resource)
                }
            } label: {
                VStack(alignment: .leading) {
                    Text(store.t("You give"))
                    Text(store.t("you have {n}", ["n": game.hand[give.id, default: 0]])).font(.caption).foregroundStyle(.secondary)
                }
            }
            Picker(store.t("You get"), selection: $get) {
                ForEach(Terrain.resources) { Text("1 × \(store.t($0.name))").tag($0) }
            }
            if let bankTradeError {
                Text(bankTradeError).font(.subheadline).foregroundStyle(.secondary)
            } else {
                Text(store.t("You give {give} and get {get}.", [
                    "give": cards([give.id: game.ratios[give.id, default: 4]]), "get": cards([get.id: 1])
                ]))
            }
            Button {
                act("bankTrade", ["give": give.id, "get": get.id, "turn": game.turn])
            } label: {
                Text(store.t("Exchange")).frame(minHeight: 44)
            }
            .disabled(bankTradeError != nil)
        } header: {
            Text(store.t("Bank"))
        }
        if !game.bankPassSeats.isEmpty {
            Section(store.t("Bank trades outside your turn")) {
                ForEach(game.players.filter { game.bankPassSeats.contains($0.id) }) { player in
                    Button(player.name) { store.passBank(player.id); done() }
                }
            }
        }
    }

    private var proposal: some View {
        Section {
            DisclosureGroup(isExpanded: $showGive) {
                counters($offered, limit: game.hand)
            } label: {
                LabeledContent(store.t("You give"), value: giving ? cards(offered) : "—")
            }
            DisclosureGroup(isExpanded: $showGet) {
                counters($requested, limit: nil)
            } label: {
                LabeledContent(store.t("You get"), value: asking ? cards(requested) : "—")
            }
            if let proposalError {
                Text(proposalError).font(.subheadline).foregroundStyle(.secondary)
            } else if !giving {
                Text(store.t("You want {get}. What would others take?", ["get": cards(requested)]))
            } else if !asking {
                Text(store.t("You offer {give}. What would others give you?", ["give": cards(offered)]))
            } else {
                Text(store.t("You give {give} and get {get}.", ["give": cards(offered), "get": cards(requested)]))
            }
            Button {
                if let trade = game.trade {
                    act("counterTrade", ["give": offered, "get": requested, "tradeId": trade.id])
                } else {
                    act("proposeTrade", ["give": offered, "get": requested])
                }
            } label: {
                Text(game.trade == nil ? store.t("Send offer") : store.t("Send counteroffer")).frame(minHeight: 44)
            }
            .disabled(proposalError != nil)
            .accessibilityIdentifier("trade-send")
        } header: {
            Text(game.trade == nil ? store.t("Offer a trade") : store.t("Counteroffer"))
        }
    }

    private var proposalError: String? {
        if Terrain.resources.contains(where: { offered[$0.id, default: 0] > 0 && requested[$0.id, default: 0] > 0 }) {
            return store.t("You can't give and ask for the same resource.")
        }
        if !offered.allSatisfy({ game.hand[$0.key, default: 0] >= $0.value }) { return store.t("You don't have what you're offering.") }
        if game.trade != nil && !(giving && asking) { return store.t("The offer must give and ask for something.") }
        if !giving && !asking { return store.t("Leave one side blank to invite counteroffers.") }
        return nil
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

    private func counters(_ binding: Binding<[String: Int]>, limit: [String: Int]?) -> some View {
        ForEach(Terrain.resources) { resource in
            let available = limit?[resource.id, default: 0]
            let value = Binding(get: { binding.wrappedValue[resource.id, default: 0] }, set: { binding.wrappedValue[resource.id] = $0 })
            Stepper(value: value, in: 0...(available ?? game.resourceStock)) {
                HStack(spacing: 6) {
                    VStack(alignment: .leading) {
                        Text(store.t(resource.name))
                        if let available {
                            Text(store.t("you have {n}", ["n": available])).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    Spacer(minLength: 0)
                    Text(value.wrappedValue.formatted()).font(.body.monospacedDigit().bold())
                }
            }
        }
    }

    private func act(_ type: String, _ values: [String: Any] = [:]) {
        if store.action(type, values) { done() }
    }
}
