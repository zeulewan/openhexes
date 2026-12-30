#if OPENHEXES_PREVIEWS
import SwiftUI

struct PreviewPalette {
    let ink: Color
    let surface: Color
    let accent: Color
    let background: Color
    let dark: Bool

    private init(_ text: String, _ panel: String, _ tint: String, _ table: String, dark: Bool = false) {
        ink = Color(hex: text)
        surface = Color(hex: panel)
        accent = Color(hex: tint)
        background = Color(hex: table)
        self.dark = dark
    }

    init(style: Int) {
        // Text, panels, controls, table. Preserve the illustrated pieces in every scheme.
        switch style {
        case 2: self.init("123449", "f8fcff", "006b92", "dfeff6")
        case 3: self.init("382917", "fff9e9", "854023", "f4e9cf")
        case 4: self.init("f9f6ff", "2a263e", "c6afff", "171620", dark: true)
        case 5: self.init("431e17", "fff1dc", "9f301a", "edc3a6")
        case 6: self.init("1e302a", "f6f8f0", "286344", "e3eadb")
        case 7: self.init("132e46", "fffdf5", "125b8b", "f7edcf")
        case 8: self.init("f1f6ff", "223247", "8ecbff", "132030", dark: true)
        case 9: self.init("eeffff", "184650", "8ce6cc", "0e333a", dark: true)
        case 10: self.init("342422", "fffdfa", "a83b23", "faeee4")
        default: self.init("382316", "fff3da", "82371d", "ebd3af")
        }
    }
}

private struct PreviewArt: View {
    let path: String
    var fallback = "rectangle.portrait"
    @Environment(\.gameTheme) private var theme

    private var symbol: String {
        switch path {
        case "icons/hand.webp": "rectangle.stack.fill"
        case "icons/road.webp": "road.lanes"
        case "icons/knight.webp": "shield.fill"
        case "victory-point.png": "star.fill"
        default: fallback
        }
    }

    var body: some View {
        Group {
            if theme.skeuomorphic, let artwork = ThemeArt.asset("themes/tabletop/" + path) {
                Image(uiImage: artwork).resizable().interpolation(.high).antialiased(true).scaledToFit()
            } else {
                Image(systemName: symbol).resizable().scaledToFit().padding(1)
            }
        }
        .accessibilityHidden(true)
    }
}

struct PreviewRoster: View {
    let style: Int
    let game: Game
    let store: GameStore
    var onOwnSeat: (() -> Void)?
    var compactHeight = false
    @Environment(PreviewSession.self) private var session: PreviewSession?

    private var palette: PreviewPalette { PreviewPalette(style: style) }
    private var deep: Bool { palette.dark || style == 2 || style == 7 }
    private var ink: Color { deep ? .white : palette.ink }
    private var paper: Color { style == 2 || style == 7 ? Color(hex: "0b3046") : palette.surface }
    private var gap: CGFloat { [2, 7, 9].contains(style) ? 1 : 4 }
    private var radius: CGFloat {
        switch style {
        case 2, 10: 11
        case 3, 7: 0
        case 8, 9: 4
        default: 7
        }
    }

    // Measure the widest seat at the smallest readable size. Four columns are
    // optional. Long names may wrap in two columns without losing a character.
    private var rowMinimum: CGFloat {
        let base = UIFont.systemFont(ofSize: 11, weight: .bold)
        let font = UIFont(descriptor: base.fontDescriptor.withDesign(serif ? .serif : .rounded) ?? base.fontDescriptor, size: 11)
        let widths = game.players.map { ($0.name as NSString).size(withAttributes: [.font: font]).width }
        let seat = max(85, ceil(widths.max() ?? 0) + (style == 7 ? 48 : 41))
        return seat * 4 + 3 * gap + 6
    }

    private var serif: Bool { [1, 3, 7].contains(style) }

    var body: some View {
        Group {
            if style == 5 {
                handFirstRoster
            } else if style == 3 {
                ledger
            } else if (5...6).contains(game.players.count) {
                ViewThatFits(in: .horizontal) {
                    crowdedTable(columns: 3).frame(minWidth: 310, idealWidth: 310)
                    grid(columns: 2, broadcast: style == 8)
                }
            } else if [1, 8].contains(style) {
                grid(columns: 2, broadcast: style == 8)
            } else {
                ViewThatFits(in: .horizontal) {
                    grid(columns: 4).frame(minWidth: rowMinimum)
                    grid(columns: 2)
                }
            }
        }
        .foregroundStyle(ink)
        .monospacedDigit()
        .contentShape(Rectangle())
    }

    // A full table should not push the board off a small display. Only scroll
    // if wrapped names actually need more room, keeping the acting seat visible.
    private var handFirstRoster: some View {
        ViewThatFits(in: .vertical) {
            handFirstRows.fixedSize(horizontal: false, vertical: true)
            ScrollViewReader { reader in
                ScrollView {
                    handFirstRows
                }
                .onChange(of: game.promptedPlayer, initial: true) { _, seat in
                    reader.scrollTo(seat, anchor: .center)
                }
            }
        }
        .frame(maxHeight: compactHeight ? 142 : game.players.count > 6 ? 232 : 172)
        .fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder private var handFirstRows: some View {
        let count = game.players.count
        if session?.fourAcross == true {
            // Keep turn order, putting the extra seat in the first row.
            let first = count <= 4 ? count : (count + 1) / 2
            VStack(spacing: gap) {
                handFirstRow(game.players.prefix(first))
                if first < count { handFirstRow(game.players.dropFirst(first)) }
            }
        } else {
            ViewThatFits(in: .horizontal) {
                if count >= 7 && !game.players.contains(where: { $0.name.count > 12 }) {
                    crowdedTable(columns: 4).frame(minWidth: 350, idealWidth: 350)
                }
                if count == 3 || count >= 5 {
                    crowdedTable(columns: 3).frame(minWidth: 292, idealWidth: 292)
                }
                grid(columns: 2)
            }
        }
    }

    private func handFirstRow(_ players: ArraySlice<Game.Player>) -> some View {
        HStack(spacing: gap) {
            ForEach(players) { player in
                seat(player) {
                    VStack(spacing: 1) {
                        name(player, size: players.count == 4 ? 11 : 12)
                        handFirstCounters(player, wide: players.count <= 2)
                    }
                    .padding(.horizontal, 3)
                    .padding(.vertical, 4)
                    .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity)
                }
                .id(player.id)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    private func handFirstCounters(_ player: Game.Player, wide: Bool) -> some View {
        let points = PreviewArt(path: "victory-point.png", fallback: "trophy").clipShape(Circle())
        let cards = handFirstStat(player.cards, art: PreviewArt(path: "icons/hand.webp"))
        let development = handFirstStat(player.developmentCards, art: DevelopmentArt(face: "back"))
        let knights = handFirstStat(player.knights, art: PreviewArt(path: "icons/knight.webp", fallback: "shield.fill"),
                                     awarded: game.armyHolder == player.id)
        let road = handFirstStat(player.roadLength, art: PreviewArt(path: "icons/road.webp"),
                                  awarded: game.roadHolder == player.id)
        return HStack(spacing: 1) {
            if wide {
                handFirstStat(player.points, art: points)
                cards
                development
                knights
                road
            } else {
                VStack(spacing: 0) {
                    points.frame(width: 18, height: 18)
                    Text(player.points.formatted())
                        .font(.system(size: 14, weight: .heavy, design: .rounded))
                        .lineLimit(1).minimumScaleFactor(0.8)
                }
                .frame(width: 19)
                VStack(spacing: 0) {
                    HStack(spacing: 1) { cards; development }
                    HStack(spacing: 1) { knights; road }
                }
            }
        }
    }

    // Prefer a large icon beside its count. On very narrow seats or with
    // multiple digits the number can overlap the lower corner of the icon.
    @ViewBuilder private func handFirstStat(_ value: Int?, art: some View, awarded: Bool = false) -> some View {
        if let value {
            let icon = art.background(awarded ? Color(hex: "ffdc70") : .clear, in: Circle())
            let number = Text(value.formatted()).font(.system(size: 12, weight: .bold, design: .rounded))
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 1) {
                    icon.frame(width: 18, height: 18)
                    number
                }.fixedSize()
                HStack(spacing: 1) {
                    icon.frame(width: 15, height: 16)
                    number
                }.fixedSize()
                icon.frame(width: 16, height: 16)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                    .overlay(alignment: .bottomTrailing) {
                        number.lineLimit(1).minimumScaleFactor(0.85)
                            .padding(.horizontal, 1)
                            .background(paper.opacity(0.94), in: RoundedRectangle(cornerRadius: 4))
                    }
            }
            .frame(minWidth: 0, maxWidth: .infinity)
            .frame(height: 19)
        }
    }

    private func active(_ player: Game.Player) -> Bool {
        game.phase != "gameOver" && game.promptedPlayer == player.id
    }

    private func seatSummary(_ player: Game.Player) -> String {
        var facts = [String]()
        if active(player) { facts.append("Active player") }
        if game.discarding.contains(player.id) { facts.append(store.t("Discarding")) }
        if player.connected == false { facts.append(store.t("Disconnected")) }
        facts.append("\(store.t("Victory points")) \(player.points)")
        facts.append("\(store.t("Resource cards")) \(player.cards)")
        if let count = player.developmentCards { facts.append("\(store.t("Development cards")) \(count)") }
        if let knights = player.knights { facts.append("\(store.t("Knights played")) \(knights)") }
        if let length = player.roadLength { facts.append("Road length \(length)") }
        if game.roadHolder == player.id { facts.append(store.t("Longest Road")) }
        if game.armyHolder == player.id { facts.append(store.t("Largest Army (+2)")) }
        return facts.joined(separator: ", ")
    }

    @ViewBuilder private func seat<Content: View>(_ player: Game.Player, @ViewBuilder content: () -> Content) -> some View {
        let face = content()
            .frame(minHeight: style == 5 ? 44 : nil)
            .background { plate(player) }
            .opacity(player.retired ? 0.55 : 1)
        if style == 5, let onOwnSeat {
            if player.id == game.seat && !player.retired && store.snapshot.spectating != true {
                Button(action: onOwnSeat) { face.contentShape(Rectangle()) }
                    .buttonStyle(.plain)
                    .accessibilityLabel("\(player.name), your seat")
                    .accessibilityValue(seatSummary(player))
                    .accessibilityHint("Shows your remaining pieces")
                    .accessibilityIdentifier("preview-own-seat")
            } else {
                face.accessibilityElement(children: .ignore)
                    .accessibilityLabel(player.name)
                    .accessibilityValue(seatSummary(player))
            }
        } else {
            face
        }
    }

    // Distribute the remainder across rows, in turn order, e.g. 2+3 for
    // five players and either 4+4 or 2+3+3 for eight players.
    private func crowdedTable(columns: Int) -> some View {
        let players = game.players
        let floating = style == 2 || style == 7
        let rows = max(1, (players.count + columns - 1) / columns)
        return VStack(spacing: gap) {
            ForEach(0..<rows, id: \.self) { row in
                let start = row * players.count / rows
                let end = (row + 1) * players.count / rows
                crowdedRow(players[start..<end])
            }
        }
        .padding(floating ? 3 : 0)
        .background(floating ? paper : .clear, in: RoundedRectangle(cornerRadius: style == 2 ? 14 : 3))
    }

    private func crowdedRow(_ players: ArraySlice<Game.Player>) -> some View {
        HStack(spacing: gap) {
            ForEach(players) { player in
                seat(player) {
                    if players.count == 4 || (style == 5 && player.name.count > 12) {
                        compact(player, stacked: true).frame(maxHeight: .infinity)
                    } else {
                        crowdedSeat(player)
                    }
                }
                .id(player.id)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    private func crowdedSeat(_ player: Game.Player) -> some View {
        VStack(spacing: 2) {
            HStack(spacing: 2) {
                name(player)
                Spacer(minLength: 0)
                victory(player, prominent: false, ruled: false).fixedSize()
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 1) {
                    stock(player, ruled: false)
                    progress(player, ruled: false)
                }
                VStack(spacing: 1) {
                    HStack(spacing: 4) { stock(player, ruled: false) }
                    HStack(spacing: 4) { progress(player, ruled: false) }
                }
            }
        }
        .font(.system(size: 11, weight: .bold, design: .rounded))
        .padding(.horizontal, 4)
        .padding(.vertical, 4)
        .frame(maxWidth: .infinity, minHeight: 40, maxHeight: .infinity)
    }

    private func grid(columns: Int, broadcast: Bool = false) -> some View {
        let items = Array(repeating: GridItem(.flexible(minimum: 0), spacing: gap), count: columns)
        let floating = style == 2 || style == 7
        return LazyVGrid(columns: items, spacing: gap) {
            ForEach(game.players) { player in
                seat(player) {
                    if broadcast {
                        scoreboard(player)
                    } else {
                        compact(player, stacked: columns == 2)
                    }
                }
                .id(player.id)
            }
        }
        .padding(floating ? 3 : 0)
        .background(floating ? paper : .clear, in: RoundedRectangle(cornerRadius: style == 2 ? 14 : 3))
    }

    private func plate(_ player: Game.Player) -> some View {
        let tint = Color(hex: player.color)
        let shape = RoundedRectangle(cornerRadius: radius)
        let strength = deep ? 0.27 : style == 10 ? 0.22 : 0.32
        return shape.fill(paper)
            .overlay(shape.fill(tint.opacity(strength)))
            .overlay {
                if active(player) { shape.strokeBorder(Color.black, lineWidth: 2) }
            }
    }

    private func name(_ player: Game.Player, size: CGFloat = 12) -> some View {
        return HStack(spacing: 3) {
            PlayerBanner(flag: player.flag, palette: store.catalog.flagPalette,
                         color: Color(hex: player.color), height: style == 7 ? 14 : 11)
            SeatName(name: player.name, size: size, design: serif ? .serif : .rounded)
                .layoutPriority(1)
            if player.connected == false {
                Image(systemName: "wifi.slash")
            } else if game.discarding.contains(player.id) {
                Image(systemName: "trash.fill")
            } else if game.roadHolder == player.id && player.roadLength == nil {
                PreviewArt(path: "icons/road.webp").frame(width: 14, height: 14)
            }
        }
        .font(.system(size: 10, weight: .bold))
    }

    private func compact(_ player: Game.Player, stacked: Bool) -> some View {
        let tight = stacked || style == 9
        let centered = [2, 4, 5, 7, 9, 10].contains(style)
        return VStack(alignment: centered ? .center : .leading, spacing: tight ? 2 : 4) {
            if style == 4 { counts(player) }
            name(player, size: style == 9 ? 12 : 13)
            if style != 4 { counts(player) }
        }
        .padding(.horizontal, 4)
        .padding(.vertical, tight ? 3 : 5)
        .frame(maxWidth: .infinity, minHeight: tight ? 40 : 46)
    }

    private func scoreboard(_ player: Game.Player) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            name(player, size: 13)
            counts(player, prominent: true)
        }
        .padding(.horizontal, 5)
        .padding(.vertical, 3)
        .frame(maxWidth: .infinity, minHeight: 42)
    }

    private var ledger: some View {
        VStack(spacing: 0) {
            ForEach(game.players) { player in
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 4) {
                        name(player, size: 13)
                        Spacer(minLength: 0)
                        counts(player, ruled: true).frame(width: 160)
                    }
                    .frame(minWidth: 265)
                    VStack(spacing: 2) {
                        name(player)
                        counts(player)
                    }
                }
                .padding(.horizontal, 6)
                .frame(maxWidth: .infinity, minHeight: 23)
                .background { plate(player) }
            }
        }
    }

    private func counts(_ player: Game.Player, prominent: Bool = false, ruled: Bool = false) -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: ruled ? 0 : 2) {
                inventory(player, prominent: prominent, ruled: ruled)
                progress(player, ruled: ruled)
            }
            VStack(spacing: 1) {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: style == 5 ? 1 : 4) { inventory(player, prominent: prominent, ruled: false) }
                    VStack(spacing: 1) {
                        victory(player, prominent: prominent, ruled: false)
                        HStack(spacing: 1) { stock(player, ruled: false) }
                    }
                }
                HStack(spacing: 5) { progress(player, ruled: false) }
            }
        }
        .font(.system(size: 11, weight: .bold, design: .rounded))
        .frame(maxWidth: 169)
    }

    @ViewBuilder private func inventory(_ player: Game.Player, prominent: Bool, ruled: Bool) -> some View {
        victory(player, prominent: prominent, ruled: ruled)
        if !ruled { Spacer(minLength: 0) }
        stock(player, ruled: ruled)
    }

    private func victory(_ player: Game.Player, prominent: Bool, ruled: Bool) -> some View {
        HStack(spacing: 2) {
            PreviewArt(path: "victory-point.png", fallback: "trophy").clipShape(Circle())
                .frame(width: prominent ? 15 : 13, height: prominent ? 15 : 13)
            Text(player.points.formatted()).font(.system(size: prominent ? 16 : 11, weight: .heavy, design: .rounded))
        }
        .frame(width: ruled ? 32 : nil)
    }

    @ViewBuilder private func stock(_ player: Game.Player, ruled: Bool) -> some View {
        HStack(spacing: 1) {
            PreviewArt(path: "icons/hand.webp").frame(width: 13, height: 14)
            Text(player.cards.formatted())
        }
        .frame(width: ruled ? 32 : nil)
        if let count = player.developmentCards {
            if !ruled { Spacer(minLength: 0) }
            HStack(spacing: 1) {
                DevelopmentArt(face: "back").frame(width: 10, height: 15)
                Text(count.formatted())
            }
            .frame(width: ruled ? 32 : nil)
        }
    }

    @ViewBuilder private func progress(_ player: Game.Player, ruled: Bool) -> some View {
        if let knights = player.knights {
            if !ruled { Spacer(minLength: 0) }
            HStack(spacing: 1) {
                PreviewArt(path: "icons/knight.webp", fallback: "shield.fill")
                    .frame(width: 13, height: 14)
                    .background(game.armyHolder == player.id ? Color(hex: "ffdc70") : .clear, in: Circle())
                Text(knights.formatted())
            }
            .frame(width: ruled ? 32 : nil)
        }
        if let length = player.roadLength {
            if !ruled { Spacer(minLength: 0) }
            HStack(spacing: 1) {
                PreviewArt(path: "icons/road.webp")
                    .frame(width: 14, height: 14)
                    .background(game.roadHolder == player.id ? Color(hex: "ffdc70") : .clear, in: Circle())
                Text(length.formatted())
            }
            .frame(width: ruled ? 32 : nil)
        }
    }
}

struct PreviewHandAwards: View {
    let game: Game

    static func hasAwards(_ game: Game) -> Bool {
        game.seat >= 0 && (game.roadHolder == game.seat || game.armyHolder == game.seat) &&
            game.players.contains { $0.id == game.seat && !$0.retired }
    }

    var body: some View {
        if Self.hasAwards(game) {
            HStack(spacing: 6) {
                if game.roadHolder == game.seat {
                    ribbon("Longest Road", compact: "Road", icon: "road")
                }
                if game.armyHolder == game.seat {
                    ribbon("Largest Army", compact: "Army", icon: "knight")
                }
            }
        }
    }

    private func ribbon(_ title: String, compact: String, icon: String) -> some View {
        let ink = Color(hex: "462510")
        return HStack(spacing: 4) {
            PreviewArt(path: "icons/" + icon + ".webp")
                .frame(width: 22, height: 22)
                .shadow(color: ink.opacity(0.3), radius: 0.5, y: 1)
            ViewThatFits(in: .horizontal) {
                Text(title).fixedSize()
                Text(title).font(.system(size: 11, weight: .bold, design: .serif)).fixedSize()
                Text(compact).fixedSize()
            }
            .font(.system(size: 13, weight: .bold, design: .serif))
            Text("+2")
                .font(.system(size: 12, weight: .heavy, design: .rounded))
                .foregroundStyle(Color(hex: "fff0be"))
                .frame(width: 23, height: 21)
                .background(ink, in: Capsule())
        }
        .foregroundStyle(ink)
        .padding(.horizontal, 6)
        .frame(height: 32)
        .background(LinearGradient(colors: [Color(hex: "fff2bd"), Color(hex: "efbe68")],
                                   startPoint: .top, endPoint: .bottom), in: Capsule())
        .overlay(Capsule().strokeBorder(ink.opacity(0.56), lineWidth: 1))
        .shadow(color: ink.opacity(0.2), radius: 1, y: 1)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(title + ", 2 victory points")
        .accessibilityIdentifier("hand-award-" + icon)
    }
}

struct PreviewCardFace: View {
    let resource: Terrain
    var copies = 1
    @Environment(\.gameTheme) private var theme

    var body: some View {
        if theme.skeuomorphic, let art = ThemeArt.resource(resource, theme: theme, card: true)?.cgImage {
            CardScan(art: art, copies: copies)
        } else {
            ZStack {
                RoundedRectangle(cornerRadius: 7).fill(theme.color("panel"))
                RoundedRectangle(cornerRadius: 7).fill(theme.color(resource.id).opacity(0.31))
                Group {
                    if let image = ThemeArt.resource(resource, theme: theme) {
                        Image(uiImage: image).resizable().interpolation(.high).scaledToFit()
                    } else {
                        Image(systemName: resource.icon).resizable().scaledToFit()
                    }
                }
                .padding(.horizontal, 5).padding(.bottom, 13)
            }
            .aspectRatio(2.0 / 3, contentMode: .fit)
        }
    }
}

struct PreviewHand: View {
    let style: Int
    let game: Game
    let store: GameStore
    let raised: Int?
    @Environment(\.gameTheme) private var theme
    let onResource: (Terrain) -> Void
    let onDevelopment: (Int) -> Void
    let draft: PreviewDeal?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var palette: PreviewPalette { PreviewPalette(style: style) }
    @AppStorage("OpenHexes.counts") private var showCounts = true
    private var compact: Bool { [2, 4, 8, 9].contains(style) }
    private var fan: Bool { style == 5 }
    private var total: Int { Terrain.resources.count + (game.dev.isEmpty ? 0 : 1) }

    var body: some View {
        Group {
            if fan && !game.dev.isEmpty {
                // Preserve 44pt between resource taps even on a 320pt display.
                ViewThatFits(in: .horizontal) {
                    cards(narrow: false).frame(minWidth: 334, idealWidth: 334)
                    cards(narrow: true)
                }
            } else {
                cards(narrow: false)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: compact ? (style == 9 ? 44 : 62) : 120)
        .buttonStyle(.plain)
        .foregroundStyle(palette.ink)
    }

    private func cards(narrow: Bool) -> some View {
        HStack(spacing: fan && theme.skeuomorphic ? -7 : 3) {
            ForEach(Array(Terrain.resources.enumerated()), id: \.element.id) { index, resource in
                button(resource, index: index)
            }
            if !game.dev.isEmpty {
                if fan {
                    PreviewDevelopmentFan(cards: game.dev, raised: raised, open: onDevelopment)
                        .frame(width: narrow ? 70 : (game.dev.count > 1 ? 96 : 74))
                        .frame(maxHeight: narrow ? 84 : 104)
                        .padding(.leading, 6)
                } else { button(nil, index: total - 1) }
            }
        }
        .padding(.horizontal, fan && !narrow ? 6 : 0)
        .padding(.vertical, fan ? 5 : 0)
    }

    private func button(_ resource: Terrain?, index: Int) -> some View {
        let count = resource.map { game.hand[$0.id, default: 0] } ?? game.dev.count
        let discarding = game.pendingDiscard > 0
        let editing = draft != nil && draft?.bank != true && (discarding || game.trade == nil || draft?.editing == true)
        let picked = resource.flatMap { item -> Int? in
            guard editing, let draft else { return nil }
            return (discarding ? draft.discarded : draft.give)[item.id]
        } ?? 0
        let remaining = discarding ? max(0, count - picked) : count
        let canAdd = resource.map { draft?.canAddFromHand($0, game) ?? true } ?? true
        let label = store.t(resource?.name ?? "Development cards")
        let delta = fan && theme.skeuomorphic ? Double(index) - Double(total - 1) / 2 : 0
        let value = resource != nil && editing && discarding ? "\(remaining) remaining, \(picked) selected" :
            (picked == 0 ? count.formatted() : "\(count) held, \(picked) selected")
        return Button {
            if let resource { onResource(resource) } else { onDevelopment(0) }
        } label: {
            Group {
                if compact { chip(resource, count: remaining) } else { card(resource, count: remaining) }
            }
            .frame(maxWidth: .infinity, minHeight: 44)
            .overlay {
                if fan && editing && resource != nil && !discarding { plus(enabled: canAdd) }
            }
            .contentShape(Rectangle())
        }
        .disabled(resource != nil && draft != nil && (!editing || !canAdd))
        .accessibilityLabel(label)
        .accessibilityValue(value)
        .accessibilityHint(resource == nil || !editing ? "" : (discarding ? "Set one aside" : "Add one to your offer"))
        .accessibilityIdentifier(resource.map { "hand-" + $0.id } ?? "turn-cards")
        .overlay {
            if picked > 0, let resource, let draft {
                Button { draft.subtractFromHand(resource, game) } label: {
                    Text("−\(picked)").font(.system(size: 14, weight: .bold, design: .rounded))
                        .foregroundStyle(.white).padding(.horizontal, 7).frame(minHeight: 24)
                        .background(Color(hex: "a63220"), in: Capsule())
                        .overlay(Capsule().strokeBorder(.white.opacity(0.86)))
                        .contentTransition(.numericText())
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .accessibilityLabel("Remove one \(label) from the \(discarding ? "discard" : "offer")")
                .accessibilityValue(value)
                .accessibilityIdentifier("hand-minus-" + resource.id)
                .offset(y: -44)
            }
        }
        .onChange(of: picked) { _, _ in
            if editing && discarding && UIAccessibility.isVoiceOverRunning {
                UIAccessibility.post(notification: .announcement, argument: "\(label), \(value)")
            }
        }
        .rotationEffect(.degrees(delta * 3.3))
        .offset(y: reduceMotion || !theme.skeuomorphic || picked == 0 ? 0 : -5)
        .animation(reduceMotion ? nil : .snappy(duration: 0.22), value: picked)
        .offset(y: CGFloat(delta * delta * 1.4 - (fan ? 3 : 0)))
    }

    private func plus(enabled: Bool) -> some View {
        Image(systemName: "plus")
            .font(.system(size: 15, weight: .heavy))
            .foregroundStyle(.white)
            .frame(width: 27, height: 27)
            .background(Color(hex: enabled ? "285843" : "64594a"), in: Circle())
            .overlay(Circle().strokeBorder(.white.opacity(0.88), lineWidth: 1.5))
            .opacity(enabled ? 1 : 0.58)
    }

    private func chip(_ resource: Terrain?, count: Int) -> some View {
        let inline = style == 9
        let layout = inline ? AnyLayout(HStackLayout(spacing: 2)) : AnyLayout(VStackLayout(spacing: 2))
        return layout {
            Group {
                if let resource {
                    PreviewArt(path: "icons/" + resource.id + ".webp")
                } else {
                    DevelopmentArt(face: "back")
                }
            }
            .frame(maxWidth: inline ? 22 : 34, maxHeight: inline ? 24 : 29)
            Text(count.formatted()).font(.system(size: inline ? 14 : 16, weight: .bold, design: .rounded))
                .monospacedDigit().lineLimit(1).minimumScaleFactor(0.75)
        }
        .padding(.horizontal, 2)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(palette.surface, in: RoundedRectangle(cornerRadius: style == 8 ? 5 : 11))
        .overlay {
            RoundedRectangle(cornerRadius: style == 8 ? 5 : 11)
                .strokeBorder(palette.accent.opacity(resource == nil ? 0.68 : 0.22), lineWidth: 1)
        }
    }

    private func card(_ resource: Terrain?, count: Int) -> some View {
        Group {
            if let resource {
                PreviewCardFace(resource: resource, copies: count)
                    .grayscale(count == 0 ? 1 : 0)
                    .opacity(count == 0 ? 0.43 : 1)
            } else {
                DevelopmentArt(face: "back")
            }
        }
        .aspectRatio(2.0 / 3, contentMode: .fit)
        .overlay(alignment: .bottomTrailing) {
            Text(count.formatted())
                .font(.system(size: 14, weight: .heavy, design: style == 3 ? .serif : .rounded))
                .monospacedDigit().lineLimit(1).minimumScaleFactor(0.8)
                .padding(.horizontal, 5)
                .frame(minWidth: 21, minHeight: 21)
                .foregroundStyle(style == 10 ? Color.white : palette.ink)
                .background(style == 10 ? palette.accent : palette.surface, in: RoundedRectangle(cornerRadius: style == 10 ? 12 : 4))
                .padding(.trailing, fan && theme.skeuomorphic ? 8 : 2)
                .padding(.bottom, fan ? 4 : 2)
                .opacity(resource == nil || showCounts || draft != nil || game.pendingDiscard > 0 ? 1 : 0)
        }
    }
}
#endif
