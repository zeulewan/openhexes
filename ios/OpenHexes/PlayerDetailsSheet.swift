import SwiftUI

@MainActor
enum SeatIcon {
    case victory, resources, development, knight, road

    @ViewBuilder func image(_ painted: Bool) -> some View {
        switch self {
        case .victory:
            art("victory-point.png", painted: painted, fallback: "trophy.fill").clipShape(Circle())
        case .resources:
            art("icons/hand.webp", painted: painted, fallback: "rectangle.stack.fill")
        case .development:
            DevelopmentArt(face: "back")
        case .knight:
            art("icons/knight.webp", painted: painted, fallback: "shield.fill")
        case .road:
            art("icons/road.webp", painted: painted, fallback: "road.lanes")
        }
    }

    @ViewBuilder private func art(_ path: String, painted: Bool, fallback: String) -> some View {
        if painted, let image = ThemeArt.asset("themes/tabletop/" + path) {
            Image(uiImage: image).resizable().scaledToFit()
        } else {
            Image(systemName: fallback).resizable().scaledToFit()
        }
    }
}

// Present above the current trade, discard or build panel so closing it preserves the draft.
struct PlayerDetailsSheet: View {
    let game: Game
    let store: GameStore
    let seatID: Int?
    let locked: Bool
    @Environment(\.gameTheme) private var theme
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                if let player = game.players.first(where: { $0.id == seatID }) {
                    Section {
                        playerDetails(player)
                            .accessibilityElement(children: .contain)
                            .accessibilityIdentifier("player-details-\(player.id)")
                    } footer: {
                        if player.identityHidden != nil {
                            Text(store.t("Hiding a name and flag only affects this device."))
                        }
                    }
                    if player.id == game.seat && player.kind != "bot" && !player.retired && !locked && store.snapshot.spectating != true {
                        Section(store.t("Your pieces left")) { PreviewPieceStock(game: game, store: store) }
                    }
                }
                if let vote = game.vote, vote.seat == seatID, vote.voters.contains(game.seat), store.snapshot.spectating != true {
                    Section(store.t("Vote")) {
                        Button(store.t("Wait")) { castVote("wait") }
                            .accessibilityIdentifier("vote-wait")
                        Button(store.t("Replace with a bot")) { castVote("bot") }
                            .accessibilityIdentifier("vote-bot")
                        Button(store.t("Remove player"), role: .destructive) { castVote("remove") }
                            .accessibilityIdentifier("vote-remove")
                    }
                }
            }
            .disabled(store.snapshot.awaitingMove == true || store.snapshot.reconnecting)
            .navigationTitle(seatID == nil ? game.vote?.name ?? store.t("Vote") : store.t("Player"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button(store.t("Close")) { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func castVote(_ choice: String) {
        guard let live = store.snapshot.game, let vote = live.vote,
              vote.seat == seatID, vote.voters.contains(live.seat), store.snapshot.spectating != true else { return }
        store.vote(choice)
        dismiss()
    }

    private func playerDetails(_ player: Game.Player) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                PlayerBanner(flag: player.flag, palette: store.catalog.flagPalette, color: Color(hex: player.color), height: 17)
                Text(player.name)
                    .font(.subheadline.weight(.semibold))
                    .pieceName(player.color)
                    .accessibilityAddTraits(.isHeader)
                if game.discarding.contains(player.id) {
                    Label(store.t("Discarding"), systemImage: "trash.fill").font(.caption)
                }
                if player.connected == false {
                    Label(store.t("Disconnected"), systemImage: "wifi.slash").font(.caption)
                }
                if let hidden = player.identityHidden {
                    Spacer()
                    playerSafety(player, hidden: hidden)
                }
            }
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 118), alignment: .leading)],
                      alignment: .leading, spacing: 6) {
                playerStat("Victory points", count: player.points, icon: .victory)
                playerStat("Resource cards", count: player.cards, icon: .resources)
                if let count = player.developmentCards {
                    playerStat("Development cards", count: count, icon: .development)
                }
                if let count = player.knights {
                    playerStat("Knights played", count: count, icon: .knight)
                }
                if let length = player.roadLength {
                    playerStat("Longest Road", count: length, icon: .road)
                }
            }
            .font(.caption)
            if game.roadHolder == player.id {
                Label(store.t("Longest Road (+2)"), systemImage: "road.lanes").font(.subheadline.weight(.bold))
            }
            if game.armyHolder == player.id {
                Label(store.t("Largest Army (+2)"), systemImage: "shield.fill").font(.subheadline.weight(.bold))
            }
        }
        .padding(.vertical, 4)
    }

    private func playerSafety(_ player: Game.Player, hidden: Bool) -> some View {
        let action = store.t(hidden ? "Show name and flag" : "Hide name and flag")
        return Menu {
            safetyActions(player, hidden: hidden)
        } label: {
            Image(systemName: hidden ? "eye.slash" : "ellipsis.circle")
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel("\(player.name), \(action), \(store.t("Report player"))")
        .accessibilityIdentifier("player-safety-\(player.id)")
    }

    @ViewBuilder private func safetyActions(_ player: Game.Player, hidden: Bool) -> some View {
        let action = store.t(hidden ? "Show name and flag" : "Hide name and flag")
        Button {
            store.setIdentityHidden(!hidden, for: player.id)
        } label: {
            Label(action, systemImage: hidden ? "eye" : "eye.slash")
        }
        if let url = URL(string: "https://openhexes.com/support/?topic=report") {
            Link(destination: url) {
                Label(store.t("Report player"), systemImage: "flag")
            }
        }
    }

    private func playerStat(_ label: String, count: Int, icon: SeatIcon) -> some View {
        HStack(spacing: 3) {
            icon.image(theme.skeuomorphic).frame(width: 17, height: 18)
            Text(count.formatted()).monospacedDigit().fontWeight(.semibold)
                .fixedSize(horizontal: true, vertical: false)
            Text(store.t(label))
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(store.t(label))
        .accessibilityValue(count.formatted())
    }
}
