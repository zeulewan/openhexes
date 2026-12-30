import SwiftUI

extension View {
    // Let the surrounding surface choose its normal text contrast. Keep the
    // board color as a small swatch on sheets and handoff prompts.
    func pieceName(_ hex: String) -> some View {
        HStack(spacing: 5) {
            Circle().fill(Color(hex: hex)).frame(width: 10, height: 10)
                .overlay(Circle().strokeBorder(.primary.opacity(0.38), lineWidth: 0.75))
                .accessibilityHidden(true)
            self
        }
    }
}

struct HandCount: View {
    @Environment(\.gameTheme) private var theme
    let count: Int
    let compact: Bool
    var resource: Terrain?

    var body: some View {
        Text(count.formatted())
            .font(.caption2.monospacedDigit().weight(.black))
            .foregroundStyle(theme.color("tokenInk"))
            .lineLimit(1)
            .minimumScaleFactor(0.75)
            .padding(.horizontal, compact ? 3 : 5).padding(.vertical, 2)
            .background(theme.color("token"), in: RoundedRectangle(cornerRadius: 4))
            .overlay {
                if theme.adaptiveColors, let resource {
                    RoundedRectangle(cornerRadius: 4).stroke(theme.color(resource.id), lineWidth: 2)
                }
            }
            .padding(3)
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
    #if OPENHEXES_PREVIEWS
    @Environment(PreviewSession.self) private var preview: PreviewSession?
    #endif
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
                #if OPENHEXES_PREVIEWS
                if preview != nil { PreviewDiscardClock() }
                #endif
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
        #if OPENHEXES_PREVIEWS
        .onAppear {
            guard let preview else { return }
            if !preview.deal.discarded.isEmpty { cards = preview.deal.discarded } else { preview.deal.discarded = cards }
        }
        .onChange(of: cards) { preview?.deal.discarded = cards }
        #endif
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

struct ResourceCard: View {
    @AppStorage("OpenHexes.counts") private var showCounts = true
    @Environment(\.gameTheme) private var theme
    let resource: Terrain
    let count: Int
    let accessibilityName: String
    let compact: Bool
    var forceCount = false

    var body: some View {
        let artwork = ThemeArt.resource(resource, theme: theme, card: true)
        let artworkRatio = artwork.map { $0.size.width / $0.size.height }
        let cardRatio = theme.classicArtwork ? artworkRatio ?? 2.0 / 3 : 2.0 / 3
        ZStack(alignment: .bottomTrailing) {
            if !theme.classicArtwork || artwork == nil {
                Rectangle().fill(theme.color(resource.id).opacity(0.48))
            }
            if let image = artwork {
                if theme.classicArtwork {
                    Image(uiImage: image).resizable()
                } else {
                    Image(uiImage: image).resizable().scaledToFit().padding(6)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            } else {
                Image(systemName: resource.icon).font(.headline)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            HandCount(count: count, compact: compact, resource: resource)
                .opacity(showCounts || forceCount ? 1 : 0)
        }
        .aspectRatio(cardRatio, contentMode: .fit)
        .frame(maxWidth: compact ? 32 : .infinity)
        .accessibilityLabel("\(accessibilityName) \(count)")
    }
}
