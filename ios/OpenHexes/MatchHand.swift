import SwiftUI

extension View {
    // Retain the exact board color, including the accessible palettes. A white
    // settlement needs a darker backing than a purple one.
    func pieceName(_ hex: String) -> some View {
        let value = Int(hex.trimmingCharacters(in: CharacterSet(charactersIn: "#")), radix: 16) ?? 0
        func linear(_ byte: Int) -> Double {
            let channel = Double(byte & 255) / 255
            return channel <= 0.04045 ? channel / 12.92 : pow((channel + 0.055) / 1.055, 2.4)
        }
        let luminance = 0.2126 * linear(value >> 16) + 0.7152 * linear(value >> 8) + 0.0722 * linear(value)
        return foregroundStyle(Color(hex: hex))
            .padding(.horizontal, 4)
            .padding(.vertical, 1)
            .background(luminance > 0.18 ? Color(hex: "#110e0c") : .white, in: RoundedRectangle(cornerRadius: 4))
    }
}

struct DevelopmentCount: View {
    let count: Int
    var body: some View {
        Text(count.formatted())
            .font(.system(size: 11, weight: .black, design: .rounded))
            .lineLimit(1).minimumScaleFactor(0.7)
            .foregroundStyle(.white)
            .frame(width: 16, height: 19)
            .background(Color(hex: "#593981"), in: RoundedRectangle(cornerRadius: 3))
            .overlay(RoundedRectangle(cornerRadius: 3).strokeBorder(Color(hex: "#e5ce91"), lineWidth: 1))
            .overlay(alignment: .topTrailing) {
                Image(systemName: "sparkle").font(.system(size: 7, weight: .heavy))
                    .foregroundStyle(Color(hex: "#e5ce91")).offset(x: 2, y: -2)
            }
            .padding(.horizontal, 1)
    }
}

private struct ResourceImage: View {
    @Environment(\.gameTheme) private var theme
    let resource: Terrain
    var body: some View {
        Group {
            if let art = ThemeArt.resource(resource, theme: theme) {
                Image(uiImage: art).resizable().scaledToFit()
            } else {
                Image(systemName: resource.icon).resizable().scaledToFit()
            }
        }.accessibilityHidden(true)
    }
}

struct HandDetails: View {
    let game: Game
    let store: GameStore
    let focus: Terrain?

    var body: some View {
        List {
            Section {
                ForEach(Terrain.resources) { card in
                    HStack {
                        ResourceImage(resource: card).frame(width: 35, height: 35)
                        Text(store.t(card.name)).fontWeight(.semibold)
                        Spacer()
                        Text(game.hand[card.id, default: 0].formatted()).monospacedDigit().bold()
                        Divider()
                        Text("\(game.ratios[card.id, default: 4]):1").frame(width: 44)
                    }
                    .listRowBackground(card == focus ? Color.accentColor.opacity(0.12) : Color.clear)
                }
            } header: {
                HStack {
                    Text(store.t("Resource cards"))
                    Spacer()
                    Text(store.t("In hand"))
                    Text(store.t("Bank"))
                }
            }
        }
        .navigationTitle(store.t("Your hand"))
    }
}

struct CardSelection: View {
    @Environment(\.gameTheme) private var theme
    let game: Game
    let store: GameStore
    let done: ([String: Int]) -> Void
    @State private var cards: [String: Int]
    private var count: Int { game.pendingDiscard }
    private var total: Int { cards.values.reduce(0, +) }

    init(game: Game, store: GameStore, focus: Terrain?, done: @escaping ([String: Int]) -> Void) {
        self.game = game
        self.store = store
        self.done = done
        var initial: [String: Int] = [:]
        if let focus, game.pendingDiscard > 0, game.hand[focus.id, default: 0] > 0 { initial[focus.id] = 1 }
        _cards = State(initialValue: initial)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(store.t("Discard {n}", ["n": count])).font(.title3.bold())
                Spacer()
                Text("\(total) / \(count)").font(.headline.monospacedDigit())
            }
            ProgressView(value: Double(total), total: Double(max(1, count)))
            ScrollView {
                VStack(spacing: 4) {
                    ForEach(Terrain.resources) { resource in row(resource) }
                }
            }
            Button {
                guard count > 0, total == count else { return }
                done(cards)
            } label: {
                Text(store.t("Discard {n}", ["n": count]))
                    .font(.headline)
                    .foregroundStyle(theme.color("accentInk"))
                    .frame(maxWidth: .infinity, minHeight: 38)
            }
            .buttonStyle(.borderedProminent)
            .disabled(count == 0 || total != count)
            .accessibilityIdentifier("confirm-discard")
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .navigationTitle(store.t("Discard"))
    }

    private func row(_ resource: Terrain) -> some View {
        let id = resource.id
        let have = game.hand[id, default: 0]
        let selected = cards[id, default: 0]
        let full = selected >= have || total >= count
        let name = store.t(resource.name)
        return HStack(spacing: 3) {
            Button {
                if !full { cards[id] = selected + 1 }
            } label: {
                HStack(spacing: 8) {
                    ResourceImage(resource: resource).frame(width: 34, height: 34)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(name).font(.headline)
                        Text(store.t("Have {have} · Keep {keep}", ["have": have, "keep": have - selected]))
                            .font(.caption.monospacedDigit().weight(.medium))
                    }
                    .foregroundStyle(.primary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }.contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("discard-" + id)
            .accessibilityHint(store.t("Select one to discard"))
            Button {
                cards[id] = selected - 1
            } label: {
                Image(systemName: "minus.circle.fill").frame(width: 44, height: 46).contentShape(Rectangle())
            }
            .accessibilityLabel(name + " −")
            .disabled(selected == 0)
            .opacity(selected == 0 ? 0.3 : 1)
            Text(selected.formatted()).frame(minWidth: 22).monospacedDigit().bold()
            Button {
                cards[id] = selected + 1
            } label: {
                Image(systemName: "plus.circle.fill").frame(width: 44, height: 46).contentShape(Rectangle())
            }
            .accessibilityLabel(name + " +")
            .disabled(full)
            .opacity(full ? 0.3 : 1)
        }
        .font(.title3)
        .padding(.leading, 9)
        .padding(.vertical, 8)
        .background(selected > 0 ? Color.accentColor.opacity(0.12) : Color.secondary.opacity(0.07),
                    in: RoundedRectangle(cornerRadius: 12))
    }
}

struct BuildChoices: View {
    let game: Game
    let store: GameStore
    let choose: (String) -> Void

    var body: some View {
        List {
            option("road", "Road", "road.lanes")
            if game.seafaring { option("ship", "Ship", "sailboat.fill") }
            option("settlement", "Settlement", "house.fill")
            option("city", "City", "building.2.fill")
            if game.seafaring {
                Button { choose("moveShip") } label: {
                    Label(store.t("Move ship"), systemImage: "arrow.left.arrow.right").frame(minHeight: 44)
                }
                .accessibilityIdentifier("move-ship")
                .disabled(!game.hasTargets("moveShip"))
            }
        }
        .navigationTitle(store.t("Build"))
        .presentationDetents([.medium, .large])
    }

    private func option(_ key: String, _ name: String, _ icon: String) -> some View {
        let cost = store.catalog.costs[key] ?? [:]
        let ingredients = Terrain.resources.filter { cost[$0.id, default: 0] > 0 }
        let title = key == "ship" ? "\(store.t(name)) (\(game.shipsLeft))" : store.t(name)
        let recipe = ingredients.map { "\(cost[$0.id, default: 0]) × \(store.t($0.name))" }.joined(separator: ", ")
        let available = game.main && game.hasTargets(key)
        return Button {
            choose(key)
        } label: {
            HStack {
                Image(systemName: icon).font(.title3).frame(width: 30)
                VStack(alignment: .leading, spacing: 4) {
                    Text(title).font(.headline)
                    HStack(spacing: 7) {
                        ForEach(ingredients) { resource in
                            HStack(spacing: 2) {
                                ResourceImage(resource: resource).frame(width: 24, height: 24)
                                let needed = cost[resource.id, default: 0]
                                Text("×\(needed)").font(.caption.weight(.bold))
                                    .foregroundStyle(game.hand[resource.id, default: 0] < needed ? Color.red : .primary)
                            }
                        }
                    }
                }
                Spacer()
                if available { Image(systemName: "chevron.forward") }
            }
            .foregroundStyle(available ? Color.primary : .secondary)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(title), \(recipe)")
        .accessibilityIdentifier("build-" + key)
        .disabled(!available)
    }
}
