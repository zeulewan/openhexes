#if OPENHEXES_PREVIEWS
import SwiftUI

enum TradeConcept: String, CaseIterable {
    case cards = "Cards", tide = "Tide", quick = "Quick"
}

/// One draft for the whole table. The fan, the editor and the action bar never
/// each keep their own version of a payment. Only an explicit confirmation
/// sends it to the in-memory engine.
@MainActor @Observable
final class PreviewDeal {
    typealias Goods = [String: Int]
    var give: Goods = [:]
    var get: Goods = [:]
    var recipient: Int?
    private var playerDraft: (give: Goods, get: Goods)?
    var bank = false
    var editing = false
    var started = false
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
            selectBank(true, game)
        }
    }

    func clear() {
        give = [:]
        get = [:]
        discarded = [:]
    }

    func selectBank(_ enabled: Bool, _ game: Game) {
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
        if let payment = Terrain.resources.first(where: { canPayBank($0, game) }) {
            payBank(payment, game)
        }
    }

    func canPayBank(_ item: Terrain, _ game: Game) -> Bool {
        game.hand[item.id, default: 0] >= game.ratios[item.id, default: 4]
    }

    func payBank(_ item: Terrain, _ game: Game) {
        guard canPayBank(item, game) else { return }
        give = [item.id: game.ratios[item.id, default: 4]]
        get[item.id] = nil
    }

    func canRequest(_ item: Terrain, _ game: Game) -> Bool {
        guard give[item.id, default: 0] == 0 else { return false }
        return bank ? game.bank[item.id, default: 0] > 0 : get[item.id, default: 0] < game.resourceStock
    }

    func request(_ item: Terrain, _ game: Game) {
        guard canRequest(item, game) else { return }
        if bank { get = [item.id: 1] } else { get[item.id, default: 0] += 1 }
    }

    func addFromHand(_ item: Terrain, _ game: Game) {
        let held = game.hand[item.id, default: 0]
        if game.pendingDiscard > 0 {
            guard removed < game.pendingDiscard, discarded[item.id, default: 0] < held else { return }
            discarded[item.id, default: 0] += 1
        } else if bank {
            payBank(item, game)
        } else if get[item.id, default: 0] == 0, give[item.id, default: 0] < held {
            give[item.id, default: 0] += 1
        }
    }

    func reduce(_ item: Terrain, from path: ReferenceWritableKeyPath<PreviewDeal, Goods>) {
        let count = self[keyPath: path][item.id, default: 0]
        self[keyPath: path][item.id] = count > 1 ? count - 1 : nil
    }

    func status(_ game: Game) -> String? {
        if game.pendingDiscard > 0 {
            return removed == game.pendingDiscard ? nil : "Choose \(game.pendingDiscard - removed) more"
        }
        guard give.allSatisfy({ game.hand[$0.key, default: 0] >= $0.value }) else { return "Check your hand" }
        guard !give.contains(where: { $0.value > 0 && get[$0.key, default: 0] > 0 }) else { return "Choose different resources" }
        if bank {
            guard let item = Terrain.resources.first(where: { give[$0.id, default: 0] > 0 }),
                  given == game.ratios[item.id, default: 4] else { return "Choose a payment" }
            guard wanted == 1, let order = get.first(where: { $0.value == 1 }),
                  game.bank[order.key, default: 0] > 0 else { return "Pick a card from the bank" }
        } else if let trade = game.trade {
            guard given > 0 && wanted > 0 else { return "Choose both sides" }
            if Terrain.resources.allSatisfy({ item in
                give[item.id, default: 0] == trade.get[item.id, default: 0] && get[item.id, default: 0] == trade.give[item.id, default: 0]
            }) { return "Change the offer" }
        } else if empty { return "Pick a card" }
        return nil
    }

    func confirm(_ game: Game, _ store: GameStore) -> Bool {
        guard status(game) == nil else { return false }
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
        if let recipient { terms["to"] = [recipient] }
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
        if discard { return "Discard \(game.pendingDiscard)" }
        if draft.bank { return "Exchange" }
        if game.trade != nil { return "Send counteroffer" }
        return draft.given == 0 || draft.wanted == 0 ? "Send open offer" : "Send offer"
    }

    var body: some View {
        if let trade = game.trade, !draft.editing {
            HStack {
                Button("Back to board", action: close).frame(minHeight: 44)
                if trade.from == game.seat {
                    Spacer()
                    Button {
                        if store.action("cancelTrade", ["tradeId": trade.id]) { close() }
                    } label: {
                        Text("Cancel offer").padding(.horizontal, 16).frame(minHeight: 44)
                            .foregroundStyle(.white).background(Color(hex: "9f301a"), in: Capsule())
                    }.accessibilityIdentifier("trade-cancel")
                }
            }.font(.headline).buttonStyle(.plain)
        } else {
            HStack(spacing: 10) {
                Button {
                    draft.clear()
                } label: {
                    Label("Clear", systemImage: "arrow.counterclockwise").frame(minWidth: 87, minHeight: 46)
                }
                .disabled(draft.empty && draft.removed == 0)
                .accessibilityIdentifier("table-clear")
                Button {
                    if draft.confirm(game, store) { close() }
                } label: {
                    Text(draft.status(game) ?? label)
                        .contentTransition(.numericText())
                        .frame(maxWidth: .infinity, minHeight: 48)
                        .foregroundStyle(.white)
                        .background(Color(hex: draft.status(game) == nil ? "9f301a" : "76604c"), in: Capsule())
                }
                .disabled(draft.status(game) != nil)
                .accessibilityIdentifier(discard ? "discard-confirm" : "trade-send")
            }
            .font(.system(size: 16, weight: .bold, design: .rounded))
            .buttonStyle(.plain)
        }
    }
}
#endif
