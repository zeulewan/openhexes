import SwiftUI

// Land and sea tile IDs overlap. Commit the move only after choosing a player.
struct RobberyTarget: Equatable {
    let action: String
    let tile: Int
    let victims: [Int]
}

// Reuse each layout's card so names and resource counts stay in place.
@MainActor
struct RobberyPicker {
    let target: RobberyTarget
    let store: GameStore
    let choose: (Int) -> Void

    @ViewBuilder func card(_ player: Game.Player, face: some View) -> some View {
        let shape = RoundedRectangle(cornerRadius: 7)
        if target.victims.contains(player.id) {
            Button { choose(player.id) } label: {
                face.contentShape(Rectangle())
                    .overlay(shape.strokeBorder(Color(hex: "#ffda73"), lineWidth: 3))
                    .overlay(shape.strokeBorder(Color(hex: "#4b2a0c"), lineWidth: 1.25))
                    .shadow(color: .black.opacity(0.25), radius: 2, y: 2)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(player.cards == 1 ? store.t("{name} (1 card)", ["name": player.name])
                                 : store.t("{name} ({n} cards)", ["name": player.name, "n": player.cards]))
            .accessibilityHint(store.t("Pick who to rob."))
            .accessibilityIdentifier("rob-player-\(player.id)")
        } else {
            face.overlay(shape.fill(.black.opacity(0.32)))
                .accessibilityHidden(true)
        }
    }
}

enum ShipMove {
    private static let prefix = "moveShip:"

    static func destination(from origin: Int) -> String {
        prefix + String(origin)
    }

    static func origin(_ selection: String?) -> Int? {
        guard let selection, selection.hasPrefix(prefix) else { return nil }
        return Int(selection.dropFirst(prefix.count))
    }
}

extension Game {
    var promptedPlayer: Int { phase == "gold" ? goldPlayer ?? current : current }

    func hasTargets(_ key: String) -> Bool {
        if let from = ShipMove.origin(key) { return shipMoves[String(from)]?.isEmpty == false }
        return choices[key]?.isEmpty == false
    }

    // Never require a mode switch for a placement that has only one legal
    // piece. Re-evaluate against each snapshot, including the second free route.
    func placement(selected: String?) -> String? {
        switch phase {
        case "setup" where choices["placeSettlement"] != nil:
            return "placeSettlement"
        case "setup", "roadBuilding":
            let road = phase == "setup" ? "placeRoad" : "road"
            let ship = phase == "setup" ? "placeShip" : "ship"
            return hasTargets(ship) && (selected == ship || !hasTargets(road)) ? ship : road
        case "robber":
            return canChoosePirate && (selected == "movePirate" || !hasTargets("moveRobber")) ? "movePirate" : "moveRobber"
        case "main":
            return selected
        default:
            return nil
        }
    }

    var canRecallPirate: Bool {
        seafaring && !noRobber && (board.pirate ?? -1) >= 0
    }

    var canChoosePirate: Bool { hasTargets("movePirate") || canRecallPirate }
}

struct VoyageControls: View {
    @Environment(\.gameTheme) private var theme
    let game: Game
    let store: GameStore
    @Binding var selection: String?
    let landscape: Bool

    private var placed: String? { game.placement(selected: selection) }

    var body: some View {
        HStack(spacing: 5) {
            switch game.phase {
            case "gold" where game.goldPlayer == game.seat:
                goldChoices
            case "setup", "roadBuilding":
                routeChoices
            case "robber":
                blockerChoices
            default:
                EmptyView()
            }
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder private var routeChoices: some View {
        let setup = game.phase == "setup"
        let road = setup ? "placeRoad" : "road"
        let ship = setup ? "placeShip" : "ship"
        if game.hasTargets(road) && game.hasTargets(ship) {
            choice(road, "Road", "road.lanes")
            choice(ship, "Ship", "sailboat.fill")
        }
        if !setup {
            command("Finish", "checkmark", "finish-routes") { store.action("endRoadBuilding") }
        }
    }

    @ViewBuilder private var blockerChoices: some View {
        if game.hasTargets("moveRobber") && game.canChoosePirate {
            choice("moveRobber", "Robber", "person.fill")
            choice("movePirate", "Pirate", "flag.fill")
        }
        if placed == "movePirate" && game.canRecallPirate {
            command("Recall pirate", "arrow.uturn.backward", "recall-pirate") {
                store.action("movePirate", ["tile": -1])
            }
        }
        if game.pendingKnight {
            command("Cancel Knight", "xmark", "cancel-knight") { store.action("cancelKnight") }
        }
    }

    private func choice(_ key: String, _ label: String, _ icon: String) -> some View {
        let selected = placed == key
        return command(label, icon, "choose-" + key, selected: selected) {
            selection = key
        }
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func command(_ label: String, _ icon: String, _ identifier: String, selected: Bool = false,
                         action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 2) {
                Image(systemName: icon)
                if !landscape {
                    Text(store.t(label)).font(.caption.weight(.semibold))
                        .lineLimit(1).minimumScaleFactor(0.7)
                }
            }
            .foregroundStyle(theme.color(selected ? "actionInk" : "text"))
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(theme.color(selected ? "action" : "panel"), in: RoundedRectangle(cornerRadius: 11))
            .contentShape(Rectangle())
        }
        .accessibilityIdentifier(identifier)
        .accessibilityLabel(store.t(label))
    }

    @ViewBuilder private var goldChoices: some View {
        ForEach(Terrain.resources) { resource in
            let available = game.bank[resource.id, default: 0] > 0
            Button {
                store.action("chooseGold", ["res": resource.id])
            } label: {
                VStack(spacing: 2) {
                    if let art = ThemeArt.resource(resource, theme: theme) {
                        Image(uiImage: art).resizable().scaledToFit().frame(width: 23, height: 23)
                    } else {
                        Image(systemName: resource.icon)
                    }
                    if !landscape {
                        Text(store.t(resource.name)).font(.caption.weight(.semibold))
                            .lineLimit(1).minimumScaleFactor(0.65)
                    }
                }
                .frame(maxWidth: .infinity, minHeight: 46)
                .background(theme.color("raised"), in: RoundedRectangle(cornerRadius: 10))
                .contentShape(Rectangle())
            }
            .disabled(!available)
            .opacity(available ? 1 : 0.36)
            .accessibilityLabel(store.t(resource.name))
            .accessibilityHint(store.t("Choose a resource"))
            .accessibilityIdentifier("choose-gold-" + resource.id)
        }
    }
}
