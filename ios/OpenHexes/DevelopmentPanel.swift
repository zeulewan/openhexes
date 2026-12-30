import SwiftUI

extension Game {
    struct DevelopmentStack {
        var card: Card
        var count = 1

        var label: String { count == 1 ? card.name : "\(card.name) ×\(count)" }
    }

    // Only the presentation is grouped. The engine consumes an eligible copy
    // by type, and different victory point illustrations keep their own slots.
    var developmentStacks: [DevelopmentStack] {
        var stacks: [DevelopmentStack] = []
        for card in dev {
            if let index = stacks.firstIndex(where: { $0.card.face == card.face }) {
                stacks[index].count += 1
                if (card.turn ?? 0) < (stacks[index].card.turn ?? 0) { stacks[index].card = card }
            } else {
                stacks.append(DevelopmentStack(card: card))
            }
        }
        return stacks
    }
}

struct DevelopmentPanel: View {
    @AppStorage("OpenHexes.beginnerMode") private var beginnerMode = false
    let game: Game
    let store: GameStore
    var firstCard = 0
    let done: () -> Void
    @Environment(\.gameTheme) private var theme
    @State private var selected: String?
    @State private var first = Terrain.wood
    @State private var second = Terrain.brick
    @State private var preview: Game.Card?

    private func order(_ stacks: [Game.DevelopmentStack]) -> [Int] {
        let indices = Array(stacks.indices)
        guard indices.contains(firstCard), firstCard > 0 else { return indices }
        return [firstCard] + indices.filter { $0 != firstCard }
    }

    var body: some View {
        Form {
            let stacks = game.developmentStacks
            ForEach(order(stacks), id: \.self) { index in
                let stack = stacks[index]
                let card = stack.card
                HStack(spacing: 14) {
                    Button { preview = card } label: {
                        DevelopmentArt(face: card.face)
                            .frame(width: 76, height: 112)
                            .overlay(alignment: .bottomTrailing) {
                                Image(systemName: "plus.magnifyingglass").font(.caption.bold())
                                    .padding(4).background(.regularMaterial, in: Circle())
                            }
                    }
                    .accessibilityLabel(card.name)
                    .accessibilityIdentifier("preview-" + card.face)
                    Button {
                        guard game.playable.contains(card.type) else { preview = card; return }
                        if card.type == "monopoly" || card.type == "yearOfPlenty" {
                            selected = card.type
                        } else if store.action("playDev", ["card": card.type]) { done() }
                    } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(stack.label).font(.headline)
                            Text(card.rules(in: game, store: store)).font(.subheadline).foregroundStyle(.secondary)
                                .fixedSize(horizontal: false, vertical: true)
                            if game.playable.contains(card.type) {
                                Text(store.t("Play")).font(.subheadline.bold()).foregroundStyle(.tint)
                            } else if beginnerMode, let tip = card.timingTip(in: game, store: store) {
                                Text(tip).font(.footnote).accessibilityIdentifier("development-timing")
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                    }
                    .accessibilityIdentifier((game.playable.contains(card.type) ? "play-" : "read-") + card.face)
                }
                .buttonStyle(.plain)
                if let reason = card.unavailable {
                    Text(reason).font(.footnote).foregroundStyle(.secondary)
                }
            }
            if let selected {
                resourcePicker(store.t("Resource"), choice: $first)
                if selected == "yearOfPlenty" { resourcePicker(store.t("Second resource"), choice: $second) }
                Button(store.t("Play")) {
                    let values: Any = selected == "yearOfPlenty" ? [first.id, second.id] : first.id
                    if store.action("playDev", ["card": selected, "res": values]) { done() }
                }
                .disabled(!game.playable.contains(selected) || (selected == "yearOfPlenty" && !canCollect))
                if selected == "yearOfPlenty", !canCollect {
                    Text(store.t("The bank doesn't have enough.")).font(.footnote).foregroundStyle(.secondary)
                }
            }
        }
        .navigationTitle(store.t("Development cards"))
        .sheet(isPresented: Binding(get: { preview != nil }, set: { if !$0 { preview = nil } })) {
            if let preview {
                VStack(spacing: 16) {
                    if theme.skeuomorphic {
                        DevelopmentArt(face: preview.face)
                        Text(preview.rules(in: game, store: store)).multilineTextAlignment(.center)
                    } else {
                        FlatDevelopmentCard(card: preview, rules: preview.rules(in: game, store: store))
                    }
                    Button(store.t("Close")) { self.preview = nil }.buttonStyle(.bordered)
                }
                .padding()
            }
        }
    }

    private var canCollect: Bool {
        let required = first == second ? 2 : 1
        return game.bank[first.id, default: 0] >= required && game.bank[second.id, default: 0] > 0
    }

    private func resourcePicker(_ title: String, choice: Binding<Terrain>) -> some View {
        Picker(title, selection: choice) {
            ForEach(Terrain.resources) { Text(store.t($0.name)).tag($0) }
        }
    }
}

extension Game.Card {
    @MainActor func timingTip(in game: Game, store: GameStore) -> String? {
        guard type != "vp", game.current == game.seat, game.phase != "gameOver",
              !game.playable.contains(type) else { return nil }
        if turn == game.turn { return store.t("You bought this card this turn. You can play it starting next turn.") }
        if game.devPlayed == true { return store.t("You can only play one development card per turn.") }
        return nil
    }

    @MainActor func rules(in game: Game, store: GameStore) -> String {
        if type == "knight", game.noRobber { return store.t("Knights played") + " +1" }
        if game.seafaring {
            if type == "roadBuilding" { return store.t("Build up to 2 roads or ships for free.") }
            if type == "knight" { return store.t("Move the robber or pirate.") }
        }
        return detail
    }
}

struct DevelopmentArt: View {
    let face: String
    @Environment(\.gameTheme) private var theme

    var body: some View {
        Group {
            if !theme.skeuomorphic {
                DevelopmentEmblem(face: face)
            } else if let scan = ThemeArt.asset("themes/tabletop/development/\(face).webp")?.cgImage {
                CardScan(art: scan)
            } else {
                Image(systemName: "rectangle.portrait.fill").resizable().scaledToFit()
            }
        }
        .aspectRatio(2.0 / 3, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

/// A symbol stays recognizable at hand size. Victory cards share a star
/// but keep the individual building shown on each face.
private struct DevelopmentEmblem: View {
    let face: String
    var banner = false
    @Environment(\.gameTheme) private var theme

    private struct Mark {
        let icon: String
        let tint: String
        var victory = false

        static func point(_ symbol: String) -> Self { Self(icon: symbol, tint: "gold", victory: true) }
    }

    private var design: Mark {
        switch face {
        case "back": Mark(icon: "hexagon.fill", tint: "accent")
        case "knight": Mark(icon: "shield.lefthalf.filled", tint: "brick")
        case "roadBuilding": Mark(icon: "road.lanes", tint: "sea")
        case "yearOfPlenty": Mark(icon: "gift.fill", tint: "wood")
        case "monopoly": Mark(icon: "tray.and.arrow.down.fill", tint: "ore")
        case "chapel": .point("building.columns.fill")
        case "library": .point("book.fill")
        case "market": .point("storefront.fill")
        case "palace": .point("crown.fill")
        case "university": .point("graduationcap.fill")
        default: Mark(icon: "rectangle.stack.fill", tint: "accent")
        }
    }

    var body: some View {
        GeometryReader { bounds in
            let side = min(bounds.size.width, bounds.size.height)
            let shape = RoundedRectangle(cornerRadius: banner ? 0 : side * 0.11, style: .continuous)
            let mark = design
            let back = face == "back"
            let ink = theme.color(back ? "accentInk" : "text")
            ZStack {
                shape.fill(theme.color("raised"))
                shape.fill(theme.color(mark.tint).opacity(back ? 1 : 0.3))
                Image(systemName: mark.icon)
                    .resizable().scaledToFit()
                    .frame(width: side * 0.68, height: side * 0.68)
                    .foregroundStyle(ink)
                if !banner {
                    shape.strokeBorder(ink.opacity(0.35), lineWidth: min(1.25, side * 0.04))
                }
            }
            .overlay(alignment: .topLeading) {
                if mark.victory {
                    Image(systemName: "star.fill")
                        .resizable().scaledToFit()
                        .frame(width: side * 0.23, height: side * 0.23)
                        .foregroundStyle(ink)
                        .padding(side * 0.10)
                }
            }
        }
        .accessibilityHidden(true)
    }
}

struct FlatDevelopmentCard: View {
    let card: Game.Card
    let rules: String
    @Environment(\.gameTheme) private var theme

    var body: some View {
        ViewThatFits(in: .vertical) {
            contents
            ScrollView { contents }.scrollBounceBehavior(.basedOnSize)
        }
        .frame(maxWidth: 350)
        .background(theme.color("raised"))
        .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(theme.color("border")))
    }

    private var contents: some View {
        VStack(spacing: 0) {
            DevelopmentEmblem(face: card.face, banner: true).frame(height: 122)
            VStack(spacing: 10) {
                Text(card.name)
                    .font(.system(.title2, design: theme.heading, weight: .bold))
                Text(rules).font(.body)
                if let reason = card.unavailable {
                    Text(reason).font(.footnote.weight(.semibold))
                }
            }
            .foregroundStyle(theme.color("text"))
            .multilineTextAlignment(.center)
            .padding(20)
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// Render directly at the display's pixel size before rotating the hand. One
/// clear pixel at each edge lets the compositor filter the card silhouette.
struct CardScan: View {
    let art: CGImage
    var copies = 1
    @Environment(\.displayScale) private var scale

    // Grow the deck into the hand's padding, never into the board or buttons.
    // The front card stays full-size and the whole stack is one hit target.
    private var depth: CGFloat { min(17, CGFloat(max(0, copies - 1)) * 2.25) }

    var body: some View {
        Canvas(opaque: false) { context, size in
            let width = (size.width * scale).rounded()
            let height = ((size.height - depth) * scale).rounded()
            guard width > 2, height > 2 else { return }
            let aspect = CGFloat(art.width) / CGFloat(art.height)
            let drawWidth = min(width - 2, (height - 2) * aspect).rounded()
            let drawHeight = min(height - 2, (width - 2) / aspect).rounded()
            let card = CGRect(x: floor((width - drawWidth) / 2), y: floor((height - drawHeight) / 2),
                              width: drawWidth, height: drawHeight)
            context.withCGContext { canvas in
                canvas.interpolationQuality = .high
                canvas.setShouldAntialias(true)
                canvas.translateBy(x: 0, y: size.height)
                canvas.scaleBy(x: 1 / scale, y: -1 / scale)
                if copies > 1 { drawStack(in: canvas, card: card) }
                canvas.draw(art, in: card)
            }
        }
        .padding(.top, -depth * 0.68)
        .padding(.bottom, -depth * 0.32)
    }

    private func drawStack(in canvas: CGContext, card: CGRect) {
        // Draw only the exposed part of each copy, including the top corners.
        // Use whole pixels to prevent thin edges shimmering on the fanned cards.
        let layers = min(copies - 1, Int((depth * scale).rounded()))
        guard layers > 0 else { return }
        let step = depth * scale / CGFloat(layers)
        for layer in (1...layers).reversed() {
            let edge = card.offsetBy(dx: 0, dy: (step * CGFloat(layer)).rounded())
            canvas.saveGState()
            let band = ceil(step + 0.09 * card.width)
            canvas.clip(to: CGRect(x: edge.minX, y: edge.maxY - band, width: edge.width, height: band))
            canvas.draw(art, in: edge)
            // A small contact shadow leaves the original top lip visible.
            canvas.setBlendMode(.sourceAtop)
            canvas.setFillColor(UIColor.black.withAlphaComponent(0.37).cgColor)
            let inset = max(1, round(step * 0.36))
            canvas.fill(CGRect(x: edge.minX, y: edge.maxY - band, width: edge.width, height: band - inset))
            canvas.restoreGState()
        }
    }
}
