import SwiftUI

private enum StockPiece: String, CaseIterable {
    case road, settlement, city

    var name: String { rawValue.capitalized }

    func count(in game: Game) -> Int? {
        switch self {
        case .road: game.roadsLeft
        case .settlement: game.settlementsLeft
        case .city: game.citiesLeft
        }
    }

    func quantity(in game: Game) -> String {
        count(in: game)?.formatted() ?? "–"
    }

    func available(in game: Game) -> Bool {
        // The engine offers targets only after checking stock, cost, and legal sites.
        game.main && !game.paused && count(in: game) != 0 && game.hasTargets(rawValue)
    }
}

private struct PieceCount: View {
    @Environment(\.gameTheme) private var theme
    let piece: StockPiece
    let game: Game
    var small = false

    var body: some View {
        GeometryReader { bounds in
            let side = min(small ? 28.0 : 38.0, bounds.size.width * 0.44)
            let typeSize = min(small ? 18.0 : 22.0, max(14, bounds.size.width * 0.26))
            HStack(spacing: 4) {
                artwork
                    .frame(width: side, height: side)
                    .shadow(color: .black.opacity(0.16), radius: 1, y: 1)
                Text(piece.quantity(in: game))
                    .font(.system(size: typeSize, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                    .contentTransition(.numericText())
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .frame(height: small ? 30 : 42)
    }

    @ViewBuilder private var artwork: some View {
        if piece == .road {
            if theme.skeuomorphic, let road = ThemeArt.asset("themes/tabletop/icons/road.webp") {
                Image(uiImage: road).resizable().interpolation(.high).scaledToFit()
            } else {
                Image(systemName: "road.lanes").resizable().scaledToFit()
            }
        } else {
            let color = game.players.first { $0.id == game.seat }?.color.lowercased() ?? "#f5f5f5"
            let building = BoardBuilding(vertex: 0, center: .zero, city: piece == .city, color: color, painted: theme.skeuomorphic)
            Canvas { context, size in
                building.draw(in: context, frame: CGRect(origin: .zero, size: size))
            }
        }
    }
}

#if OPENHEXES_PREVIEWS
struct PreviewActionBack: View {
    let label: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: "chevron.backward")
                .font(.system(size: 20, weight: .bold))
                .frame(width: 44, height: 48)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(label)
    }
}

struct PreviewBuildBar: View {
    let game: Game
    let store: GameStore
    let choose: (String) -> Void
    let back: () -> Void
    @Environment(PreviewSession.self) private var preview: PreviewSession?

    var body: some View {
        HStack(spacing: game.seafaring ? 3 : 6) {
            PreviewActionBack(label: store.t("Back"), action: back)
                .accessibilityIdentifier("build-back")
            ForEach(StockPiece.allCases, id: \.self) { piece in
                let legal = piece.available(in: game)
                Button { choose(piece.rawValue) } label: {
                    option(store.t(piece.name)) {
                        PieceCount(piece: piece, game: game, small: true)
                    }
                }
                .disabled(!legal)
                .opacity(legal ? 1 : 0.48)
                .accessibilityLabel(store.t(piece.name))
                .accessibilityValue(piece.quantity(in: game))
                .accessibilityIdentifier("build-" + piece.rawValue)
            }
            if game.seafaring {
                Menu {
                    Button(store.t("Ship")) { choose("ship") }
                        .disabled(!game.hasTargets("ship") || game.shipsLeft == 0)
                        .accessibilityIdentifier("build-ship")
                    Button(store.t("Move ship")) { choose("moveShip") }
                        .disabled(!game.hasTargets("moveShip"))
                        .accessibilityIdentifier("move-ship")
                } label: {
                    option(store.t("Ship")) {
                        HStack(spacing: 2) {
                            Image(systemName: "sailboat.fill")
                            Text(game.shipsLeft.formatted()).font(.subheadline.bold().monospacedDigit())
                        }.frame(height: 30)
                    }
                }
                .disabled(!game.hasTargets("moveShip") && !game.hasTargets("ship"))
                .accessibilityIdentifier("ship-actions")
            }
            Button {
                if store.action("buyDev") { back() }
            } label: {
                option("Dev card") {
                    DevelopmentArt(face: "back").frame(width: 22, height: 30)
                }
            }
            .disabled(!game.canBuy)
            .opacity(game.canBuy ? 1 : 0.48)
            .accessibilityLabel("Dev card")
            .accessibilityHint(store.t("Buy a card"))
            .accessibilityIdentifier("turn-buy")
        }
        .buttonStyle(.plain)
    }

    private func option(_ label: String, @ViewBuilder artwork: () -> some View) -> some View {
        let palette = preview?.palette ?? PreviewPalette(style: 5)
        return VStack(spacing: 1) {
            artwork()
            Text(label).font(.caption2.bold()).lineLimit(1).minimumScaleFactor(0.75)
        }
        .frame(maxWidth: .infinity, minHeight: 52)
        .foregroundStyle(palette.ink)
        .background(palette.surface, in: RoundedRectangle(cornerRadius: 12))
        .contentShape(Rectangle())
    }
}

#endif

struct PreviewPieceStock: View {
    let game: Game
    let store: GameStore

    var body: some View {
        HStack(spacing: 6) {
            ForEach(StockPiece.allCases, id: \.self) { piece in
                VStack(spacing: 2) {
                    PieceCount(piece: piece, game: game, small: true)
                    Text(store.t(piece.name))
                        .font(.caption.weight(.semibold))
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                .frame(maxWidth: .infinity)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(store.t(piece.name))
                .accessibilityValue(piece.quantity(in: game))
                .accessibilityIdentifier("stock-" + piece.rawValue)
            }
            if game.seafaring {
                VStack(spacing: 2) {
                    Label(game.shipsLeft.formatted(), systemImage: "sailboat.fill")
                        .font(.subheadline.bold().monospacedDigit()).frame(height: 30)
                    Text(store.t("Ship")).font(.caption.weight(.semibold))
                }
                .frame(maxWidth: .infinity)
                .accessibilityIdentifier("stock-ship")
            }
        }
    }
}
