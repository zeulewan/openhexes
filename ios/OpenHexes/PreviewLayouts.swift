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

    var body: some View {
        Group {
            if let artwork = ThemeArt.asset("themes/tabletop/" + path) {
                Image(uiImage: artwork).resizable().scaledToFit()
            } else {
                Image(systemName: fallback).resizable().scaledToFit()
            }
        }
        .accessibilityHidden(true)
    }
}

struct PreviewRoster: View {
    let style: Int
    let game: Game
    let store: GameStore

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
            if style == 3 {
                ledger
            } else if (5...6).contains(game.players.count) {
                ViewThatFits(in: .horizontal) {
                    crowdedTable.frame(minWidth: 310, idealWidth: 310)
                    grid(columns: 2, broadcast: style == 8)
                }
            } else if [1, 5, 8].contains(style) {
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

    private func active(_ player: Game.Player) -> Bool {
        game.phase == "discard" ? game.discarding.contains(player.id) : game.promptedPlayer == player.id
    }

    // Keep turn order, with two full-width rows even at five seats.
    // Moving points to the name line leaves room for the four other counts.
    private var crowdedTable: some View {
        let players = game.players
        let floating = style == 2 || style == 7
        return VStack(spacing: gap) {
            crowdedRow(players.dropLast(3))
            crowdedRow(players.suffix(3))
        }
        .padding(floating ? 3 : 0)
        .background(floating ? paper : .clear, in: RoundedRectangle(cornerRadius: style == 2 ? 14 : 3))
    }

    private func crowdedRow(_ players: ArraySlice<Game.Player>) -> some View {
        HStack(spacing: gap) {
            ForEach(players) { player in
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
                .padding(.leading, style == 8 ? 7 : 4)
                .padding(.trailing, 4)
                .padding(.vertical, 4)
                .frame(maxWidth: .infinity, minHeight: 40, maxHeight: .infinity)
                .background { plate(player) }
                .opacity(player.retired ? 0.55 : 1)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    private func grid(columns: Int, broadcast: Bool = false) -> some View {
        let items = Array(repeating: GridItem(.flexible(minimum: 0), spacing: gap), count: columns)
        let floating = style == 2 || style == 7
        return LazyVGrid(columns: items, spacing: gap) {
            ForEach(game.players) { player in
                Group {
                    if broadcast {
                        scoreboard(player)
                    } else {
                        compact(player, stacked: columns == 2)
                    }
                }
                .background { plate(player) }
                .opacity(player.retired ? 0.55 : 1)
            }
        }
        .padding(floating ? 3 : 0)
        .background(floating ? paper : .clear, in: RoundedRectangle(cornerRadius: style == 2 ? 14 : 3))
    }

    private func plate(_ player: Game.Player) -> some View {
        let tint = Color(hex: player.color)
        let shape = RoundedRectangle(cornerRadius: radius)
        let live = active(player)
        return shape.fill(paper)
            .overlay(shape.fill(tint.opacity(deep ? 0.27 : style == 10 ? 0.22 : 0.32)))
            .overlay(alignment: style == 8 ? .leading : .top) {
                if style == 8 {
                    Rectangle().fill(tint).frame(width: 4)
                } else if style == 5 || style == 4 {
                    Rectangle().fill(tint).frame(height: 3)
                }
            }
            .clipShape(shape)
            .overlay(shape.strokeBorder(live ? ink : tint.opacity(0.44), lineWidth: live ? 1.8 : 0.6))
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
            } else if active(player) {
                Image(systemName: "play.fill").font(.system(size: 8, weight: .bold))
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
        .padding(.leading, 8)
        .padding(.trailing, 5)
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
        .overlay(Rectangle().strokeBorder(ink.opacity(0.32)))
    }

    private func counts(_ player: Game.Player, prominent: Bool = false, ruled: Bool = false) -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: ruled ? 0 : 2) {
                inventory(player, prominent: prominent, ruled: ruled)
                progress(player, ruled: ruled)
            }
            VStack(spacing: 1) {
                HStack(spacing: 4) { inventory(player, prominent: prominent, ruled: false) }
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
                PreviewArt(path: "development/back.webp").frame(width: 10, height: 15)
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
        game.seat >= 0 && (game.roadHolder == game.seat || game.armyHolder == game.seat)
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

struct PreviewHand: View {
    let style: Int
    let game: Game
    let store: GameStore
    let onResource: (Terrain) -> Void
    let onDevelopment: () -> Void
    let draft: PreviewDeal?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var palette: PreviewPalette { PreviewPalette(style: style) }
    private var compact: Bool { [2, 4, 8, 9].contains(style) }
    private var fan: Bool { style == 5 }
    private var total: Int { Terrain.resources.count + (game.dev.isEmpty ? 0 : 1) }

    var body: some View {
        HStack(spacing: fan ? -7 : 4) {
            ForEach(Array(Terrain.resources.enumerated()), id: \.element.id) { index, resource in
                button(resource, index: index)
            }
            if !game.dev.isEmpty { button(nil, index: total - 1) }
        }
        .padding(.horizontal, fan ? 12 : 0)
        .padding(.vertical, fan ? 10 : 0)
        .frame(maxWidth: .infinity, maxHeight: compact ? (style == 9 ? 44 : 62) : 120)
        .buttonStyle(.plain)
        .foregroundStyle(palette.ink)
    }

    private func button(_ resource: Terrain?, index: Int) -> some View {
        let count = resource.map { game.hand[$0.id, default: 0] } ?? game.dev.count
        let picked = resource.flatMap { item -> Int? in
            guard let draft else { return nil }
            return (game.pendingDiscard > 0 ? draft.discarded : draft.give)[item.id]
        } ?? 0
        let delta = fan ? Double(index) - Double(total - 1) / 2 : 0
        return Button {
            if let resource { onResource(resource) } else { onDevelopment() }
        } label: {
            Group {
                if compact {
                    chip(resource, count: count)
                } else {
                    card(resource, count: count)
                }
            }
            .frame(maxWidth: .infinity, minHeight: 44)
            .contentShape(Rectangle())
        }
        .overlay(alignment: .top) {
            if picked > 0 && (draft?.editing == true || game.trade == nil) {
                Text("−\(picked)").font(.system(size: 14, weight: .bold, design: .rounded))
                    .foregroundStyle(.white).padding(.horizontal, 7).frame(minHeight: 24)
                    .background(palette.accent, in: Capsule())
                    .overlay(Capsule().strokeBorder(.white.opacity(0.86)))
                    .offset(y: -4).contentTransition(.numericText())
                    .allowsHitTesting(false)
            }
        }
        .rotationEffect(.degrees(delta * 3.3))
        .offset(y: reduceMotion || picked == 0 ? 0 : -5)
        .animation(reduceMotion ? nil : .snappy(duration: 0.22), value: picked)
        .offset(y: CGFloat(delta * delta * 1.4 - (fan ? 3 : 0)))
        .accessibilityLabel(store.t(resource?.name ?? "Development cards"))
        .accessibilityValue(picked == 0 ? count.formatted() : "\(count) held, \(picked) selected")
        .accessibilityIdentifier(resource.map { "hand-" + $0.id } ?? "turn-cards")
    }

    private func chip(_ resource: Terrain?, count: Int) -> some View {
        let path = resource.map { "icons/" + $0.id + ".webp" } ?? "development/back.webp"
        let inline = style == 9
        let layout = inline ? AnyLayout(HStackLayout(spacing: 2)) : AnyLayout(VStackLayout(spacing: 2))
        return layout {
            PreviewArt(path: path).frame(maxWidth: inline ? 22 : 34, maxHeight: inline ? 24 : 29)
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
        let path = resource.map { "cards/" + $0.id + ".webp" } ?? "development/back.webp"
        return PreviewArt(path: path)
            .aspectRatio(2.0 / 3, contentMode: .fit)
            .overlay(alignment: .bottomTrailing) {
                Text(count.formatted())
                    .font(.system(size: 14, weight: .heavy, design: style == 3 ? .serif : .rounded))
                    .monospacedDigit()
                    .padding(.horizontal, 5)
                    .frame(minWidth: 21, minHeight: 21)
                    .foregroundStyle(style == 10 ? Color.white : palette.ink)
                    .background(style == 10 ? palette.accent : palette.surface, in: RoundedRectangle(cornerRadius: style == 10 ? 12 : 4))
                    .padding(.trailing, fan ? 8 : 2)
                    .padding(.bottom, fan ? 4 : 2)
            }
    }
}
#endif
