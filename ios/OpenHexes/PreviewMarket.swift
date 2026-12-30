#if OPENHEXES_PREVIEWS
import SwiftUI

/// Read-only trade amounts. The caller supplies full spoken terms from the
/// local player's perspective, including for counteroffers.
struct TradeGoods: View {
    let title: String
    let amounts: [String: Int]
    let size: CGFloat
    @Environment(\.gameTheme) private var theme

    var body: some View {
        let goods = Terrain.resources.filter { amounts[$0.id, default: 0] > 0 }
        let side = goods.count > 3 ? size * 0.84 : size
        HStack(spacing: 4) {
            Text(title)
            ForEach(goods) { item in
                HStack(spacing: 1) {
                    Text(amounts[item.id, default: 0].formatted()).monospacedDigit().bold()
                    Group {
                        if let image = ThemeArt.resource(item, theme: theme) {
                            Image(uiImage: image).resizable().interpolation(.high).scaledToFit()
                        } else {
                            Image(systemName: item.icon).resizable().scaledToFit()
                        }
                    }.frame(width: side, height: side)
                }
            }
        }
    }
}

/// The editor lives entirely inside the board. The player's real hand remains
/// the source of cards, including when reviewing or revising an incoming offer.
struct PreviewMarket: View {
    let game: Game
    let store: GameStore
    let cards: ([String: Int]) -> String
    let close: () -> Void
    @AppStorage(BeginnerModeSetting.key) private var beginnerMode = false
    @Environment(PreviewSession.self) private var session
    @Environment(\.gameTheme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var draft: PreviewDeal { session.deal }
    private var ink: Color { Color(hex: "3b2518") }
    private var rust: Color { Color(hex: "9d301d") }
    private var green: Color { Color(hex: "285843") }
    private var parchment: Color { Color(hex: "ffefd0") }
    private var motion: Animation? { reduceMotion ? nil : .snappy(duration: 0.27) }
    private var discarding: Bool { game.pendingDiscard > 0 }
    private var responses: Bool { game.trade?.from == game.seat }

    var body: some View {
        GeometryReader { frame in
            let compact = frame.size.height < 412 || frame.size.width < 350
            ZStack {
                Color.black.opacity(0.27).contentShape(Rectangle()).onTapGesture { close() }
                VStack(spacing: 0) {
                    header
                    ViewThatFits(in: .vertical) {
                        editor(compact).fixedSize(horizontal: false, vertical: true)
                        ScrollView { editor(compact) }.scrollBounceBehavior(.basedOnSize)
                    }
                }
                .frame(maxWidth: 478)
                .background(LinearGradient(colors: [Color(hex: "fffaea"), parchment], startPoint: .top, endPoint: .bottom))
                .clipShape(RoundedRectangle(cornerRadius: 20))
                .overlay(RoundedRectangle(cornerRadius: 20).strokeBorder(.white.opacity(0.75), lineWidth: 1))
                .shadow(color: .black.opacity(0.32), radius: 9, y: 4)
                .padding(.horizontal, 10).padding(.vertical, 5)
            }
            .clipped()
        }
        .font(.system(size: 14, weight: .semibold, design: .rounded))
        .lineLimit(1).minimumScaleFactor(0.82)
        .foregroundStyle(ink)
        .tint(rust)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("hand-first-panel")
        .buttonStyle(.plain)
        .onAppear { draft.prepare(game) }
        .accessibilityAction(.escape) { close() }
    }

    private func editor(_ compact: Bool) -> some View {
        contents(compact: compact)
            .padding(.horizontal, compact ? 8 : 12)
            .padding(.vertical, compact ? 4 : 8)
            .frame(maxWidth: .infinity)
    }

    @ViewBuilder private func contents(compact: Bool) -> some View {
        if discarding {
            discard
        } else if let trade = game.trade, responses {
            replies(trade)
        } else if let trade = game.trade, !draft.editing {
            incoming(trade)
        } else {
            VStack(spacing: compact ? 4 : 8) {
                if draft.bank {
                    bank
                } else {
                    requestRow(compact)
                    trays
                        .accessibilityElement(children: .contain)
                        .accessibilityLabel(summary)
                        .accessibilityIdentifier("trade-terms")
                    if !draft.editing && !draft.empty && (draft.given == 0 || draft.wanted == 0) {
                        Text(store.t("Open to offers")).font(.footnote)
                    }
                }
            }
        }
    }

    private var header: some View {
        Group {
            if discarding {
                HStack(spacing: 4) {
                    title(store.t("Discard {n}", ["n": game.pendingDiscard]))
                    Spacer()
                    if game.hasDiscardCountdown {
                        DiscardCountdown(game: game, label: store.t("Discard timer"))
                    }
                    Button(action: close) {
                        Image(systemName: "xmark").font(.body.weight(.semibold))
                            .frame(width: 44, height: 44).contentShape(Rectangle())
                    }.accessibilityLabel(store.t("Close")).accessibilityIdentifier("table-close")
                }
                .padding(.leading, 9)
            } else if let trade = game.trade {
                HStack(spacing: 4) {
                    if draft.editing {
                        Button { draft.editing = false } label: {
                            Image(systemName: "chevron.left").frame(width: 36, height: 44)
                        }.accessibilityLabel("Review original offer")
                    }
                    title(responses ? store.t("Replies") : (draft.editing ? store.t("Counteroffer") : sender(trade.from)))
                        .lineLimit(1).minimumScaleFactor(0.65)
                    Spacer()
                }
                .padding(.horizontal, 9)
            } else {
                HStack(spacing: 0) {
                    if game.main {
                        Button { draft.selectBank(false) } label: {
                            tab(store.t("Players"), "person.2.fill", !draft.bank)
                        }.accessibilityIdentifier("table-players")
                    }
                    if game.canBankTrade {
                        Button { draft.selectBank(true) } label: {
                            tab(store.t("Bank"), "building.columns.fill", draft.bank)
                        }.accessibilityIdentifier("table-bank")
                    }
                }
            }
        }
        .frame(minHeight: 44)
        .foregroundStyle(parchment)
        .background(ink)
    }

    private func title(_ text: String) -> some View {
        Text(text).font(.system(size: 19, weight: .bold, design: .serif)).padding(.leading, 5)
    }

    private func sender(_ seat: Int) -> String {
        game.players.first { $0.id == seat }?.name ?? "Player"
    }

    private func tab(_ name: String, _ icon: String, _ selected: Bool) -> some View {
        HStack(spacing: 5) {
            Image(systemName: icon).font(.caption)
            Text(name)
        }
        .frame(minWidth: 0, maxWidth: .infinity, minHeight: 38)
        .foregroundStyle(selected ? ink : parchment)
        .background(selected ? parchment : .clear, in: Capsule())
        .padding(4)
        .contentShape(Rectangle())
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private var summary: String {
        if draft.bank { return "" }
        if draft.empty { return "" }
        if draft.editing && (draft.given == 0 || draft.wanted == 0) { return "" }
        return offerSummary(giving: draft.give, receiving: draft.get)
    }

    private func offerSummary(giving: PreviewDeal.Goods, receiving: PreviewDeal.Goods) -> String {
        if !giving.values.contains(where: { $0 > 0 }) {
            return store.t("You want {get}. What would others take?", ["get": cards(receiving)])
        }
        if !receiving.values.contains(where: { $0 > 0 }) {
            return store.t("You offer {give}. What would others give you?", ["give": cards(giving)])
        }
        return store.t("You give {give} and get {get}.", ["give": cards(giving), "get": cards(receiving)])
    }

    private func art(_ item: Terrain) -> some View {
        Group {
            if let image = ThemeArt.resource(item, theme: theme) {
                Image(uiImage: image).resizable().interpolation(.high).scaledToFit()
            } else { Image(systemName: item.icon).resizable().scaledToFit() }
        }.accessibilityHidden(true)
    }

    private func requestRow(_ compact: Bool) -> some View {
        HStack(spacing: 4) {
            ForEach(Terrain.resources) { item in
                let allowed = draft.canRequest(item, game)
                let selected = draft.get[item.id, default: 0] > 0
                Button {
                    withAnimation(motion) { draft.request(item, game) }
                } label: {
                    VStack(spacing: 3) {
                        PreviewCardFace(resource: item)
                            .aspectRatio(2.0 / 3, contentMode: .fit)
                            .frame(height: compact ? 63 : 74)
                            .shadow(color: ink.opacity(0.28), radius: 1.5, y: 2)
                            .offset(y: selected ? -3 : 0)
                            .saturation(allowed ? 1 : 0).opacity(allowed ? 1 : 0.36)
                        if draft.bank {
                            // A port discounts what the player gives, even if
                            // this resource cannot currently be requested.
                            Text("\(game.ratios[item.id, default: 4]):1")
                                .font(.caption.bold()).monospacedDigit()
                                .foregroundStyle(ink)
                        }
                    }
                    .frame(maxWidth: .infinity).padding(.vertical, 4)
                    .background(selected ? green.opacity(0.15) : .clear, in: RoundedRectangle(cornerRadius: 9))
                    .contentShape(Rectangle())
                }
                .accessibilityLabel(store.t("You get") + " " + store.t(item.name))
                .accessibilityIdentifier("trade-get-" + item.id)
                .disabled(!allowed)
                .accessibilityValue(priceLabel(item))
                .accessibilityHint(draft.bank ? store.t("You give") + " \(game.ratios[item.id, default: 4]) " + store.t(item.name) + " : 1" : "")
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
    }

    private var trays: some View {
        HStack(spacing: 6) {
            tray(store.t("You give"), goods: draft.give, tint: rust, hint: "Tap your hand", path: \.give)
            Image(systemName: "arrow.right").font(.footnote.bold())
            tray(store.t("You get"), goods: draft.get, tint: green, hint: "Tap above", path: \.get)
        }
    }

    private func tray(_ label: String, goods: PreviewDeal.Goods, tint: Color, hint: String,
                      path: ReferenceWritableKeyPath<PreviewDeal, PreviewDeal.Goods>) -> some View {
        VStack(spacing: 0) {
            Text(label).foregroundStyle(tint).font(.subheadline.bold()).padding(.top, 5)
            if goods.values.contains(where: { $0 > 0 }) {
                selections(goods, path)
            } else {
                Text(hint).font(.footnote).foregroundStyle(ink.opacity(0.74)).frame(height: 48)
            }
        }
        .frame(maxWidth: .infinity)
        .background(tint.opacity(0.08), in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(tint.opacity(0.4), style: StrokeStyle(lineWidth: 1, dash: [4, 3])))
    }

    private func selections(_ goods: PreviewDeal.Goods, _ path: ReferenceWritableKeyPath<PreviewDeal, PreviewDeal.Goods>) -> some View {
        let chosen = Terrain.resources.filter { goods[$0.id, default: 0] > 0 }
        return HStack(spacing: 0) {
            ForEach(chosen) { item in
                let count = goods[item.id, default: 0]
                Button {
                    withAnimation(motion) { draft.reduce(item, from: path) }
                } label: {
                    ZStack(alignment: .topTrailing) {
                        art(item).frame(width: 26, height: 26).padding(.top, 6)
                        Text("\(count)").font(.caption.bold()).foregroundStyle(.white)
                            .frame(minWidth: 16, minHeight: 16).background(ink, in: Circle()).contentTransition(.numericText())
                    }
                    .overlay(alignment: .bottomLeading) {
                        Image(systemName: "minus.circle.fill").foregroundStyle(.white, rust).offset(x: -5, y: 2)
                    }
                    .frame(maxWidth: 48, minHeight: 48).contentShape(Rectangle())
                }
                .accessibilityLabel("Remove one " + store.t(item.name))
                .accessibilityValue(count.formatted())
                .accessibilityIdentifier("remove-" + (path == \.get ? "get-" : "give-") + item.id)
                .transition(.scale(scale: 0.5, anchor: path == \.get ? .top : .bottom).combined(with: .opacity))
            }
        }
    }

    private func payment(_ item: Terrain, selected: Bool) -> Terrain? {
        let choices = draft.payments(for: item, in: game)
        if selected, let picked = choices.first(where: { draft.give[$0.id, default: 0] > 0 }) { return picked }
        return choices.first
    }

    private func priceLabel(_ item: Terrain) -> String {
        let quantity = draft.get[item.id, default: 0]
        guard draft.bank else { return quantity > 0 ? "\(quantity) requested" : "" }
        guard let cost = payment(item, selected: quantity > 0) else { return "Unavailable" }
        return "Pay \(game.ratios[cost.id, default: 4]) \(cost.name)"
    }

    private var bankHint: String? {
        guard beginnerMode, let order = Terrain.resources.first(where: { draft.get[$0.id] == 1 }) else { return nil }
        let choices = draft.payments(for: order, in: game)
        guard !choices.isEmpty else { return nil }
        let locale = Locale(identifier: store.language)
        func name(_ item: Terrain) -> String {
            let word = store.t(item.name)
            return store.language == "en" ? word.lowercased() : word
        }
        let prices = choices.map { "\(game.ratios[$0.id, default: 4]) " + name($0) }
        let payment = prices.formatted(.list(type: .or).locale(locale))
        return store.t("Give {payment} for 1 {resource}.", ["payment": payment, "resource": name(order)])
    }

    private var bank: some View {
        VStack(spacing: 7) {
            if let bankHint {
                Text(bankHint)
                    .font(.subheadline.weight(.semibold))
                    .multilineTextAlignment(.center).lineLimit(nil)
                    .accessibilityIdentifier("bank-tip")
            } else {
                title(store.t("Choose one from the bank"))
            }
            requestRow(false)
            if draft.shortOfBankPayment(in: game) {
                Text(store.t("Not enough resources for a bank trade."))
                    .font(.footnote.weight(.semibold)).foregroundStyle(Color(hex: "aa2119"))
                    .multilineTextAlignment(.center).lineLimit(nil)
                    .accessibilityIdentifier("bank-shortfall")
            } else if let order = Terrain.resources.first(where: { draft.get[$0.id, default: 0] == 1 }) {
                let options = draft.payments(for: order, in: game)
                HStack(spacing: 6) {
                    if game.bank[order.id, default: 0] == 0 {
                        Text(store.t("The bank doesn't have that resource.")).foregroundStyle(rust)
                    } else if options.isEmpty {
                        Text(store.t("You don't have what they're asking for.")).foregroundStyle(rust)
                    } else {
                        ForEach(options) { cost in
                            let quantity = game.ratios[cost.id, default: 4]
                            let selected = draft.give[cost.id, default: 0] == quantity
                            Button {
                                draft.exchange(order, paying: cost, in: game)
                            } label: {
                                HStack(spacing: 2) {
                                    Text(quantity.formatted()).monospacedDigit()
                                    art(cost).frame(width: 23, height: 23)
                                }
                                .frame(minWidth: 44, minHeight: 44)
                                .background(rust.opacity(selected ? 0.14 : 0.05), in: RoundedRectangle(cornerRadius: 10))
                                .overlay {
                                    if selected { RoundedRectangle(cornerRadius: 10).strokeBorder(rust, lineWidth: 2) }
                                }
                            }
                            .accessibilityLabel(store.t("You give") + " " + cards([cost.id: quantity]))
                            .accessibilityAddTraits(selected ? .isSelected : [])
                            .accessibilityIdentifier("bank-pay-" + cost.id)
                        }
                        Image(systemName: "arrow.right").accessibilityHidden(true)
                        HStack(spacing: 2) {
                            Text("1")
                            art(order).frame(width: 23, height: 23)
                        }
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel(store.t("You get") + " " + cards(draft.get))
                    }
                }
                .frame(minHeight: 44)
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("bank-terms")
            }
            if !game.bankPassSeats.isEmpty {
                Menu {
                    ForEach(game.bankPassSeats, id: \.self) { seat in
                        Button(sender(seat)) {
                            guard let current = store.snapshot.game, current.seat == game.seat, current.turn == game.turn,
                                  current.bankPassSeats.contains(seat) else { return }
                            store.passBank(seat)
                            close()
                        }
                        .accessibilityIdentifier("bank-pass-\(seat)")
                    }
                } label: {
                    Label(store.t("Bank trades outside your turn"), systemImage: "person.2.fill")
                        .foregroundStyle(rust).frame(minHeight: 44)
                }
                .accessibilityIdentifier("bank-pass")
            }
        }.padding(.vertical, 7)
    }

    private var discard: some View {
        VStack(spacing: 9) {
            HStack {
                Text("Tap cards to set them aside.")
                Spacer()
                Text("\(draft.removed) of \(game.pendingDiscard)").monospacedDigit().contentTransition(.numericText())
            }
            ProgressView(value: Double(draft.removed), total: Double(max(1, game.pendingDiscard))).tint(green)
            if draft.removed == 0 {
                Text("Nothing selected").foregroundStyle(ink.opacity(0.7)).frame(height: 48)
            } else {
                selections(draft.discarded, \.discarded)
            }
        }.padding(.vertical, 8)
    }

    private func tradeDetails(giving: PreviewDeal.Goods, receiving: PreviewDeal.Goods) -> some View {
        VStack(spacing: 5) {
            if giving.values.contains(where: { $0 > 0 }) {
                TradeGoods(title: store.t("You give"), amounts: giving, size: 24).foregroundStyle(rust)
            }
            if receiving.values.contains(where: { $0 > 0 }) {
                TradeGoods(title: store.t("You get"), amounts: receiving, size: 24).foregroundStyle(green)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(offerSummary(giving: giving, receiving: receiving))
    }

    private func replies(_ trade: Game.Trade) -> some View {
        VStack(spacing: 6) {
            tradeDetails(giving: trade.give, receiving: trade.get).padding(.vertical, 5)
            ForEach(trade.to, id: \.self) { id in
                if let player = game.players.first(where: { $0.id == id }) {
                    reply(player, trade: trade)
                }
            }
        }
    }

    private func reply(_ player: Game.Player, trade: Game.Trade) -> some View {
        let answer = trade.response(from: player.id)
        let counter = trade.counter(from: player.id)
        let payment = counter?.get ?? trade.give
        let canPay = payment.allSatisfy { game.hand[$0.key, default: 0] >= $0.value }
        return VStack(spacing: 2) {
            HStack(spacing: 6) {
                PlayerBanner(flag: player.flag, palette: store.catalog.flagPalette, color: Color(hex: player.color), height: 14)
                SeatName(name: player.name, size: 14, design: .rounded)
                Spacer(minLength: 2)
                PreviewReplyMark(response: answer)
                if answer == .accept || counter != nil {
                    Button {
                        var terms = ["with": player.id, "tradeId": trade.id]
                        if let counter { terms["counterId"] = counter.id }
                        if store.action("confirmTrade", terms) { close() }
                    } label: {
                        Text(counter == nil ? "Confirm" : "Accept counter")
                            .padding(.horizontal, 10).frame(height: 34).foregroundStyle(.white)
                            .background(green, in: Capsule()).frame(minHeight: 44)
                    }
                    .disabled(!canPay).opacity(canPay ? 1 : 0.5)
                    .accessibilityIdentifier("trade-confirm-\(player.id)")
                } else {
                    Text(answer == .reject ? "Declined" : "Waiting").foregroundStyle(ink.opacity(0.68))
                }
            }.frame(minHeight: 44)
            if let counter {
                tradeDetails(giving: counter.get, receiving: counter.give).padding(.bottom, 6)
                if !canPay {
                    Text(store.t("You don't have what they're asking for.")).font(.caption).lineLimit(nil)
                }
            }
        }.padding(.horizontal, 10)
        .background(Color(hex: player.color).opacity(0.14), in: RoundedRectangle(cornerRadius: 10))
    }

    private func incoming(_ trade: Game.Trade) -> some View {
        let canPay = trade.get.allSatisfy { game.hand[$0.key, default: 0] >= $0.value }
        let response = trade.response(from: game.seat)
        let counter = trade.counter(from: game.seat)
        let give = counter?.give ?? trade.get
        let get = counter?.get ?? trade.give
        return VStack(spacing: 10) {
            tradeDetails(giving: give, receiving: get)
            if response == .accept || response == .counter {
                Text(response == .accept ? store.t("Offer accepted") : "Counteroffer sent")
            } else {
                if trade.openEnded {
                    Text(store.t("Open to offers")).font(.footnote)
                } else if !canPay {
                    Text(store.t("You don't have what they're asking for.")).font(.footnote)
                }
                HStack {
                    if response != .reject {
                        Button(store.t("Decline")) {
                            if draft.respond(accept: false, to: game, in: store) { close() }
                        }.accessibilityIdentifier("trade-decline")
                    }
                    Button(store.t("Counter")) { draft.editing = true }.accessibilityIdentifier("trade-counter")
                    if !trade.openEnded {
                        Button(store.t("Accept")) {
                            if draft.respond(accept: true, to: game, in: store) { close() }
                        }.disabled(!canPay).accessibilityIdentifier("trade-accept")
                    }
                }.buttonStyle(.bordered).tint(green).controlSize(.large)
            }
        }
        .lineLimit(nil).padding(.vertical, 12)
    }
}
struct PreviewReplyMark: View {
    let response: Game.Trade.Response?

    private var color: Color {
        switch response {
        case .accept: Color(hex: "207048")
        case .counter: Color(hex: "23618f")
        case .reject: Color(hex: "a52a1d")
        case nil: Color(hex: "887b6c")
        }
    }

    private var icon: String {
        switch response {
        case .accept: "checkmark"
        case .counter: "arrow.left.arrow.right"
        case .reject: "xmark"
        case nil: "ellipsis"
        }
    }

    var body: some View {
        Image(systemName: icon).font(.system(size: 9, weight: .black))
            .foregroundStyle(.white).frame(width: 15, height: 15)
            .background(color, in: Circle()).overlay(Circle().strokeBorder(.white, lineWidth: 1))
            .accessibilityHidden(true)
    }
}

/// Each reply has its own symbol. Keep the center of the button tappable.
struct PreviewReplyMarks: View {
    let trade: Game.Trade
    var body: some View {
        HStack(spacing: -2) {
            ForEach(trade.to.filter { trade.response(from: $0) != nil }, id: \.self) { id in
                PreviewReplyMark(response: trade.response(from: id))
            }
        }
        .fixedSize().allowsHitTesting(false)
    }

    var description: String {
        let replies = trade.to.compactMap { trade.response(from: $0) }
        return "\(replies.filter { $0 == .accept }.count) accepted, \(replies.filter { $0 == .reject }.count) declined, \(replies.filter { $0 == .counter }.count) counters"
    }
}
#endif
