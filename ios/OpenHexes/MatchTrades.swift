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

    @ViewBuilder private func line(_ title: String, _ amounts: [String: Int]) -> some View {
        #if OPENHEXES_PREVIEWS
        if amounts.values.contains(where: { $0 > 0 }) {
            TradeGoods(title: title, amounts: amounts, size: 17)
                .font(.caption)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(title + " " + cards(amounts))
        } else {
            Text(cards(amounts)).font(.caption)
        }
        #else
        HStack(spacing: 4) {
            if amounts.values.contains(where: { $0 > 0 }) {
                Text(title).font(.caption)
            }
            Text(cards(amounts)).font(.caption.monospacedDigit().weight(.semibold))
        }
        #endif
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
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.gameTheme) private var theme
    #if OPENHEXES_PREVIEWS
    @Environment(PreviewSession.self) private var preview: PreviewSession?
    @State private var previewRecipient: Int?
    #endif
    @State private var withPlayers = true
    @State private var give = Terrain.wood
    @State private var get = Terrain.brick
    @State private var offered: [String: Int] = [:]
    @State private var requested: [String: Int] = [:]

    private var bankSelected: Bool { game.canBankTrade && (!game.main || !withPlayers) }
    private var giving: Bool { offered.values.contains { $0 > 0 } }
    private var asking: Bool { requested.values.contains { $0 > 0 } }
    private var waiting: Bool {
        let response = game.trade?.response(from: game.seat)
        return response == .accept || response == .counter
    }

    var body: some View {
        VStack(spacing: 0) {
            if game.canBankTrade && game.main {
                Picker(store.t("Trade"), selection: $withPlayers) {
                    Text(store.t("Players")).tag(true)
                    Text(store.t("Bank")).tag(false)
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .accessibilityIdentifier("trade-partner")
            }
            if bankSelected {
                Form { bank }
            } else {
                GeometryReader { proxy in
                    ScrollView {
                        VStack(spacing: 14) {
                            if let trade = game.trade { incoming(trade) }
                            if !waiting && (game.main || game.trade != nil) {
                                proposal(width: proxy.size.width)
                            }
                        }
                        .padding(.horizontal, proxy.size.width < 360 ? 10 : 16)
                        .padding(.vertical, 8)
                        .frame(maxWidth: 540)
                        .frame(maxWidth: .infinity)
                    }
                }
            }
        }
        .navigationTitle(game.trade == nil ? store.t("Trade") : store.t("Trade offer"))
        #if OPENHEXES_PREVIEWS
        .onChange(of: offered) { _, value in preview?.deal.give = value }
        .onChange(of: requested) { _, value in preview?.deal.get = value }
        #endif
        .onAppear {
            #if OPENHEXES_PREVIEWS
            if let preview {
                let draft = preview.deal
                draft.prepare(game)
                if !draft.bank {
                    offered = draft.give
                    requested = draft.get
                    draft.setQuick(false)
                }
            }
            #endif
            if let trade = game.trade, offered.isEmpty && requested.isEmpty {
                for resource in Terrain.resources {
                    let key = resource.id
                    offered[key] = min(game.hand[key, default: 0], trade.get[key, default: 0])
                }
                requested = trade.give
            } else if let available = Terrain.resources.first(where: { game.hand[$0.id, default: 0] >= game.ratios[$0.id, default: 4] }) {
                give = available
                get = Terrain.resources.first { $0 != available && game.bank[$0.id, default: 0] > 0 } ?? (available == .wood ? .brick : .wood)
            }
        }
    }

    private func incoming(_ trade: Game.Trade) -> some View {
        let canPay = trade.get.allSatisfy { game.hand[$0.key, default: 0] >= $0.value }
        return VStack(alignment: .leading, spacing: 8) {
            if let sender = game.players.first(where: { $0.id == trade.from }) {
                Text(sender.name).pieceName(sender.color).font(.headline)
            }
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
                if !canPay && !trade.openEnded {
                    Text(store.t("You don't have what they're asking for.")).font(.footnote)
                }
                let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout()) : AnyLayout(HStackLayout())
                layout {
                    if !trade.openEnded {
                        Button {
                            act("respondTrade", ["accept": true, "tradeId": trade.id])
                        } label: {
                            Text(store.t("Accept")).frame(maxWidth: .infinity, minHeight: 32)
                                .foregroundStyle(theme.color("accentInk"))
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(!canPay)
                        .accessibilityIdentifier("trade-accept")
                    }
                    if trade.response(from: game.seat) != .reject {
                        Button(role: .destructive) {
                            act("respondTrade", ["accept": false, "tradeId": trade.id])
                        } label: {
                            Text(store.t("Decline")).frame(maxWidth: .infinity, minHeight: 32)
                        }
                        .buttonStyle(.bordered)
                        .accessibilityIdentifier("trade-decline")
                    }
                }
            }
        }
        .padding(12)
        .background(Color.secondary.opacity(0.09), in: RoundedRectangle(cornerRadius: 14))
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

    private func proposal(width: CGFloat) -> some View {
        VStack(spacing: 10) {
            HStack {
                Text(game.trade == nil ? store.t("Quantities") : store.t("Counteroffer"))
                    .font(.headline)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 4)
                Button {
                    offered = [:]
                    requested = [:]
                } label: {
                    Text(store.t("Clear")).font(.subheadline.bold()).frame(minWidth: 44, minHeight: 44)
                }
                .disabled(!giving && !asking)
                .opacity(giving || asking ? 1 : 0.4)
                .accessibilityIdentifier("trade-clear")
            }
            #if OPENHEXES_PREVIEWS
            if let preview, preview.style != 6 {
                if preview.style == 7 && game.trade == nil {
                    PreviewRecipient(game: game, store: store, recipient: $previewRecipient)
                }
                PreviewTrade(style: preview.style, game: game, store: store, offered: $offered, requested: $requested)
                    .id(preview.style)
            } else {
                workshop(width: width)
            }
            #else
            workshop(width: width)
            #endif
            summary
                .font(.subheadline.weight(.medium))
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .frame(minHeight: 38)
                .accessibilityIdentifier("trade-terms")
            Button {
                guard proposalError == nil else { return }
                if let trade = game.trade {
                    act("counterTrade", ["give": offered, "get": requested, "tradeId": trade.id])
                } else if game.main {
                    act("proposeTrade", offerTerms)
                }
            } label: {
                Label(game.trade == nil ? store.t("Send offer") : store.t("Send counteroffer"), systemImage: "paperplane.fill")
                    .font(.headline)
                    .foregroundStyle(sendInk)
                    .frame(maxWidth: .infinity, minHeight: 32)
            }
            .buttonStyle(.borderedProminent)
            .disabled(proposalError != nil)
            .accessibilityIdentifier("trade-send")
        }
    }

    private var offerTerms: [String: Any] {
        #if OPENHEXES_PREVIEWS
        if preview?.style == 7, let previewRecipient {
            return ["give": offered, "get": requested, "to": [previewRecipient]]
        }
        #endif
        return ["give": offered, "get": requested]
    }

    private var sendInk: Color {
        #if OPENHEXES_PREVIEWS
        if preview != nil && proposalError != nil { return .primary }
        #endif
        return theme.color("accentInk")
    }

    @ViewBuilder private func workshop(width: CGFloat) -> some View {
        let stacked = typeSize >= .xxLarge || width < 310
        let middle: CGFloat = width < 360 ? 56 : 74
        let gap: CGFloat = width < 360 ? 4 : 6
        if !stacked {
            HStack(spacing: gap) {
                Text(store.t("You give")).frame(maxWidth: .infinity)
                Text(store.t("Keep")).frame(width: middle)
                Text(store.t("You get")).frame(maxWidth: .infinity)
            }
            .font(.caption.bold())
            .textCase(.uppercase)
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
        }
        ForEach(Terrain.resources) { resource in
            if stacked {
                largeRow(resource)
            } else {
                HStack(spacing: gap) {
                    counter(resource, outgoing: true)
                    remainder(resource, named: false).frame(width: middle)
                    counter(resource, outgoing: false)
                }
            }
        }
    }

    @ViewBuilder private var summary: some View {
        if let proposalError {
            Text(proposalError).foregroundStyle(.secondary)
        } else if !giving {
            Text(store.t("You want {get}. What would others take?", ["get": cards(requested)]))
        } else if !asking {
            Text(store.t("You offer {give}. What would others give you?", ["give": cards(offered)]))
        } else {
            Text(store.t("You give {give} and get {get}.", ["give": cards(offered), "get": cards(requested)]))
        }
    }

    private var proposalError: String? {
        if Terrain.resources.contains(where: { offered[$0.id, default: 0] > 0 && requested[$0.id, default: 0] > 0 }) {
            return store.t("You can't give and ask for the same resource.")
        }
        if !offered.allSatisfy({ game.hand[$0.key, default: 0] >= $0.value }) { return store.t("You don't have what you're offering.") }
        if game.trade != nil && !(giving && asking) { return store.t("The offer must give and ask for something.") }
        if let trade = game.trade, Terrain.resources.allSatisfy({ resource in
            offered[resource.id, default: 0] == trade.get[resource.id, default: 0] &&
            requested[resource.id, default: 0] == trade.give[resource.id, default: 0]
        }) { return store.t("Change the quantities to make a counteroffer.") }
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

    // Remaining inventory excludes requested cards, which haven't arrived yet.
    private func remainder(_ resource: Terrain, named: Bool) -> some View {
        let count = max(0, game.hand[resource.id, default: 0] - offered[resource.id, default: 0])
        let name = store.t(resource.name)
        return HStack(spacing: named ? 8 : 3) {
            Group {
                if let art = ThemeArt.resource(resource, theme: theme) {
                    Image(uiImage: art).resizable().scaledToFit()
                } else {
                    Image(systemName: resource.icon).resizable().scaledToFit()
                }
            }
            .frame(width: named ? 38 : 31, height: 36)
            if named {
                Text(name).font(.headline)
                Spacer(minLength: 0)
                Text(store.t("Keep")).font(.subheadline)
            }
            Text(count.formatted()).font(.subheadline.monospacedDigit().bold())
                .lineLimit(1).minimumScaleFactor(0.8)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(name + " · " + store.t("Keep"))
        .accessibilityValue(count.formatted())
        .accessibilityIdentifier("trade-keep-" + resource.id)
    }

    private func largeRow(_ resource: Terrain) -> some View {
        VStack(spacing: 6) {
            remainder(resource, named: true)
            Text(store.t("You give")).font(.subheadline)
            counter(resource, outgoing: true)
            Text(store.t("You get")).font(.subheadline)
            counter(resource, outgoing: false)
            Divider().padding(.top, 6)
        }
    }

    private func counter(_ resource: Terrain, outgoing: Bool) -> some View {
        let key = resource.id
        let amounts = outgoing ? $offered : $requested
        let value = amounts.wrappedValue[key, default: 0]
        let maximum = outgoing ? game.hand[key, default: 0] : game.resourceStock
        let conflict = (outgoing ? requested : offered)[key, default: 0] > 0
        let name = (outgoing ? store.t("You give") : store.t("You get")) + " · " + store.t(resource.name)
        let identifier = (outgoing ? "trade-give-" : "trade-get-") + key
        return HStack(spacing: 0) {
            Button {
                amounts.wrappedValue[key] = max(0, amounts.wrappedValue[key, default: 0] - 1)
            } label: {
                Image(systemName: "minus").frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .disabled(value == 0)
            .opacity(value == 0 ? 0.26 : 1)
            .accessibilityLabel(name + " −")
            .accessibilityValue(value.formatted())
            .accessibilityIdentifier(identifier + "-minus")
            Text(value.formatted())
                .font(.body.monospacedDigit().bold())
                .lineLimit(1).minimumScaleFactor(0.75)
                .frame(maxWidth: .infinity)
                .foregroundStyle(.primary)
                .accessibilityHidden(true)
            Button {
                guard !conflict, amounts.wrappedValue[key, default: 0] < maximum else { return }
                amounts.wrappedValue[key, default: 0] += 1
            } label: {
                Image(systemName: "plus").frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .disabled(value >= maximum || conflict)
            .opacity(value >= maximum || conflict ? 0.26 : 1)
            .accessibilityLabel(name + " +")
            .accessibilityValue(value.formatted())
            .accessibilityIdentifier(identifier)
        }
        .font(.subheadline.bold())
        .buttonStyle(.borderless)
        .background(value > 0 ? Color.accentColor.opacity(0.14) : Color.secondary.opacity(0.09),
                    in: RoundedRectangle(cornerRadius: 9))
    }

    private func act(_ type: String, _ values: [String: Any] = [:]) {
        if store.action(type, values) { done() }
    }
}
