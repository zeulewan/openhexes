import SwiftUI

extension Color {
    static func seatPaint(_ hex: String, on base: UInt64, opacity: Double) -> Color {
        let tint = UInt64(hex.trimmingCharacters(in: CharacterSet(charactersIn: "#")), radix: 16) ?? base
        func channel(_ shift: Int) -> Double {
            let value = Double((tint >> shift) & 255)
            let background = Double((base >> shift) & 255)
            return (value * opacity + background * (1 - opacity)) / 255
        }
        return Color(red: channel(16), green: channel(8), blue: channel(0))
    }
}

extension MatchView {
    func roster(height: CGFloat) -> some View {
        GeometryReader { space in
            let singleRow = mobileTable && !landscape && game.players.count <= 4
            let columns = max(1, singleRow ? game.players.count : (game.players.count + 1) / 2)
            let rows = min(singleRow ? 1 : 2, game.players.count)
            let spacing: CGFloat = 4
            let width = (space.size.width + spacing) / CGFloat(columns) - spacing
            let row = (height + spacing) / CGFloat(max(rows, 1)) - spacing
            VStack(spacing: spacing) {
                ForEach(0..<rows, id: \.self) { index in
                    HStack(spacing: spacing) {
                        ForEach(Array(game.players.dropFirst(index * columns).prefix(columns))) { seat in
                            rosterSeat(seat, width: width, height: row)
                                .frame(width: width, height: row)
                        }
                    }
                }
            }
            .frame(width: space.size.width)
        }
        .frame(height: height)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("match-players")
    }

    private func rosterSeat(_ seat: Game.Player, width: CGFloat, height: CGFloat) -> some View {
        let reply = offer == nil ? 0 : min(34, height * 0.49)
        let cardHeight = height - reply
        let active = game.phase == "discard" ? game.discarding.contains(seat.id) : game.promptedPlayer == seat.id
        let paint = Color.seatPaint(seat.color, on: 0xffe0b3, opacity: 0.57)
        let face = VStack(spacing: 1) {
            HStack(spacing: 3) {
                playerBanner(seat, height: min(13, cardHeight * 0.37))
                SeatName(name: seat.name, size: width < 110 ? 11 : min(17, max(11, cardHeight * 0.31)), design: theme.heading)
                if seat.connected == false { Image(systemName: "wifi.slash").font(.caption2) }
                if game.discarding.contains(seat.id) { Image(systemName: "trash").font(.caption2) }
            }
            rosterCounters(seat, width: width, cardHeight: cardHeight)
        }
        .padding(.horizontal, 4)
        .frame(width: width, height: cardHeight)
        .tableSurface(.seat(paint), active: active)
        .overlay {
            if active && robberyPicker == nil {
                RoundedRectangle(cornerRadius: 6).stroke(Color(hex: "ffdf70"), lineWidth: 1.5)
            }
        }
        .opacity(seat.retired ? 0.5 : 1)
        return VStack(spacing: 0) {
            if let robberyPicker {
                robberyPicker.card(seat, face: face)
            } else {
                Button { inspectedSeat = InspectedSeat(id: seat.id) } label: { face }
                    .buttonStyle(.plain)
                    .accessibilityLabel(seat.name)
                    .accessibilityValue(seatSummary(seat))
                    .accessibilityIdentifier(mobileTable && !landscape && seat.id == game.seat ? "preview-own-seat" : "match-player-\(seat.id)")
            }
            if let trade = offer {
                replies(seat, trade: trade, wide: width > 135)
                    .frame(width: width, height: reply)
                    .background(.black.opacity(theme.skeuomorphic ? 0.24 : 0.06), in: RoundedRectangle(cornerRadius: 4))
                    .disabled(store.snapshot.awaitingRoomReply)
            }
        }
    }

    @ViewBuilder private func rosterCounters(_ seat: Game.Player, width: CGFloat, cardHeight: CGFloat) -> some View {
        #if OPENHEXES_PREVIEWS
        if mobileTable && !landscape && offer == nil {
            // Keep the same icon sizes, two-line stats and double-digit fallback as Hand First.
            HandFirstCounters(game: game, player: seat, wide: width >= 164)
                .monospacedDigit()
        } else {
            inlineCounters(seat, width: width, cardHeight: cardHeight)
        }
        #else
        inlineCounters(seat, width: width, cardHeight: cardHeight)
        #endif
    }

    @ViewBuilder private func inlineCounters(_ seat: Game.Player, width: CGFloat, cardHeight: CGFloat) -> some View {
        if offer != nil && width < 135 {
            if cardHeight >= 29 {
                HStack(spacing: 1) {
                    stat(.resources, seat.cards, width, cardHeight)
                    stat(.development, seat.developmentCards, width, cardHeight)
                }
            }
        } else if cardHeight > 32 {
            HStack(spacing: 1) {
                stat(.victory, seat.points, width, cardHeight)
                stat(.resources, seat.cards, width, cardHeight)
                if width >= 105 || cardHeight > 43 { stat(.development, seat.developmentCards, width, cardHeight) }
                stat(.knight, seat.knights, width, cardHeight, game.armyHolder == seat.id)
                stat(.road, seat.roadLength, width, cardHeight, game.roadHolder == seat.id)
            }
        }
    }

    @ViewBuilder private func stat(_ icon: SeatIcon, _ value: Int?, _ width: CGFloat, _ height: CGFloat, _ awarded: Bool = false) -> some View {
        if let value {
            let size = min(20, max(11, width * 0.091))
            let stack = height > 57 || (width < 112 && height > 43)
            let layout = stack ? AnyLayout(VStackLayout(spacing: 0)) : AnyLayout(HStackLayout(spacing: 1))
            layout {
                icon.image(theme.skeuomorphic)
                    .frame(width: size, height: size)
                    .background(awarded ? Color(hex: "ffda64") : .clear, in: Circle())
                Text(value.formatted())
                    .font(.system(size: min(14, max(10, size * 0.79)), weight: .heavy, design: theme.heading))
                    .monospacedDigit().lineLimit(1).minimumScaleFactor(0.75)
            }
            .frame(maxWidth: .infinity)
        }
    }

    private func replies(_ seat: Game.Player, trade: Game.Trade, wide: Bool) -> some View {
        let own = trade.from == game.seat
        let response = trade.response(from: seat.id)
        return HStack(spacing: 2) {
            if seat.id == trade.from {
                Text(own ? store.t("Your offer") : store.tableText("Offering"))
            } else if trade.to.contains(seat.id) && own {
                switch response {
                case .accept:
                    if wide { Text(store.tableText("Accepted")) }
                    Button(store.tableText("Confirm")) {
                        guard let current = liveTradeGame?.trade, current.response(from: seat.id) == .accept else { return }
                        store.action("confirmTrade", ["with": seat.id, "tradeId": current.id])
                    }
                    .buttonStyle(TableButton())
                    .disabled(trade.openEnded || !affordable(trade.give))
                    .accessibilityLabel(store.t("Trade with {name}", ["name": seat.name]))
                    .accessibilityIdentifier("trade-confirm-\(seat.id)")
                case .reject, .counter: Text(store.tableText("Declined"))
                default: Text(store.tableText("Waiting"))
                }
            } else if seat.id == game.seat && trade.to.contains(seat.id) {
                if response == .accept {
                    if wide { Text(store.tableText("Accepted")) }
                    Button(store.t("Withdraw")) { reply(false, trade) }
                        .buttonStyle(TableButton(finish: .rust))
                        .accessibilityIdentifier("trade-withdraw")
                } else {
                    Button(store.t("Accept")) { reply(true, trade) }
                        .disabled(trade.openEnded || !affordable(trade.get))
                        .buttonStyle(TableButton(finish: .green))
                        .accessibilityIdentifier("trade-accept")
                    if response == .reject {
                        Text(store.tableText("Declined"))
                    } else {
                        Button(store.t("Decline")) { reply(false, trade) }
                            .buttonStyle(TableButton(finish: .rust))
                            .accessibilityIdentifier("trade-decline")
                    }
                }
            } else { Color.clear }
        }
        .lineLimit(1).minimumScaleFactor(0.64)
        .font(.system(size: wide ? 12 : 11, weight: .bold, design: theme.heading))
        .padding(.horizontal, 1)
        .padding(.top, 1)
    }

    private func affordable(_ goods: [String: Int]) -> Bool {
        goods.allSatisfy { game.hand[$0.key, default: 0] >= $0.value }
    }

    private func reply(_ accept: Bool, _ trade: Game.Trade) {
        guard let live = liveTradeGame?.trade, live.to.contains(game.seat),
              live.response(from: game.seat) == trade.response(from: game.seat) else { return }
        store.action("respondTrade", ["accept": accept, "tradeId": trade.id])
    }
}
