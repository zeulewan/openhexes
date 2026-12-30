#if OPENHEXES_PREVIEWS
import SwiftUI

/// One draft for the whole table. The fan, the editor and the action bar never
/// each keep their own version of a payment. Only confirmation sends it.
@MainActor @Observable
final class PreviewDeal {
    typealias Goods = [String: Int]
    var give: Goods = [:]
    var get: Goods = [:]
    private(set) var quick = false
    private var playerDraft: (give: Goods, get: Goods)?
    var bank = false
    var editing = false
    private var started = false
    var discarded: Goods = [:]

    var given: Int { give.values.reduce(0, +) }
    var wanted: Int { self.get.values.reduce(0, +) }
    var removed: Int { discarded.values.reduce(0, +) }
    var empty: Bool { given + wanted == 0 }

    func prepare(_ game: Game) {
        guard !started else { return }
        started = true
        if let trade = game.trade {
            if trade.from != game.seat {
                give = trade.get
                for (key, count) in give { give[key] = min(count, game.hand[key, default: 0]) }
                get = trade.give
            }
        } else if !game.main && game.canBankTrade {
            selectBank(true)
        }
    }

    func clear() {
        give = [:]
        get = [:]
        discarded = [:]
    }

    func selectBank(_ enabled: Bool) {
        guard bank != enabled else { return }
        bank = enabled
        guard bank else {
            give = playerDraft?.give ?? [:]
            get = playerDraft?.get ?? [:]
            playerDraft = nil
            return
        }
        playerDraft = (give, get)
        clear()
    }

    /// Quick uses the same two trays. Entering it collapses each side to a
    /// single card in hand order, including drafts carried from older layouts.
    func setQuick(_ enabled: Bool) {
        quick = enabled
        guard quick, !bank else { return }
        give = firstCard(in: give)
        get = firstCard(in: self.get)
    }

    private func firstCard(in goods: Goods) -> Goods {
        guard let item = Terrain.resources.first(where: { goods[$0.id, default: 0] > 0 }) else { return [:] }
        return [item.id: 1]
    }

    /// Ratios belong to the payment, not the item being collected. Present
    /// only legal payments, ordered by cost, breaking ties in hand order.
    func payments(for order: Terrain, in game: Game) -> [Terrain] {
        guard game.canBankTrade, game.bank[order.id, default: 0] > 0 else { return [] }
        return Terrain.resources.filter { item in
            item != order && game.hand[item.id, default: 0] >= game.ratios[item.id, default: 4]
        }.sorted { game.ratios[$0.id, default: 4] < game.ratios[$1.id, default: 4] }
    }

    func exchange(_ order: Terrain, paying item: Terrain, in game: Game) {
        guard bank, payments(for: order, in: game).contains(item) else { return }
        give = [item.id: game.ratios[item.id, default: 4]]
        get = [order.id: 1]
    }

    private func canEditOffer(_ game: Game) -> Bool {
        guard game.phase == "main", !game.paused else { return false }
        guard let trade = game.trade else { return game.main && !editing }
        let reply = trade.response(from: game.seat)
        return editing && trade.to.contains(game.seat) && reply != .accept && reply != .counter
    }

    func canRequest(_ item: Terrain, _ game: Game) -> Bool {
        if bank { return !payments(for: item, in: game).isEmpty }
        return canEditOffer(game) && give[item.id, default: 0] == 0 && self.get[item.id, default: 0] < game.resourceStock
    }

    func request(_ item: Terrain, _ game: Game) {
        guard canRequest(item, game) else { return }
        if bank {
            if let payment = payments(for: item, in: game).first { exchange(item, paying: payment, in: game) }
        } else if quick {
            get = [item.id: 1]
        } else {
            get[item.id, default: 0] += 1
        }
    }

    func canAddFromHand(_ item: Terrain, _ game: Game) -> Bool {
        let held = game.hand[item.id, default: 0]
        if game.pendingDiscard > 0 {
            return removed < game.pendingDiscard && discarded[item.id, default: 0] < held
        }
        guard !bank && canEditOffer(game) && self.get[item.id, default: 0] == 0 else { return false }
        return give[item.id, default: 0] < (quick ? min(held, 1) : held)
    }

    func addFromHand(_ item: Terrain, _ game: Game) {
        guard canAddFromHand(item, game) else { return }
        if game.pendingDiscard > 0 {
            discarded[item.id, default: 0] += 1
        } else if quick {
            give = [item.id: 1]
        } else {
            give[item.id, default: 0] += 1
        }
    }

    func subtractFromHand(_ item: Terrain, _ game: Game) {
        guard !bank, game.trade == nil || editing else { return }
        reduce(item, from: game.pendingDiscard > 0 ? \.discarded : \.give)
    }

    func reduce(_ item: Terrain, from path: ReferenceWritableKeyPath<PreviewDeal, Goods>) {
        let count = self[keyPath: path][item.id, default: 0]
        self[keyPath: path][item.id] = count > 1 ? count - 1 : nil
    }

    // Fill only the outstanding picks, sampling individual cards without replacement.
    func completeDiscard(_ game: Game) -> Goods {
        var chosen = discarded
        var available = [String]()
        for item in Terrain.resources {
            let left = game.hand[item.id, default: 0] - chosen[item.id, default: 0]
            available += Array(repeating: item.id, count: max(0, left))
        }
        for id in available.shuffled().prefix(max(0, game.pendingDiscard - removed)) { chosen[id, default: 0] += 1 }
        return chosen
    }

    func status(_ game: Game) -> String? {
        if game.pendingDiscard > 0 {
            guard removed <= game.pendingDiscard,
                  discarded.allSatisfy({ game.hand[$0.key, default: 0] >= $0.value }) else { return "Check your hand" }
            return removed == game.pendingDiscard ? nil : "Choose \(game.pendingDiscard - removed) more"
        }
        guard bank ? game.canBankTrade : canEditOffer(game) else { return "Trade unavailable" }
        guard give.allSatisfy({ game.hand[$0.key, default: 0] >= $0.value }) else { return "Check your hand" }
        guard !give.contains(where: { $0.value > 0 && get[$0.key, default: 0] > 0 }) else { return "Choose different resources" }
        if bank {
            guard let order = Terrain.resources.first(where: { self.get[$0.id] == 1 }), wanted == 1 else {
                return Terrain.resources.contains { !payments(for: $0, in: game).isEmpty } ? "Choose a card" : "No exchange available"
            }
            guard game.bank[order.id, default: 0] > 0 else { return "Out of stock" }
            guard let item = payments(for: order, in: game).first(where: { give[$0.id] == game.ratios[$0.id, default: 4] }),
                  given == game.ratios[item.id, default: 4] else { return "Check payment" }
        } else if quick && (given != 1 || wanted != 1) {
            return given == 0 ? "Choose one to give" : "Choose one to get"
        } else if let trade = game.trade {
            guard given > 0 && wanted > 0 else { return "Choose both sides" }
            if Terrain.resources.allSatisfy({ item in
                give[item.id, default: 0] == trade.get[item.id, default: 0] && get[item.id, default: 0] == trade.give[item.id, default: 0]
            }) { return "Change the offer" }
        } else if empty { return "Pick a card" }
        return nil
    }

    // The host may have cancelled the offer, or hotseat may have passed the
    // same offer to the next recipient since the last render.
    private func currentGame(_ displayed: Game, _ store: GameStore) -> Game? {
        let state = store.snapshot
        guard !state.reconnecting, state.awaitingMove != true, state.spectating != true,
              let game = state.game, !game.paused, game.seat == displayed.seat, game.turn == displayed.turn,
              game.phase == displayed.phase, game.pendingDiscard == displayed.pendingDiscard,
              game.trade?.id == displayed.trade?.id else { return nil }
        return game
    }

    func respond(accept: Bool, to displayed: Game, in store: GameStore) -> Bool {
        guard let game = currentGame(displayed, store), let trade = game.trade, trade.to.contains(game.seat),
              trade.response(from: game.seat) == displayed.trade?.response(from: game.seat),
              trade.counter(from: game.seat)?.id == displayed.trade?.counter(from: game.seat)?.id else { return false }
        var terms: [String: Any] = ["accept": accept, "tradeId": trade.id]
        if let counter = trade.counter(from: game.seat) { terms["counterId"] = counter.id }
        return store.action("respondTrade", terms)
    }

    func confirm(_ displayed: Game, _ store: GameStore) -> Bool {
        guard let game = currentGame(displayed, store), status(game) == nil else { return false }
        if game.pendingDiscard > 0 {
            return store.action("discard", ["res": discarded])
        }
        if bank {
            guard game.canBankTrade, let payment = give.first(where: { $0.value > 0 }),
                  let order = get.first(where: { $0.value > 0 }) else { return false }
            return store.action("bankTrade", ["give": payment.key, "get": order.key, "turn": game.turn])
        }
        var terms: [String: Any] = ["give": give, "get": get]
        if let trade = game.trade {
            terms["tradeId"] = trade.id
            return store.action("counterTrade", terms)
        }
        return game.main && store.action("proposeTrade", terms)
    }
}

struct PreviewDealBar: View {
    let game: Game
    let store: GameStore
    let draft: PreviewDeal
    let close: () -> Void

    private var discard: Bool { game.pendingDiscard > 0 }
    private var label: String {
        if discard { return store.t("Discard {n}", ["n": game.pendingDiscard]) }
        if draft.bank { return store.t("Exchange") }
        if game.trade != nil { return store.t("Send counteroffer") }
        return draft.given == 0 || draft.wanted == 0 ? "Send open offer" : store.t("Send offer")
    }

    private var back: some View {
        PreviewActionBack(label: store.t("Back"), action: close)
            .accessibilityIdentifier("trade-back")
    }

    var body: some View {
        if let trade = game.trade, !draft.editing {
            HStack(spacing: 6) {
                back
                Spacer(minLength: 0)
                if trade.from == game.seat {
                    Button {
                        if store.action("cancelTrade", ["tradeId": trade.id]) { close() }
                    } label: {
                        Text(store.t("Cancel offer")).padding(.horizontal, 16).frame(minHeight: 44)
                            .foregroundStyle(.white).background(Color(hex: "9f301a"), in: Capsule())
                    }.accessibilityIdentifier("trade-cancel")
                } else if let answer = trade.response(from: game.seat), answer == .accept || answer == .counter {
                    Button(store.t("Withdraw")) {
                        if draft.respond(accept: false, to: game, in: store) { close() }
                    }
                    .frame(minHeight: 44)
                    .accessibilityIdentifier("trade-withdraw")
                }
            }.font(.headline).buttonStyle(.plain)
        } else {
            let status = draft.status(game)
            HStack(spacing: discard ? 10 : 6) {
                if !discard { back }
                Button {
                    draft.clear()
                } label: {
                    Label(store.t("Clear"), systemImage: "arrow.counterclockwise")
                        .lineLimit(1).minimumScaleFactor(0.8)
                        .frame(minWidth: 87, minHeight: 46)
                }
                .disabled(draft.empty && draft.removed == 0)
                .accessibilityIdentifier("table-clear")
                Button {
                    if draft.confirm(game, store) { close() }
                } label: {
                    Text(status ?? label)
                        .lineLimit(2).minimumScaleFactor(0.8)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 8)
                        .contentTransition(.numericText())
                        .frame(maxWidth: .infinity, minHeight: 48)
                        .foregroundStyle(.white)
                        .background(Color(hex: status == nil ? "9f301a" : "76604c"), in: Capsule())
                }
                .disabled(status != nil)
                .accessibilityIdentifier(discard ? "discard-confirm" : "trade-send")
            }
            .font(.system(size: 16, weight: .bold, design: .rounded))
            .buttonStyle(.plain)
        }
    }
}
#endif
