import SwiftUI

// Only drafts live in view state. Once sent, both parties see the terms and
// responses from the same authoritative offer, including after reconnects.
struct TableDraft {
    typealias Goods = [String: Int]
    var bank = false
    var give: Goods = [:]
    var receive: Goods = [:]
    private(set) var suggestedPayment = false

    func payments(in game: Game, excluding order: String? = nil) -> [Terrain] {
        Terrain.resources.filter {
            $0.id != order && game.hand[$0.id, default: 0] >= game.ratios[$0.id, default: 4]
        }.sorted { game.ratios[$0.id, default: 4] < game.ratios[$1.id, default: 4] }
    }

    func limit(_ id: String, paying: Bool, in game: Game) -> Int {
        if bank && !paying {
            guard game.bank[id, default: 0] > 0, !payments(in: game, excluding: id).isEmpty else { return 0 }
            return suggestedPayment || give[id] == nil ? 1 : 0
        }
        let other = paying ? receive : give
        guard other[id, default: 0] == 0 else { return 0 }
        if !bank { return paying ? game.hand[id, default: 0] : game.resourceStock }
        let rate = game.ratios[id, default: 4]
        return game.hand[id, default: 0] >= rate ? rate : 0
    }

    mutating func adjust(_ id: String, paying: Bool, in game: Game, subtract: Bool = false) {
        let maximum = limit(id, paying: paying, in: game)
        var goods = paying ? give : receive
        let previous = goods[id, default: 0]
        if subtract {
            goods[id] = bank || previous <= 1 ? nil : previous - 1
        } else if maximum > 0 {
            if bank {
                goods = previous == maximum ? [:] : [id: maximum]
            } else {
                goods[id] = min(maximum, previous + 1)
            }
        }
        if paying {
            give = goods
            suggestedPayment = false
        } else {
            receive = goods
            // Preserve a payment picked by the player. A suggestion follows the order
            // until the player changes it, and never commits a trade by itself.
            if bank && (suggestedPayment || give.isEmpty) {
                if let order = receive.keys.first, let item = payments(in: game, excluding: order).first {
                    give = [item.id: game.ratios[item.id, default: 4]]
                    suggestedPayment = true
                } else {
                    give = [:]
                    suggestedPayment = false
                }
            }
        }
    }

    func valid(in game: Game) -> Bool {
        guard game.trade == nil, game.phase == "main", !give.isEmpty, !receive.isEmpty,
              give.allSatisfy({ $0.value > 0 && $0.value <= limit($0.key, paying: true, in: game) }),
              receive.allSatisfy({ $0.value > 0 && $0.value <= limit($0.key, paying: false, in: game) })
        else { return false }
        if !bank { return game.main }
        guard game.canBankTrade, give.count == 1, receive.count == 1, let item = give.first else { return false }
        return item.value == game.ratios[item.key, default: 4]
    }
}

extension MatchView {
    var offer: Game.Trade? {
        guard !showingTurnActions, game.phase == "main", store.snapshot.spectating != true,
              let trade = game.trade, trade.from == game.seat || trade.to.contains(game.seat) else { return nil }
        return trade
    }

    // An old tap must not act on a later offer, turn or hotseat handoff.
    var liveTradeGame: Game? {
        let state = store.snapshot
        guard !state.awaitingRoomReply, state.spectating != true, let live = state.game,
              !live.paused, live.phase == "main", live.seat == game.seat, live.turn == game.turn,
              live.trade?.id == game.trade?.id else { return nil }
        return live
    }

    func openTrade(bank: Bool = false, resource: Terrain? = nil) {
        guard let live = liveTradeGame else { return }
        selection = nil
        showingTurnActions = false
        guard live.trade == nil, live.main || live.canBankTrade else { return }
        draft = TableDraft(bank: bank || !live.main)
        if let resource { draft.adjust(resource.id, paying: true, in: live) }
        panel = .trade
    }

    private func submit() {
        guard let live = liveTradeGame, draft.valid(in: live) else { return }
        let sent: Bool
        if draft.bank, let payment = draft.give.keys.first, let order = draft.receive.keys.first {
            sent = store.action("bankTrade", ["give": payment, "get": order, "turn": live.turn])
        } else {
            sent = store.action("proposeTrade", ["give": draft.give, "get": draft.receive])
        }
        if sent { panel = nil }
    }

    var trading: Bool { (panel == .trade || offer != nil) && !store.snapshot.reconnecting }

    #if OPENHEXES_PREVIEWS
    var handPayment: HandPayment? {
        guard mobileTable, !landscape, trading else { return nil }
        return HandPayment(quantities: selectedGoods(paying: true), locked: offer != nil,
                           rates: draft.bank && offer == nil ? game.ratios : nil,
                           remaining: { item in
            draft.limit(item, paying: true, in: game) - draft.give[item, default: 0]
        }, remove: { item in
            draft.adjust(item, paying: true, in: game, subtract: true)
        })
    }
    #endif

    // Add only the choices above the existing hand. Its width, deck and
    // baseline stay constant for a draft, bank order or incoming offer.
    func orderStrip(height: CGFloat) -> some View {
        let gap: CGFloat = height < 104 ? 2 : 4
        let title = min(16, height * 0.14)
        let tabs = offer == nil ? min(38, height * 0.30) : 0
        return VStack(spacing: gap) {
            if offer == nil { tradeTabs.frame(height: tabs) }
            tradeTitle("You get").frame(height: title)
            goods(paying: false, height: height - title * 2 - tabs - gap * (offer == nil ? 3 : 2))
            paymentTitle.frame(height: title)
        }
        .frame(height: height)
        .buttonStyle(TradeCardStyle())
        .font(.system(size: height < 104 ? 11 : 13, weight: .bold, design: theme.heading))
        .disabled(store.snapshot.awaitingRoomReply)
    }

    func landscapePayment(_ item: Terrain) -> some View {
        tradeItem(item, paying: true, selected: selectedGoods(paying: true)[item.id, default: 0], height: 56)
            .frame(maxWidth: 44)
            .buttonStyle(TradeCardStyle())
    }

    func landscapeHand(height: CGFloat) -> some View {
        let reserve = min(55, max(26, (height - 45) / 2))
        return VStack(spacing: 0) {
            VStack(spacing: 2) {
                if trading {
                    if offer == nil { tradeTabs }
                    paymentTitle.frame(height: min(13, reserve * 0.25))
                }
            }.frame(height: reserve)
            hand.frame(height: max(32, height - reserve * 2))
            VStack(spacing: 2) {
                if trading {
                    tradeTitle("You get").frame(height: min(13, reserve * 0.25))
                    goods(paying: false, height: reserve * 0.75 - 2)
                }
            }.frame(height: reserve)
        }
        .frame(height: height)
        .font(.system(size: 11, weight: .bold, design: theme.heading))
    }

    func market(height: CGFloat) -> some View {
        let short = height < 195
        let row = min(52, height * 0.19)
        let gap: CGFloat = short ? 2 : 4
        let labelHeight = min(22, height * 0.079)
        let space = height - row - 2 * labelHeight - 4 * gap - (offer == nil ? row * 0.83 + gap : 0)
        return VStack(spacing: gap) {
            if offer == nil { tradeTabs.frame(height: row * 0.83) }
            paymentTitle.frame(height: labelHeight)
            goods(paying: true, height: space * 0.58)
            tradeTitle("You get").frame(height: labelHeight)
            goods(paying: false, height: space * 0.42)
            tradeFooter.frame(height: row)
                #if OPENHEXES_PREVIEWS
                // Keep the shared dice scene mounted when the offer replaces the turn controls.
                .transformAnchorPreference(key: PreviewDiceAnchors.self, value: .bounds) { anchors, row in
                    anchors[.actions] = row
                }
                #endif
        }
        .font(.system(size: short ? 12 : 15, weight: .bold, design: theme.heading))
        .foregroundStyle(theme.tableInk)
        .disabled(store.snapshot.awaitingRoomReply)
        .accessibilityElement(children: .contain)
    }

    private var tradeTabs: some View {
        HStack(spacing: 5) {
            if game.main {
                Button { draft = TableDraft() } label: {
                    Label(store.t("Players"), systemImage: "person.2")
                }
                .buttonStyle(TableButton(finish: draft.bank ? .brass : .inset))
                .accessibilityAddTraits(draft.bank ? [] : .isSelected)
                .accessibilityIdentifier("trade-players")
            }
            if game.canBankTrade {
                Button { draft = TableDraft(bank: true) } label: {
                    Label(store.t("Bank"), systemImage: "building.columns")
                }
                .buttonStyle(TableButton(finish: draft.bank ? .inset : .brass))
                .accessibilityAddTraits(draft.bank ? .isSelected : [])
                .accessibilityIdentifier("trade-bank")
            }
            if !game.bankPassSeats.isEmpty {
                Menu {
                    ForEach(game.players.filter { game.bankPassSeats.contains($0.id) }) { seat in
                        Button(seat.name) {
                            guard liveTradeGame?.bankPassSeats.contains(seat.id) == true else { return }
                            panel = nil
                            store.passBank(seat.id)
                        }
                    }
                } label: { Image(systemName: "arrowshape.turn.up.forward.fill") }
                .frame(width: 44)
                .accessibilityLabel(store.t("Bank trades outside your turn"))
            }
        }
    }

    @ViewBuilder private var paymentTitle: some View {
        if offer == nil && draft.bank && draft.payments(in: game).isEmpty {
            Text(store.t("Not enough resources for a bank trade."))
                .lineLimit(1).minimumScaleFactor(0.7)
                .foregroundStyle(theme.skeuomorphic ? Color(hex: "ffb19a") : Color.red)
                .accessibilityIdentifier("bank-shortfall")
        } else if let tip = bankTip {
            Text(tip).lineLimit(1).minimumScaleFactor(0.7).accessibilityIdentifier("bank-tip")
        } else {
            tradeTitle("You give")
        }
    }

    private var bankTip: String? {
        guard offer == nil, draft.bank, bankHelp,
              let item = Terrain.resources.first(where: { draft.receive[$0.id] == 1 }) else { return nil }
        func name(_ item: Terrain) -> String {
            let word = store.t(item.name)
            return store.language == "en" ? word.lowercased() : word
        }
        let prices = draft.payments(in: game, excluding: item.id).map { "\(game.ratios[$0.id, default: 4]) " + name($0) }
        guard !prices.isEmpty else { return nil }
        let options = prices.formatted(.list(type: .or).locale(Locale(identifier: store.language)))
        return store.t("Give {payment} for 1 {resource}.", ["payment": options, "resource": name(item)])
    }

    private func tradeTitle(_ label: String) -> some View {
        HStack {
            Rectangle().opacity(0.38).frame(height: 0.5)
            Text(store.t(label)).lineLimit(1).minimumScaleFactor(0.7).layoutPriority(1)
            Rectangle().opacity(0.38).frame(height: 0.5)
        }
    }

    private func goods(paying: Bool, height: CGFloat) -> some View {
        let selected = selectedGoods(paying: paying)
        return HStack(spacing: paying ? 0 : 5) {
            ForEach(Array(Terrain.resources.enumerated()), id: \.element.id) { index, item in
                tradeItem(item, paying: paying, selected: selected[item.id] ?? 0, height: height)
                    .rotationEffect(.degrees(paying && theme.skeuomorphic ? Double(index - 2) * 2 : 0))
            }
        }
        .frame(height: height)
        .buttonStyle(TradeCardStyle())
    }

    private func selectedGoods(paying: Bool) -> TableDraft.Goods {
        guard let trade = offer else { return paying ? draft.give : draft.receive }
        return paying == (trade.from == game.seat) ? trade.give : trade.get
    }

    private func tradeItem(_ item: Terrain, paying: Bool, selected: Int, height: CGFloat) -> some View {
        let id = item.id
        let held = game.hand[id, default: 0]
        let editable = offer == nil
        let available = draft.limit(id, paying: paying, in: game)
        let name = store.t(item.name)
        let direction = paying ? "−" : "+"
        let badge = "\(direction)\(selected)"
        let label = paying ? "hand-" : "request-"
        let face = Group {
            if paying {
                ResourceCard(resource: item, count: held, accessibilityName: name, compact: compactControls)
                    .overlay(RoundedRectangle(cornerRadius: 4).strokeBorder(Color(hex: "ffdc7c"), lineWidth: selected > 0 ? 2 : 0))
                    .opacity(held == 0 && selected == 0 ? 0.51 : 1)
            } else {
                resourceImage(item).padding(height * 0.15)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .tableSurface(active: selected > 0)
                    .opacity(selected > 0 || (editable && available > 0) ? 1 : 0.44)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .contentShape(Rectangle())
        return ZStack(alignment: .topTrailing) {
            Button {
                draft.adjust(id, paying: paying, in: game)
            } label: { face }
            .disabled(!editable || available == 0 || (!draft.bank && selected >= available))
            .accessibilityLabel(store.t(paying ? "You give" : "You get") + " " + name)
            .accessibilityValue((paying ? "\(held), " : "") + badge)
            .accessibilityIdentifier(label + id)
            if selected > 0 {
                Button {
                    draft.adjust(id, paying: paying, in: game, subtract: true)
                } label: {
                    Text(badge)
                        .foregroundStyle(.white)
                        .padding(.horizontal, 5).padding(.vertical, 1)
                        .background(Color(hex: paying ? "ac3016" : "285627"), in: RoundedRectangle(cornerRadius: 5))
                        .overlay(RoundedRectangle(cornerRadius: 5).strokeBorder(.white.opacity(0.88)))
                        .frame(minWidth: 30, minHeight: min(26, height / 2), alignment: .topTrailing)
                        .contentShape(Rectangle())
                }
                .disabled(!editable)
                .accessibilityHidden(!editable)
                .accessibilityLabel(name + " −")
                .accessibilityIdentifier(label + "minus-" + id)
            } else if paying && editable {
                Text(draft.bank ? "\(game.ratios[id, default: 4]):1" : "+")
                    .foregroundStyle(Color(hex: "3b1b09"))
                    .padding(.horizontal, 5).padding(.vertical, 1)
                    .background(Color(hex: "ffe0a3"), in: Capsule())
                    .opacity(available > 0 ? 1 : 0.62)
                    .frame(maxWidth: .infinity)
                    .allowsHitTesting(false)
            }
        }
        .font(.system(size: height < 56 ? 11 : 14, weight: .heavy, design: .rounded))
    }

    @ViewBuilder var tradeFooter: some View {
        if let trade = offer {
            if trade.from == game.seat {
                Button(store.tableText("Withdraw offer")) {
                    guard liveTradeGame != nil else { return }
                    store.action("cancelTrade", ["tradeId": trade.id])
                }
                .buttonStyle(TableButton(finish: .rust))
                .accessibilityIdentifier("trade-cancel")
            } else {
                Button(store.tableText("Back to your hand")) { showingTurnActions = true }
                    .buttonStyle(TableButton(finish: .rust))
                    .accessibilityIdentifier("trade-back")
            }
        } else {
            HStack(spacing: 5) {
                Button(store.t("Back")) { panel = nil }
                    .accessibilityIdentifier("trade-back")
                Button(store.t("Clear")) { draft = TableDraft(bank: draft.bank) }
                    .disabled(draft.give.isEmpty && draft.receive.isEmpty)
                    .accessibilityIdentifier("trade-clear")
                Button(draft.bank ? store.t("Exchange") : store.tableText("Offer trade"), action: submit)
                    .buttonStyle(TableButton(finish: .rust))
                    .disabled(!draft.valid(in: game))
                    .accessibilityIdentifier(draft.bank ? "bank-trade" : "trade-send")
            }
            .buttonStyle(TableButton())
        }
    }
}

// Locked terms must stay fully legible, including the quantity badges.
private struct TradeCardStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.opacity(configuration.isPressed ? 0.8 : 1)
    }
}
