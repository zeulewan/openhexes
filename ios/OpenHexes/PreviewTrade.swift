#if OPENHEXES_PREVIEWS
import SwiftUI

/// The preview host supplies this selection as the proposal's recipient list.
/// It never overrides the sender of an incoming counteroffer.
struct PreviewRecipient: View {
    let game: Game
    let store: GameStore
    @Binding var recipient: Int?

    var body: some View {
        let players = game.players.filter { !$0.retired && $0.id != game.seat }
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                option(nil)
                ForEach(players) { player in option(player) }
            }
        }
        .onChange(of: players.map(\.id)) { _, ids in
            if let current = recipient, !ids.contains(current) { recipient = nil }
        }
    }

    private func option(_ player: Game.Player?) -> some View {
        let selected = recipient == player?.id
        return Button {
            recipient = player?.id
        } label: {
            HStack(spacing: 5) {
                if let player {
                    PlayerBanner(flag: player.flag, palette: store.catalog.flagPalette, color: Color(hex: player.color), height: 14)
                    Text(player.name)
                } else {
                    Label("All", systemImage: "person.2.fill")
                }
            }
            .font(.subheadline.weight(.semibold))
            .padding(.horizontal, 11)
            .frame(minHeight: 44)
            .background(selected ? Color.accentColor.opacity(0.14) : Color.secondary.opacity(0.08), in: Capsule())
            .overlay(Capsule().strokeBorder(selected ? Color.accentColor : .clear, lineWidth: 1.5))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityIdentifier("trade-recipient-" + (player?.id.description ?? "all"))
    }
}

/// Only the editor changes. The real TradePanel still validates and submits the terms.
struct PreviewTrade: View {
    let style: Int
    let game: Game
    let store: GameStore
    @Binding var offered: [String: Int]
    @Binding var requested: [String: Int]

    @State private var side = Side.give
    @Environment(\.gameTheme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize

    fileprivate enum Side: String, CaseIterable {
        case give, get
        var other: Side { self == .give ? .get : .give }
        var key: String { self == .give ? "You give" : "You get" }
    }

    var body: some View {
        VStack(spacing: 12) {
            switch style {
            case 1:
                ForEach(Side.allCases, id: \.self) { direction in
                    tray(direction)
                    choices(direction)
                }
            case 2:
                balance
            case 3:
                tabs
                tray(side)
                choices(side, cards: true)
                changeSide
            case 4:
                presets(inbox: true)
                tabs
                choices(side)
                tray(side)
            case 5:
                Text("Tap cards to offer").font(.subheadline.bold())
                choices(.give, cards: true)
                tray(.give)
                Divider()
                choices(.get)
                tray(.get)
            case 7:
                tabs
                choices(side)
                tray(side)
            case 8:
                columns
            case 9:
                splitSummary
                choices(side)
                HStack {
                    Button("Clear this side") { amounts(side).wrappedValue = [:] }
                        .disabled(total(side) == 0)
                        .frame(minHeight: 44)
                    Spacer()
                    changeSide
                }
                .font(.subheadline)
            default:
                presets(inbox: false)
                tabs
                choices(side, cards: true)
                tray(side)
            }
        }
    }

    private func amounts(_ side: Side) -> Binding<[String: Int]> {
        side == .give ? $offered : $requested
    }

    private func count(_ resource: Terrain, _ side: Side) -> Int {
        amounts(side).wrappedValue[resource.id, default: 0]
    }

    private func total(_ side: Side) -> Int {
        amounts(side).wrappedValue.values.reduce(0, +)
    }

    private func limit(_ resource: Terrain, _ side: Side) -> Int {
        side == .give ? game.hand[resource.id, default: 0] : game.resourceStock
    }

    private func canAdd(_ resource: Terrain, _ side: Side) -> Bool {
        count(resource, side.other) == 0 && count(resource, side) < limit(resource, side)
    }

    private func change(_ resource: Terrain, _ direction: Side, adding: Bool) {
        let current = count(resource, direction)
        guard adding ? canAdd(resource, direction) : current > 0 else { return }
        amounts(direction).wrappedValue[resource.id] = current + (adding ? 1 : -1)
    }

    private var tabs: some View {
        Picker(store.t("Trade"), selection: $side) {
            ForEach(Side.allCases, id: \.self) { direction in
                Text("\(store.t(direction.key)) · \(total(direction))").tag(direction)
            }
        }
        .pickerStyle(.segmented)
        .accessibilityIdentifier("trade-side")
    }

    private var changeSide: some View {
        Button {
            side = side.other
        } label: {
            HStack {
                if side == .get { Image(systemName: "chevron.left") }
                Text(store.t(side.other.key))
                if side == .give { Image(systemName: "chevron.right") }
            }
            .font(.subheadline.bold())
            .padding(.horizontal, 8).frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .accessibilityIdentifier("trade-switch-side")
    }

    private func art(_ resource: Terrain, card: Bool = false) -> some View {
        let fullCard = card && theme.skeuomorphic ? ThemeArt.asset("themes/tabletop/cards/\(resource.id).webp") : nil
        return Group {
            if let image = fullCard ?? ThemeArt.resource(resource, theme: theme) {
                Image(uiImage: image).resizable().scaledToFit()
            } else {
                Image(systemName: resource.icon).resizable().scaledToFit()
            }
        }
        .accessibilityHidden(true)
    }

    private func identifier(_ resource: Terrain, _ side: Side) -> String {
        "trade-" + side.rawValue + "-" + resource.id
    }

    private func label(_ resource: Terrain, _ side: Side) -> String {
        store.t(side.key) + " · " + store.t(resource.name)
    }

    private func tray(_ direction: Side) -> some View {
        let picked = Terrain.resources.filter { count($0, direction) > 0 }
        return VStack(alignment: .leading, spacing: 4) {
            Text(store.t(direction.key)).font(.caption.bold()).foregroundStyle(.secondary)
            if picked.isEmpty {
                Text(store.t("Open to offers"))
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(picked) { resource in
                            let quantity = count(resource, direction)
                            Button {
                                change(resource, direction, adding: false)
                            } label: {
                                HStack(spacing: 5) {
                                    art(resource).frame(width: 26, height: 26)
                                    Text(quantity.formatted()).monospacedDigit()
                                    Image(systemName: "minus.circle.fill").foregroundStyle(.secondary)
                                }
                                .font(.subheadline.bold())
                                .padding(.horizontal, 9).frame(minHeight: 44)
                                .background(.background, in: RoundedRectangle(cornerRadius: 9))
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(label(resource, direction) + " −")
                            .accessibilityValue(quantity.formatted())
                            .accessibilityIdentifier(identifier(resource, direction) + "-minus")
                        }
                    }
                }
            }
        }
        .padding(9)
        .background(Color.secondary.opacity(0.08), in: RoundedRectangle(cornerRadius: 13))
    }

    private func choices(_ direction: Side, cards: Bool = false) -> some View {
        let count = typeSize.isAccessibilitySize ? 3 : 5
        return LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: count), spacing: 6) {
            ForEach(Terrain.resources) { resource in
                choice(resource, direction, cards: cards)
            }
        }
    }

    private func choice(_ resource: Terrain, _ direction: Side, cards: Bool) -> some View {
        let quantity = count(resource, direction)
        let enabled = canAdd(resource, direction)
        let keeps = max(0, limit(resource, .give) - quantity)
        let shape = RoundedRectangle(cornerRadius: 10)
        return Button {
            change(resource, direction, adding: true)
        } label: {
            VStack(spacing: 4) {
                if cards {
                    art(resource, card: true).frame(maxHeight: 89)
                } else {
                    art(resource).frame(height: 30)
                    Text(store.t(resource.name)).font(.caption)
                }
                if direction == .give {
                    Text("\(store.t("Keep")) \(keeps)").font(.caption2.bold())
                } else {
                    Text(quantity == 0 ? "+" : "+\(quantity)").font(.caption.bold())
                }
            }
            .lineLimit(1).minimumScaleFactor(0.72)
            .frame(maxWidth: .infinity, minHeight: 44)
            .padding(.vertical, 7)
            .padding(.horizontal, 2)
            .background(quantity > 0 ? Color.accentColor.opacity(0.12) : Color.secondary.opacity(0.08), in: shape)
            .overlay(shape.strokeBorder(quantity > 0 ? Color.accentColor : .clear, lineWidth: 1.5))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain).disabled(!enabled).opacity(enabled || quantity > 0 ? 1 : 0.42)
        .accessibilityLabel(label(resource, direction) + " +")
        .accessibilityValue(quantity.formatted())
        .accessibilityIdentifier(identifier(resource, direction))
    }
}

private extension PreviewTrade {
    var balance: some View {
        VStack(spacing: 6) {
            HStack {
                Text(store.t("You give"))
                Spacer()
                Image(systemName: "arrow.left.arrow.right")
                Spacer()
                Text(store.t("You get"))
            }
            .font(.caption.bold()).foregroundStyle(.secondary)
            ForEach(Terrain.resources) { resource in
                HStack(spacing: 5) {
                    shift(resource, .give)
                    art(resource).frame(width: 32, height: 32)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(store.t(resource.name)).font(.subheadline.weight(.semibold))
                        Text(store.t("you have {n}", ["n": limit(resource, .give)]))
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    shift(resource, .get)
                }
                .padding(.vertical, 5)
                .background(Color.secondary.opacity(0.07), in: RoundedRectangle(cornerRadius: 13))
            }
        }
    }

    func shift(_ resource: Terrain, _ direction: Side) -> some View {
        let quantity = count(resource, direction)
        let undo = count(resource, direction.other) > 0
        let enabled = undo || canAdd(resource, direction)
        return Button {
            change(resource, undo ? direction.other : direction, adding: !undo)
        } label: {
            HStack(spacing: 2) {
                if direction == .give { Image(systemName: "minus.circle.fill") }
                Text(quantity.formatted()).font(.body.monospacedDigit().bold())
                    .frame(minWidth: 24).foregroundStyle(.primary).opacity(quantity > 0 ? 1 : 0.4)
                if direction == .get { Image(systemName: "plus.circle.fill") }
            }
            .font(.title3)
            .padding(.horizontal, 6).frame(minHeight: 44).contentShape(Rectangle())
        }
        .disabled(!enabled)
        .accessibilityLabel(label(resource, undo ? direction.other : direction) + (undo ? " −" : " +"))
        .accessibilityValue(count(resource, undo ? direction.other : direction).formatted())
        .accessibilityIdentifier(identifier(resource, direction))
    }

    var columns: some View {
        let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 12)) : AnyLayout(HStackLayout(spacing: 9))
        return layout {
            ForEach(Side.allCases, id: \.self) { direction in
                VStack(spacing: 6) {
                    Text(store.t(direction.key)).font(.headline)
                    ForEach(Terrain.resources) { resource in
                        columnRow(resource, direction)
                    }
                }
                .padding(6)
                .background(Color.secondary.opacity(0.08), in: RoundedRectangle(cornerRadius: 15))
            }
        }
    }

    func columnRow(_ resource: Terrain, _ direction: Side) -> some View {
        let quantity = count(resource, direction)
        let enabled = canAdd(resource, direction)
        return HStack(spacing: 0) {
            Button {
                change(resource, direction, adding: true)
            } label: {
                HStack(spacing: 3) {
                    art(resource).frame(width: 26, height: 27)
                    Text(quantity.formatted()).monospacedDigit().bold()
                    Image(systemName: "plus").font(.caption.bold()).foregroundStyle(Color.accentColor)
                }
                .frame(maxWidth: .infinity, minHeight: 45)
                .contentShape(Rectangle())
            }
            .disabled(!enabled).opacity(enabled ? 1 : 0.5)
            .accessibilityLabel(label(resource, direction) + " +")
            .accessibilityValue(quantity.formatted())
            .accessibilityIdentifier(identifier(resource, direction))
            Button {
                change(resource, direction, adding: false)
            } label: {
                Image(systemName: "minus").font(.subheadline.bold())
                    .frame(width: 44, height: 45).contentShape(Rectangle())
            }
            .disabled(quantity == 0).opacity(quantity == 0 ? 0.25 : 1)
            .accessibilityLabel(label(resource, direction) + " −")
            .accessibilityValue(quantity.formatted())
            .accessibilityIdentifier(identifier(resource, direction) + "-minus")
        }
        .buttonStyle(.plain)
        .background(.background, in: RoundedRectangle(cornerRadius: 10))
    }

    var splitSummary: some View {
        HStack(spacing: 6) {
            ForEach(Side.allCases, id: \.self) { direction in
                let selected = side == direction
                let terms = Terrain.resources.compactMap { resource -> String? in
                    let n = count(resource, direction)
                    return n > 0 ? "\(n) \(store.t(resource.name))" : nil
                }
                let shape = RoundedRectangle(cornerRadius: 12)
                Button {
                    side = direction
                } label: {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(store.t(direction.key)).font(.caption.bold()).foregroundStyle(.secondary)
                        Text(terms.isEmpty ? store.t("Open to offers") : terms.joined(separator: ", "))
                            .font(.subheadline.bold()).multilineTextAlignment(.leading)
                    }
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    .padding(9)
                    .background(selected ? Color.accentColor.opacity(0.12) : Color.secondary.opacity(0.08), in: shape)
                    .overlay(shape.strokeBorder(selected ? Color.accentColor : .clear, lineWidth: 1.5))
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(selected ? .isSelected : [])
                .accessibilityIdentifier("trade-edit-" + direction.rawValue)
            }
        }
    }

    struct Suggestion: Identifiable {
        let give: Terrain
        let quantity: Int
        let get: Terrain
        var id: String { give.id }
    }

    @ViewBuilder func presets(inbox: Bool) -> some View {
        let swaps = [
            Suggestion(give: .wood, quantity: 2, get: .ore),
            Suggestion(give: inbox ? .sheep : .brick, quantity: 1, get: inbox ? .brick : .sheep),
            Suggestion(give: .wheat, quantity: 1, get: .wood)
        ].filter { $0.quantity <= limit($0.give, .give) && game.resourceStock > 0 }
        if !swaps.isEmpty {
            let layout = inbox || typeSize >= .xxLarge ? AnyLayout(VStackLayout(spacing: 5)) : AnyLayout(HStackLayout(spacing: 5))
            VStack(alignment: .leading, spacing: 6) {
                Text(inbox ? "Sample offers" : "Suggested trades").font(.caption.bold()).foregroundStyle(.secondary)
                layout {
                    ForEach(swaps) { swap in
                        preset(swap, named: inbox || typeSize >= .xxLarge)
                    }
                }
            }
        }
    }

    func preset(_ swap: Suggestion, named: Bool) -> some View {
        let selected = count(swap.give, .give) == swap.quantity && total(.give) == swap.quantity &&
            count(swap.get, .get) == 1 && total(.get) == 1
        let shape = RoundedRectangle(cornerRadius: 11)
        return Button {
            offered = [swap.give.id: swap.quantity]
            requested = [swap.get.id: 1]
            side = .give
        } label: {
            HStack(spacing: named ? 6 : 3) {
                art(swap.give).frame(width: 23, height: 23)
                Text(swap.quantity.formatted())
                if named {
                    Text(store.t(swap.give.name))
                    Spacer(minLength: 0)
                }
                Image(systemName: "arrow.right").font(.caption.bold()).foregroundStyle(.secondary)
                if named { Spacer(minLength: 0) }
                art(swap.get).frame(width: 23, height: 23)
                Text("1")
                if named { Text(store.t(swap.get.name)) }
            }
            .font(.subheadline.weight(.semibold))
            .padding(.horizontal, named ? 12 : 2)
            .frame(maxWidth: .infinity, minHeight: 46)
            .background(selected ? Color.accentColor.opacity(0.12) : Color.secondary.opacity(0.09), in: shape)
            .overlay(shape.strokeBorder(selected ? Color.accentColor : .clear, lineWidth: 1.5))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(store.t("You give {give} and get {get}.", [
            "give": "\(swap.quantity) \(store.t(swap.give.name))", "get": "1 " + store.t(swap.get.name)
        ]))
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityIdentifier("trade-preset-" + swap.id)
    }
}
#endif
