import SwiftUI

struct DevelopmentPanel: View {
    let game: Game
    let store: GameStore
    var firstCard = 0
    let done: () -> Void
    @State private var selected: String?
    @State private var first = Terrain.wood
    @State private var second = Terrain.brick
    @State private var preview: Game.Card?

    private var order: [Int] {
        let indices = Array(game.dev.indices)
        guard indices.contains(firstCard), firstCard > 0 else { return indices }
        return [firstCard] + indices.filter { $0 != firstCard }
    }

    var body: some View {
        Form {
            ForEach(order, id: \.self) { index in
                let card = game.dev[index]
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
                            Text(card.name).font(.headline)
                            Text(detail(card)).font(.subheadline).foregroundStyle(.secondary)
                                .fixedSize(horizontal: false, vertical: true)
                            if game.playable.contains(card.type) {
                                Text(store.t("Play")).font(.subheadline.bold()).foregroundStyle(.tint)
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
                    DevelopmentArt(face: preview.face)
                    Text(detail(preview)).multilineTextAlignment(.center)
                    Button(store.t("Close")) { self.preview = nil }.buttonStyle(.bordered)
                }
                .padding()
            }
        }
    }

    private func detail(_ card: Game.Card) -> String {
        if card.type == "knight", game.noRobber { return store.t("Knights played") + " +1" }
        if game.seafaring {
            if card.type == "roadBuilding" { return store.t("Build up to 2 roads or ships for free.") }
            if card.type == "knight" { return store.t("Move the robber or pirate.") }
        }
        return card.detail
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

struct DevelopmentArt: View {
    let face: String

    var body: some View {
        Group {
            if let scan = ThemeArt.asset("themes/tabletop/development/\(face).webp")?.cgImage {
                CardScan(art: scan)
            } else {
                Image(systemName: "rectangle.portrait.fill").resizable().scaledToFit()
            }
        }
        .aspectRatio(2.0 / 3, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

/// Render directly at the display's pixel size before rotating the hand. One
/// clear pixel at each edge lets the compositor filter the card silhouette.
struct CardScan: View {
    let art: CGImage
    @Environment(\.displayScale) private var scale

    var body: some View {
        Canvas(opaque: false) { context, size in
            let width = (size.width * scale).rounded()
            let height = (size.height * scale).rounded()
            guard width > 2, height > 2 else { return }
            let source = CGSize(width: CGFloat(art.width), height: CGFloat(art.height))
            let aspect = source.width / source.height
            let drawWidth = min(width - 2, (height - 2) * aspect).rounded()
            let drawHeight = min(height - 2, (width - 2) / aspect).rounded()
            let card = CGRect(x: floor((width - drawWidth) / 2), y: floor((height - drawHeight) / 2), width: drawWidth, height: drawHeight)
            context.withCGContext { canvas in
                canvas.interpolationQuality = .high
                canvas.setShouldAntialias(true)
                canvas.translateBy(x: 0, y: height / scale)
                canvas.scaleBy(x: 1 / scale, y: -1 / scale)
                // Both decks include their own antialiased corners.
                canvas.draw(art, in: card)
            }
        }
    }
}
