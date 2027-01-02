import SwiftUI

// Interpolate only the space above the hand. The board, bottom rail and
// clipped trade controls all read the same height, even on a quick reversal.
private struct DockSlide<Content: View>: View, Animatable {
    var animatableData: CGFloat
    let content: (CGFloat) -> Content

    var body: some View {
        content(animatableData).transaction(value: animatableData) { $0.animation = nil }
    }
}

private struct TableMetrics {
    let mobile: Bool
    let rail: CGFloat
    let sidebar: CGFloat
    let gap: CGFloat
    let top: CGFloat
    let roster: CGFloat
    let log: CGFloat
    let tray: CGFloat
    let strip: CGFloat
    let boardHeight: CGFloat?
    var order: CGFloat = 0

    init(size: CGSize, landscape: Bool, framed: Bool, mobile: Bool, seats: Int) {
        self.mobile = mobile
        rail = framed ? min(12, max(5, min(size.width, size.height) * 0.017)) : 0
        let width = size.width - 2 * rail
        let height = size.height - 2 * rail
        sidebar = landscape ? min(width * 0.49, max(283, min(490, width * 0.405))) : width
        strip = mobile && !landscape ? min(126, max(90, height * 0.152)) : 0
        if landscape {
            gap = height < 350 ? 2 : height < 465 ? 3 : 6
            let scale = min(1, height / 785)
            top = mobile ? 0 : max(49, 118 * scale)
            roster = mobile ? max(94, 205 * scale) : max(80, 188 * scale)
            log = max(23, 46 * scale)
            tray = max(125, height - top - roster - log - gap * (mobile ? 5 : 6))
            boardHeight = nil
        } else {
            // Leave roughly one screen width for the island on phones.
            gap = height < 850 ? 3 : 5
            let scale = min(1.65, height / 750)
            top = mobile ? 0 : max(49, 56 * scale)
            let row = max(58, min(72, 62 * scale))
            roster = mobile ? (seats > 4 ? row * 2 + 4 : row) : max(84, 95 * scale)
            log = mobile ? 0 : max(24, 28 * scale)
            tray = mobile ? (height < 680 ? 159 : 193 + min(18, max(0, (height - width * 1.9) * 0.34))) : max(155, 186 * scale)
            // Keep the canvas at the unobstructed size, independent of the
            // trade strip, game log and intermediate rounded frame heights.
            boardHeight = mobile ? max(1, height - 2 * rail - roster - tray - 4 * gap) : nil
        }
    }

    var headerHeight: CGFloat { top + roster + gap * (mobile ? 2 : 3) }
    var footerHeight: CGFloat { tray + order + log + gap * (log == 0 ? 2 : 3) }
}

extension MatchView {
    var tableLayout: some View {
        GeometryReader { space in
            let size = space.size
            let metrics = TableMetrics(size: size, landscape: landscape, framed: theme.showsFrame,
                                       mobile: mobileTable, seats: game.players.count)
            let expanded = trading && metrics.strip > 0
            DockSlide(animatableData: expanded ? 1 : 0) { progress in
                var layout = metrics
                layout.order = metrics.strip * progress
                return tableContents(size: size, layout: layout)
            }
            .animation(reduceMotion || metrics.strip == 0 ? nil : .timingCurve(0.25, 0.1, 0.25, 1, duration: 0.25),
                       value: expanded)
        }
    }

    private func tableContents(size: CGSize, layout: TableMetrics) -> some View {
        Group {
            if landscape {
                HStack(spacing: layout.rail) {
                    board()
                    VStack(spacing: 0) {
                        tableHeader(layout)
                        tableFooter(layout)
                    }
                    .frame(width: layout.sidebar)
                }
            } else {
                VStack(spacing: layout.rail) {
                    tableHeader(layout)
                    VStack(spacing: 0) {
                        #if OPENHEXES_PREVIEWS
                        if mobileTable && (recentLog || store.historyRequest > 0) {
                            PreviewRecentMoves(game: game, store: store)
                                .padding(.horizontal, 4)
                                .background(theme.color("background"))
                        }
                        #endif
                        board(canvasHeight: layout.boardHeight)
                    }
                    tableFooter(layout)
                }
            }
        }
        .padding(layout.rail)
        .frame(width: size.width, height: size.height)
        .foregroundStyle(theme.tableInk)
        .dynamicTypeSize(...DynamicTypeSize.large)
        .background {
            if theme.showsFrame {
                let inset = layout.rail * 1.5
                TableRails(frame: theme.tableFrame, width: layout.rail, landscape: landscape,
                           divider: landscape ? size.width - layout.sidebar - inset : layout.headerHeight + inset,
                           lowerDivider: size.height - layout.footerHeight - inset)
            }
        }
        .background {
            if theme.skeuomorphic {
                Color(hex: "341508").opacity(0.85).ignoresSafeArea()
            } else { theme.color("background") }
        }
    }

    private func tableHeader(_ layout: TableMetrics) -> some View {
        let bar = (layout.top - layout.gap) * 0.5
        return VStack(spacing: layout.gap) {
            if !layout.mobile {
                HStack(spacing: layout.gap) {
                    stock
                    Button(action: openMenu) {
                        Image(systemName: "line.3.horizontal").font(.system(size: 15, weight: .heavy))
                    }
                    .buttonStyle(TableButton())
                    .frame(width: max(36, bar))
                    .accessibilityLabel(store.t("Menu"))
                    .accessibilityIdentifier("match-menu")
                }
                .frame(height: bar)
                status.frame(height: bar)
            }
            roster(height: layout.roster)
        }
        .padding(.horizontal, layout.gap + 2)
        .padding(.vertical, layout.gap)
        .frame(height: layout.headerHeight)
    }

    private func tableFooter(_ layout: TableMetrics) -> some View {
        let gap = layout.gap
        let height = layout.tray
        return VStack(spacing: gap) {
            if layout.log > 0 { logBar.frame(height: layout.log) }
            Group {
                if trading && !layout.mobile {
                    market(height: height)
                } else {
                    VStack(spacing: gap) {
                        #if OPENHEXES_PREVIEWS
                        if layout.mobile && !landscape && store.snapshot.spectating != true && PreviewHandAwards.hasAwards(game) {
                            PreviewHandAwards(game: game)
                        }
                        #endif
                        Group {
                            if landscape && layout.mobile {
                                landscapeHand(height: height - actionBarHeight - gap)
                            } else { hand }
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .disabled(store.snapshot.awaitingRoomReply)
                        if !layout.mobile && store.snapshot.spectating != true && !onTable {
                            buildStrip(height: max(34, min(62, height * 0.234)))
                        }
                        actionArea.frame(height: actionBarHeight)
                    }
                    .frame(height: height)
                    .padding(.top, layout.order)
                    .overlay(alignment: .top) {
                        if layout.order > 0 {
                            orderStrip(height: layout.strip)
                                .frame(height: layout.order, alignment: .top)
                                .clipped()
                                .opacity(min(1, layout.order / (layout.strip * 0.8)))
                                .allowsHitTesting(trading)
                                .accessibilityHidden(!trading)
                        }
                    }
                }
            }
            .frame(height: height + layout.order)
        }
        .padding(.vertical, gap)
        .padding(.horizontal, gap + 2)
        .frame(height: layout.footerHeight)
    }

    @ViewBuilder func resourceImage(_ item: Terrain) -> some View {
        if let art = ThemeArt.resource(item, theme: theme) {
            Image(uiImage: art).resizable().scaledToFit()
        } else {
            Image(systemName: item.icon).resizable().scaledToFit()
        }
    }

    private var stock: some View {
        HStack(spacing: 2) {
            Image(systemName: "building.columns.fill").accessibilityHidden(true)
            ForEach(Terrain.resources) { item in
                let left = game.bank[item.id, default: 0]
                let quantity = !game.exactBank && left == 2 ? "2+" : left.formatted()
                HStack(spacing: 1) {
                    resourceImage(item).frame(maxWidth: 22, maxHeight: 19)
                    Text(quantity)
                }
                .frame(maxWidth: .infinity)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(store.t(item.name)) \(quantity)")
            }
            if let left = game.deckRemaining {
                HStack(spacing: 1) {
                    DevelopmentArt(face: "back").frame(maxWidth: 15, maxHeight: 19)
                    Text(left.formatted())
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(store.t("Development cards"))
                .accessibilityValue(left.formatted())
                .accessibilityIdentifier("deck-remaining")
            }
        }
        .lineLimit(1).minimumScaleFactor(0.75)
        .font(.system(size: compactControls ? 11 : 13, weight: .bold, design: theme.heading).monospacedDigit())
        .padding(.horizontal, 6)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .tableSurface()
        .accessibilityElement(children: .contain)
        .accessibilityLabel(store.t("Bank"))
        .accessibilityIdentifier("match-bank")
    }

    private var status: some View {
        HStack(spacing: 4) {
            if timed && !game.paused { countdown }
            Spacer(minLength: 0)
            if let event = game.event {
                Button { showingEvent.toggle() } label: {
                    HStack(spacing: 3) {
                        Text(event.icon)
                        Text(event.name).lineLimit(1).minimumScaleFactor(0.7)
                    }
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("round-event")
                .popover(isPresented: $showingEvent) {
                    VStack(alignment: .leading) {
                        Text(event.name).font(.headline)
                        Text(event.detail).font(.body)
                    }
                    .foregroundStyle(theme.color("text"))
                    .frame(width: 225, alignment: .leading).padding()
                    .presentationCompactAdaptation(.popover)
                }
            } else {
                Text((game.round > 0 ? "\(store.t("Round")) \(game.round) · " : "") + phaseLabel)
                    .lineLimit(1).minimumScaleFactor(0.72)
                    .accessibilityIdentifier("table-status")
            }
            Spacer(minLength: 0)
            #if OPENHEXES_PREVIEWS
            CornerDice(game: game, store: store, obscured: inspectingCard || game.paused)
            #else
            DiceRollView(dice: game.displayedDice, rollCount: game.rollCount ?? 0,
                         label: store.t("Roll"), compact: compactControls || compactPortrait)
                .frame(width: game.displayedDice == nil ? 0 : nil)
            #endif
        }
        .font(.system(size: compactControls ? 12 : 14, weight: .bold, design: theme.heading))
        .padding(.horizontal, 5)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(.black.opacity(theme.skeuomorphic ? 0.24 : 0.04), in: RoundedRectangle(cornerRadius: 5))
    }

    private var logBar: some View {
        Button { showingLog.toggle() } label: {
            HStack {
                Image(systemName: "book")
                Text(store.t("Game log"))
                Spacer()
                Image(systemName: showingLog ? "chevron.up" : "chevron.down")
            }
            .padding(.horizontal, 8)
        }
        .font(.system(size: compactControls ? 12 : 14, weight: .bold, design: theme.heading))
        .buttonStyle(TableButton(finish: .paper))
        .accessibilityIdentifier("recent-moves")
        .popover(isPresented: $showingLog) {
            TableLog(game: game, store: store)
                .frame(width: 290, height: 225)
                .presentationCompactAdaptation(.popover)
        }
    }

    func buildStrip(height: CGFloat) -> some View {
        let active = game.main && selection == nil && game.trade == nil && !store.snapshot.awaitingRoomReply
        let side = min(height - 8, mobileTable ? (game.seafaring ? 23 : 29) : 37)
        return HStack(spacing: 5) {
            buildPiece("road", "Road", game.roadsLeft, side: side)
            if game.seafaring {
                Menu {
                    Button(store.t("Ship")) { selectBuild("ship") }
                        .disabled(!game.hasTargets("ship") || game.shipsLeft == 0)
                        .accessibilityIdentifier("build-ship")
                    Button(store.t("Move ship")) { selectBuild("moveShip") }
                        .disabled(!game.hasTargets("moveShip"))
                        .accessibilityIdentifier("move-ship")
                } label: {
                    HStack(spacing: 3) {
                        Image(systemName: "sailboat.fill")
                        Text(game.shipsLeft.formatted())
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .tableSurface()
                }
                .disabled(!game.hasTargets("ship") && !game.hasTargets("moveShip"))
                .accessibilityIdentifier("ship-actions")
            }
            buildPiece("settlement", "Settlement", game.settlementsLeft, side: side)
            buildPiece("city", "City", game.citiesLeft, side: side)
            Button {
                if store.action("buyDev") { panel = nil }
            } label: {
                HStack(spacing: 3) {
                    DevelopmentArt(face: "back").frame(width: side * 0.68, height: side)
                    Text(game.deckRemaining?.formatted() ?? "–")
                }
            }
            .disabled(!game.canBuy)
            .accessibilityLabel(store.t("Buy a card"))
            .accessibilityIdentifier("turn-buy")
        }
        .disabled(!active)
        .frame(height: height)
        .font(.system(size: compactControls ? 13 : 16, weight: .bold, design: theme.heading).monospacedDigit())
        .buttonStyle(TableButton())
    }

    private func selectBuild(_ key: String) {
        panel = nil
        selection = key
    }

    private func buildPiece(_ key: String, _ title: String, _ count: Int?, side: CGFloat) -> some View {
        Button { selectBuild(key) } label: {
            HStack(spacing: 3) {
                Group {
                    if key == "road" {
                        SeatIcon.road.image(theme.skeuomorphic)
                    } else { BuildingIcon(game: game, city: key == "city") }
                }.frame(width: side, height: side)
                Text(count?.formatted() ?? "–")
            }
        }
        .disabled(!game.hasTargets(key))
        .accessibilityLabel(store.t(title))
        .accessibilityValue(count?.formatted() ?? "–")
        .accessibilityIdentifier("build-" + key)
    }

    var turnTools: some View {
        HStack(spacing: 5) {
            Button { panel = .build } label: {
                Label(store.t("Build"), systemImage: "hammer.fill")
            }
            .accessibilityIdentifier("turn-build")
            if !mobileTable {
                Button(store.t("Bank")) { openTrade(bank: true) }
                    .disabled(!game.canBankTrade)
                    .accessibilityIdentifier("turn-bank")
            }
            Button { openTrade() } label: {
                Label(store.t("Trade"), systemImage: "arrow.left.arrow.right")
            }
            .accessibilityIdentifier("turn-trade")
            Button(store.t("End turn")) { store.action("endTurn") }
                .buttonStyle(TableButton(finish: .rust))
                .accessibilityIdentifier("end-turn")
        }
        .buttonStyle(TableButton())
        .font(.system(size: compactControls ? 13 : 15, weight: .bold, design: theme.heading))
    }
}

private struct TableLog: View {
    let game: Game
    let store: GameStore
    private var entries: [[Game.LogPart]] {
        game.historyParts ?? game.history.map { [Game.LogPart(text: $0, seat: nil)] }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Label(store.t("Game log"), systemImage: "book").bold()
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 5) {
                    ForEach(entries.indices, id: \.self) { index in
                        Text(line(entries[index])).frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
            .defaultScrollAnchor(.bottom)
            .accessibilityIdentifier("recent-log-feed")
        }
        .font(.system(size: 14, design: .serif))
        .foregroundStyle(Color(hex: "3b1e0b"))
        .padding(12)
        .background(Color(hex: "ffefcf").ignoresSafeArea())
    }

    private func line(_ parts: [Game.LogPart]) -> AttributedString {
        var text = AttributedString()
        for part in parts {
            var span = AttributedString(part.text)
            if let id = part.seat, let player = game.players.first(where: { $0.id == id }) {
                span.foregroundColor = Color.seatPaint(player.color, on: 0, opacity: 0.64)
                span.inlinePresentationIntent = .stronglyEmphasized
            }
            text += span
        }
        return text
    }
}
