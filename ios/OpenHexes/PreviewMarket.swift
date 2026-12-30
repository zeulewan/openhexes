#if OPENHEXES_PREVIEWS
import SwiftUI

/// The editor lives entirely inside the board. The player's real hand remains
/// the source of cards, including when reviewing or revising an incoming offer.
struct PreviewMarket: View {
    let game: Game
    let store: GameStore
    let cards: ([String: Int]) -> String
    let close: () -> Void
    @Environment(PreviewSession.self) private var session
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var quickPrice = 1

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
                    concepts
                    switch session.concept {
                    case .cards:
                        requestRow(compact)
                        trays
                    case .tide:
                        tide
                    case .quick:
                        quick
                    }
                }
                Text(summary)
                    .font(.system(size: 14, weight: .semibold, design: .rounded))
                    .lineLimit(nil).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                    .frame(minHeight: 26)
                    .accessibilityIdentifier("trade-terms")
            }
        }
    }

    private var header: some View {
        HStack(spacing: 4) {
            if discarding {
                title("Discard \(game.pendingDiscard)")
                Spacer()
                Text("\(draft.removed) of \(game.pendingDiscard)").monospacedDigit().contentTransition(.numericText())
            } else if let trade = game.trade {
                if draft.editing {
                    Button { draft.editing = false } label: {
                        Image(systemName: "chevron.left").frame(width: 36, height: 44)
                    }.accessibilityLabel("Review original offer")
                }
                title(responses ? "Replies" : (draft.editing ? "Counteroffer" : "\(sender(trade.from)) offers"))
                Spacer()
            } else {
                if game.main {
                    Button { draft.selectBank(false, game) } label: {
                        tab("Players", "person.2.fill", !draft.bank)
                    }.accessibilityIdentifier("table-players")
                }
                if game.canBankTrade {
                    Button { draft.selectBank(true, game) } label: {
                        tab("Bank", "building.columns.fill", draft.bank)
                    }.accessibilityIdentifier("table-bank")
                }
                Spacer(minLength: 0)
                if !draft.bank { audience }
            }
            Button(action: close) {
                Image(systemName: "xmark").font(.body.weight(.semibold))
                    .frame(width: 44, height: 44).contentShape(Rectangle())
            }.accessibilityLabel("Close").accessibilityIdentifier("table-close")
        }
        .padding(.leading, 9)
        .foregroundStyle(parchment)
        .background(ink)
    }

    private func title(_ text: String) -> some View {
        Text(text).font(.system(size: 19, weight: .bold, design: .serif)).padding(.leading, 5)
    }

    private func sender(_ seat: Int) -> String {
        game.players.first { $0.id == seat }?.name ?? "Player"
    }

    private var audience: some View {
        Menu {
            Button("Everyone") { draft.recipient = nil }
            ForEach(game.players.filter { !$0.retired && $0.id != game.seat }) { player in
                Button(player.name) { draft.recipient = player.id }
            }
        } label: {
            HStack(spacing: 4) {
                Text(draft.recipient.map(sender) ?? "Everyone")
                Image(systemName: "chevron.down").font(.caption2.bold())
            }.frame(minHeight: 44)
        }.accessibilityIdentifier("trade-recipient")
    }

    private func tab(_ name: String, _ icon: String, _ selected: Bool) -> some View {
        HStack(spacing: 5) {
            Image(systemName: icon).font(.caption)
            Text(name)
        }
        .padding(.horizontal, 9).frame(height: 33)
        .foregroundStyle(selected ? ink : parchment)
        .background(selected ? parchment : .clear, in: Capsule())
        .frame(minHeight: 44)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private var concepts: some View {
        HStack(spacing: 0) {
            ForEach(TradeConcept.allCases, id: \.self) { concept in
                let active = session.concept == concept
                Button { withAnimation(motion) { session.concept = concept } } label: {
                    Text(concept.rawValue)
                        .frame(maxWidth: .infinity, minHeight: 35)
                        .foregroundStyle(active ? .white : ink)
                        .background(active ? green : .clear, in: Capsule())
                        .frame(minHeight: 42).contentShape(Rectangle())
                }
                .accessibilityIdentifier("concept-" + concept.rawValue.lowercased())
                .accessibilityAddTraits(active ? .isSelected : [])
            }
        }
        .padding(.horizontal, 4)
        .background(ink.opacity(0.08), in: Capsule())
    }

    private var summary: String {
        if draft.bank && draft.given == 0 { return "Tap a card in your hand to pay the bank." }
        if draft.bank && draft.wanted == 0 { return "Give \(cards(draft.give)) for one bank card." }
        if draft.empty {
            switch session.concept {
            case .quick: return "Choose a swap to review before sending."
            case .tide: return "Use + to add a card on either side."
            case .cards: return "Tap your hand to give. Tap a card above to ask."
            }
        }
        if draft.given == 0 { return "Ask for \(cards(draft.get)). Open to offers." }
        if draft.wanted == 0 { return "Offer \(cards(draft.give)). Open to offers." }
        return "You give \(cards(draft.give)) and get \(cards(draft.get))."
    }

    private func art(_ item: Terrain, card: Bool = false) -> some View {
        Group {
            if let image = ThemeArt.asset("themes/tabletop/" + (card ? "cards/" : "icons/") + item.id + ".webp") {
                Image(uiImage: image).resizable().scaledToFit()
            } else {
                Image(systemName: item.icon).resizable().scaledToFit()
            }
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
                        art(item, card: true)
                            .frame(height: compact ? 58 : 74)
                            .shadow(color: ink.opacity(0.28), radius: 1.5, y: 2)
                            .offset(y: selected ? -3 : 0)
                        Text(item.name).font(.caption.bold())
                    }
                    .frame(maxWidth: .infinity).padding(.vertical, 4)
                    .background(selected ? green.opacity(0.15) : .clear, in: RoundedRectangle(cornerRadius: 9))
                    .contentShape(Rectangle())
                }
                .accessibilityLabel("Request " + item.name)
                .accessibilityIdentifier("trade-get-" + item.id)
                .disabled(!allowed).opacity(allowed ? 1 : 0.38)
            }
        }
    }

    private var trays: some View {
        HStack(spacing: 6) {
            tray("You give", goods: draft.give, tint: rust, hint: "Tap your hand", path: \.give)
            Image(systemName: "arrow.right").font(.footnote.bold())
            tray("You get", goods: draft.get, tint: green, hint: "Tap above", path: \.get)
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
                .accessibilityLabel("Remove one " + item.name)
                .accessibilityValue(count.formatted())
                .accessibilityIdentifier("remove-" + (path == \.get ? "get-" : "give-") + item.id)
                .transition(.scale(scale: 0.5, anchor: path == \.get ? .top : .bottom).combined(with: .opacity))
            }
        }
    }

    // Tide keeps the two columns aligned. Each step shows the current amount,
    // not a second copy of the resource count already visible in the fan.
    private var tide: some View {
        VStack(spacing: 1) {
            HStack {
                Text("You give").foregroundStyle(rust)
                Spacer()
                Text("You get").foregroundStyle(green)
            }.padding(.horizontal, 12)
            ForEach(Terrain.resources) { item in
                HStack(spacing: 5) {
                    stepper(item, giving: true)
                    HStack(spacing: 4) {
                        art(item).frame(width: 25, height: 25)
                        Text(item.name)
                    }.frame(maxWidth: .infinity, alignment: .leading)
                    stepper(item, giving: false)
                }
                .background(ink.opacity(0.055), in: RoundedRectangle(cornerRadius: 11))
            }
        }
    }

    private func stepper(_ item: Terrain, giving: Bool) -> some View {
        let count = (giving ? draft.give : draft.get)[item.id, default: 0]
        let more = giving ? count < game.hand[item.id, default: 0] && draft.get[item.id, default: 0] == 0 : draft.canRequest(item, game)
        let identifier = (giving ? "trade-give-" : "trade-get-") + item.id
        return HStack(spacing: 0) {
            Button {
                withAnimation(motion) { draft.reduce(item, from: giving ? \.give : \.get) }
            } label: {
                Image(systemName: "minus.circle.fill").font(.title3).frame(width: 37, height: 44)
            }
            .disabled(count == 0).opacity(count == 0 ? 0.23 : 1)
            .accessibilityLabel("Remove one \(item.name) \(giving ? "offered" : "requested")")
            .accessibilityIdentifier(identifier + "-minus")
            Text(count.formatted()).monospacedDigit().frame(width: 21).contentTransition(.numericText())
            Button {
                withAnimation(motion) {
                    if giving { draft.addFromHand(item, game) } else { draft.request(item, game) }
                }
            } label: {
                Image(systemName: "plus.circle.fill").font(.title3).frame(width: 37, height: 44)
            }
            .disabled(!more).opacity(more ? 1 : 0.23)
            .accessibilityLabel((giving ? "Give " : "Request ") + item.name)
            .accessibilityIdentifier(identifier)
        }
        .foregroundStyle(giving ? rust : green)
    }

    // Compose a one-resource swap by choosing a rate and a destination.
    // Only choosing a quote replaces a complex draft from the other editors.
    private var quick: some View {
        let payment = Terrain.resources.first { draft.give[$0.id, default: 0] > 0 }
            ?? Terrain.resources.first { game.hand[$0.id, default: 0] > 0 }
        return VStack(spacing: 9) {
            if let payment {
                Text("Tap a card in your hand to change the payment.")
                    .font(.footnote)
                HStack(spacing: 4) {
                    ForEach(1...3, id: \.self) { price in
                        Button { quickPrice = price } label: {
                            Text(["1 for 1", "2 for 1", "1 for 2"][price - 1])
                                .frame(maxWidth: .infinity, minHeight: 41)
                                .foregroundStyle(quickPrice == price ? parchment : ink)
                                .background(quickPrice == price ? ink : ink.opacity(0.07), in: RoundedRectangle(cornerRadius: 10))
                        }.accessibilityIdentifier("rate-\(price)")
                    }
                }
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 7) {
                    ForEach(Terrain.resources.filter { $0 != payment }) { item in
                        quote(payment, item)
                    }
                }
            } else {
                Text("Use Cards to ask for an open offer.").padding()
            }
        }
    }

    private func quote(_ payment: Terrain, _ item: Terrain) -> some View {
        let cost = quickPrice == 2 ? 2 : 1
        let amount = quickPrice == 3 ? 2 : 1
        let selected = draft.given == cost && draft.wanted == amount && draft.give[payment.id] == cost && draft.get[item.id] == amount
        let available = cost <= game.hand[payment.id, default: 0] && amount <= game.resourceStock
        return Button {
            withAnimation(motion) {
                draft.give = [payment.id: cost]
                draft.get = [item.id: amount]
            }
        } label: {
            HStack(spacing: 3) {
                Text(cost.formatted())
                art(payment).frame(width: 31, height: 31)
                Image(systemName: "arrow.right").frame(maxWidth: .infinity)
                Text(amount.formatted())
                art(item).frame(width: 31, height: 31)
            }
            .padding(.horizontal, 8).frame(maxWidth: .infinity, minHeight: 61)
            .background(selected ? green.opacity(0.16) : Color.white.opacity(0.65), in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(selected ? green : ink.opacity(0.17), lineWidth: selected ? 2 : 1))
        }
        .disabled(!available).opacity(available ? 1 : 0.4)
        .accessibilityLabel("Give \(cost) \(payment.name) for \(amount) \(item.name)")
        .accessibilityIdentifier("quote-" + item.id)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private var bank: some View {
        VStack(spacing: 9) {
            title("Choose one from the bank")
            requestRow(false)
            Divider()
            Text("Tap your hand to pay at your best rate.").font(.subheadline)
            HStack(spacing: 4) {
                ForEach(Terrain.resources) { item in
                    let selected = draft.give[item.id, default: 0] > 0
                    let valid = draft.canPayBank(item, game)
                    Button { withAnimation(motion) { draft.payBank(item, game) } } label: {
                        VStack(spacing: 2) {
                            art(item).frame(width: 24, height: 24)
                            Text("\(game.ratios[item.id, default: 4]):1").monospacedDigit()
                        }
                        .padding(.vertical, 7).frame(maxWidth: .infinity)
                        .background(selected ? green.opacity(0.18) : ink.opacity(0.05), in: RoundedRectangle(cornerRadius: 10))
                        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(selected ? green : .clear, lineWidth: 2))
                    }
                    .disabled(!valid).opacity(valid ? 1 : 0.45)
                    .accessibilityLabel("Pay \(game.ratios[item.id, default: 4]) \(item.name)")
                    .accessibilityIdentifier("bank-pay-" + item.id)
                }
            }
        }
    }

    private var discard: some View {
        VStack(spacing: 10) {
            Text("Tap cards in your hand to set them aside.")
            ProgressView(value: Double(draft.removed), total: Double(max(1, game.pendingDiscard))).tint(green)
            if draft.removed == 0 {
                Text("Nothing selected").foregroundStyle(ink.opacity(0.7)).frame(height: 48)
            } else {
                selections(draft.discarded, \.discarded)
            }
            Text("You’ll keep \(game.hand.values.reduce(0, +) - draft.removed) cards")
                .font(.system(size: 17, weight: .bold, design: .serif))
                .accessibilityIdentifier("discard-kept")
            HStack(spacing: 4) {
                ForEach(Terrain.resources) { item in
                    HStack(spacing: 3) {
                        art(item).frame(width: 20, height: 20)
                        Text((game.hand[item.id, default: 0] - draft.discarded[item.id, default: 0]).formatted())
                            .monospacedDigit().contentTransition(.numericText())
                    }.frame(maxWidth: .infinity, minHeight: 32)
                    .accessibilityElement(children: .combine)
                    .accessibilityLabel("Keep \(game.hand[item.id, default: 0] - draft.discarded[item.id, default: 0]) \(item.name)")
                }
            }.background(green.opacity(0.09), in: Capsule())
        }
        .padding(.vertical, 7)
    }

    private func replies(_ trade: Game.Trade) -> some View {
        VStack(spacing: 6) {
            Text("You give \(cards(trade.give)) and get \(cards(trade.get)).")
                .font(.subheadline.bold()).lineLimit(nil).multilineTextAlignment(.center)
                .padding(.vertical, 5)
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
                Text(player.name).lineLimit(2)
                Spacer(minLength: 2)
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
                Text("Give \(cards(counter.get)) for \(cards(counter.give))").lineLimit(nil).padding(.bottom, 6)
            }
        }.padding(.horizontal, 10)
        .background(Color(hex: player.color).opacity(0.14), in: RoundedRectangle(cornerRadius: 10))
    }

    private func incoming(_ trade: Game.Trade) -> some View {
        let canPay = trade.get.allSatisfy { game.hand[$0.key, default: 0] >= $0.value }
        let response = trade.response(from: game.seat)
        let counter = trade.counter(from: game.seat)
        return VStack(spacing: 10) {
            Label("You give " + cards(counter?.give ?? trade.get), systemImage: "arrow.up.circle.fill").foregroundStyle(rust)
            Label("You get " + cards(counter?.get ?? trade.give), systemImage: "arrow.down.circle.fill").foregroundStyle(green)
            if response == .accept || response == .counter {
                Text(response == .accept ? "Offer accepted" : "Counteroffer sent")
            } else {
                if !canPay { Text("You don’t have enough to accept.").font(.footnote) }
                HStack {
                    if response != .reject {
                        Button("Decline") {
                            if store.action("respondTrade", ["tradeId": trade.id, "accept": false]) { close() }
                        }.accessibilityIdentifier("trade-decline")
                    }
                    Button("Counter") { draft.editing = true }.accessibilityIdentifier("trade-counter")
                    if !trade.openEnded {
                        Button("Accept") {
                            if store.action("respondTrade", ["tradeId": trade.id, "accept": true]) { close() }
                        }.disabled(!canPay).accessibilityIdentifier("trade-accept")
                    }
                }.buttonStyle(.bordered).tint(green).controlSize(.large)
            }
        }
        .lineLimit(nil).padding(.vertical, 12)
    }
}
#endif
