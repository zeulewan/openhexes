import SwiftUI

enum TableFrame: String, CaseIterable {
    case walnut, deck, hawser, honey, redwood

    var name: String {
        switch self {
        case .walnut: "Dark walnut"
        case .deck: "Weathered oak"
        case .hawser: "Twisted rope"
        case .honey: "Honey oak"
        case .redwood: "Mahogany"
        }
    }

    var path: String { "themes/tabletop/chart/\(rawValue).png" }
}

extension GameStore {
    // Keep new native strings alongside their translations until they join the shared catalog.
    func tableText(_ label: String) -> String {
        let codes = ["de", "es", "fr", "it", "pt"]
        guard let index = codes.firstIndex(of: language) else { return t(label) }
        let labels: [String]
        switch label {
        case "Advanced appearance": labels = ["Erweiterte Darstellung", "Apariencia avanzada", "Apparence avancée", "Aspetto avanzato", "Aparência avançada"]
        case "Road seams": labels = ["Straßenfugen", "Juntas de caminos", "Joints entre les routes", "Giunzioni stradali", "Juntas das estradas"]
        case "Table frame": labels = ["Tischrahmen", "Marco de mesa", "Cadre de table", "Cornice del tavolo", "Moldura da mesa"]
        case "Dark walnut": labels = ["Dunkler Nussbaum", "Nogal oscuro", "Noyer foncé", "Noce scuro", "Nogueira escura"]
        case "Weathered oak": labels = ["Verwitterte Eiche", "Roble envejecido", "Chêne patiné", "Rovere invecchiato", "Carvalho envelhecido"]
        case "Twisted rope": labels = ["Gedrehtes Seil", "Cuerda trenzada", "Corde torsadée", "Corda intrecciata", "Corda torcida"]
        case "Honey oak": labels = ["Honigeiche", "Roble miel", "Chêne miel", "Rovere miele", "Carvalho mel"]
        case "Mahogany": labels = ["Mahagoni", "Caoba", "Acajou", "Mogano", "Mogno"]
        case "Confirm": labels = ["Bestätigen", "Confirmar", "Confirmer", "Conferma", "Confirmar"]
        case "Waiting": labels = ["Warten", "En espera", "En attente", "In attesa", "A aguardar"]
        case "Accepted": labels = ["Angenommen", "Aceptada", "Acceptée", "Accettata", "Aceite"]
        case "Declined": labels = ["Abgelehnt", "Rechazada", "Refusée", "Rifiutata", "Recusada"]
        case "Offering": labels = ["Bietet an", "Ofrece", "Propose", "Propone", "Oferece"]
        case "Back to your hand": labels = ["Zurück zur Hand", "Volver a tu mano", "Retour en main", "Torna alla mano", "Voltar à mão"]
        case "Withdraw offer": labels = ["Angebot zurückziehen", "Retirar oferta", "Retirer l’offre", "Ritira offerta", "Retirar oferta"]
        case "Offer trade": labels = ["Handel anbieten", "Ofrecer trato", "Proposer l’échange", "Proponi scambio", "Propor troca"]
        default: return t(label)
        }
        return labels[index]
    }
}

struct AdvancedAppearance: View {
    let store: GameStore
    @Binding var frame: TableFrame
    @Binding var framed: Bool
    @Binding var roadSeams: Bool

    var body: some View {
        Form {
            Section {
                Toggle(store.tableText("Road seams"), isOn: $roadSeams)
                    .accessibilityIdentifier("road-seams")
            }
            Section {
                Toggle(store.tableText("Table frame"), isOn: $framed)
                    .accessibilityIdentifier("table-frame")
                ForEach(TableFrame.allCases, id: \.self) { option in
                    Button {
                        frame = option
                        framed = true
                    } label: {
                        HStack {
                            if let art = ThemeArt.asset(option.path) {
                                Image(uiImage: art).resizable().scaledToFill()
                                    .frame(width: 80, height: 16).clipped()
                                    .clipShape(RoundedRectangle(cornerRadius: 3))
                            }
                            Text(store.tableText(option.name)).foregroundStyle(.primary)
                            Spacer()
                            if framed && frame == option { Image(systemName: "checkmark") }
                        }
                        .frame(minHeight: 36)
                        .contentShape(Rectangle())
                    }
                    .accessibilityAddTraits(framed && frame == option ? .isSelected : [])
                    .accessibilityIdentifier("frame-" + option.rawValue)
                }
            }
        }
        .navigationTitle(store.tableText("Advanced appearance"))
        .navigationBarTitleDisplayMode(.inline)
    }
}

// Draw a single strip repeatedly at its native proportions. The end rails
// overlap the uprights, including the divider, so no sea shows at the joins.
struct TableRails: View {
    let frame: TableFrame
    let width: CGFloat
    let landscape: Bool
    let divider: CGFloat
    let lowerDivider: CGFloat

    var body: some View {
        Canvas { context, size in
            guard width > 0, let strip = ThemeArt.asset(frame.path) else { return }
            let step = width * strip.size.width / strip.size.height
            let tile = context.resolve(Image(uiImage: strip))
            func rail(_ x: CGFloat, _ y: CGFloat, vertical: Bool) {
                var layer = context
                layer.translateBy(x: x, y: y)
                if vertical { layer.rotate(by: .degrees(90)) }
                let length = vertical ? size.height : size.width
                for start in stride(from: CGFloat.zero, to: length, by: step) {
                    layer.draw(tile, in: CGRect(x: start, y: 0, width: step + 0.5, height: width))
                }
            }
            if landscape {
                rail(divider + width / 2, 0, vertical: true)
            } else {
                rail(0, divider - width / 2, vertical: false)
                rail(0, lowerDivider - width / 2, vertical: false)
            }
            rail(width, 0, vertical: true)
            rail(size.width, 0, vertical: true)
            rail(0, 0, vertical: false)
            rail(0, size.height - width, vertical: false)
        }
        .shadow(color: .black.opacity(0.57), radius: 1.6, y: 1)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

extension GameTheme {
    var tableInk: Color { skeuomorphic ? Color(hex: "ffebc3") : color("text") }
}

enum TableFinish {
    case brass, rust, green, inset, paper, seat(Color)

    var colors: [Color] {
        let tones: [String]
        switch self {
        case .brass: tones = ["f7d495", "dfaa61"]
        case .rust: tones = ["c75223", "983111"]
        case .green: tones = ["578245", "275529"]
        case .inset: tones = ["401907", "6a3215"]
        case .paper: tones = ["f8e6c5", "eed6a9"]
        case .seat(let color): return [color, color]
        }
        return tones.map { Color(hex: $0) }
    }

    var lightText: Bool {
        switch self {
        case .rust, .green, .inset: true
        default: false
        }
    }
}

struct TableSurface: ViewModifier {
    let finish: TableFinish
    let active: Bool
    @Environment(\.gameTheme) private var theme

    private var ink: Color {
        if theme.skeuomorphic { return Color(hex: finish.lightText ? "fff0cf" : "351c0e") }
        if case .seat = finish { return Color(hex: "27160d") }
        return theme.color(finish.lightText ? "actionInk" : "text")
    }

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: 5)
        content
            .foregroundStyle(ink)
            .background {
                Canvas { context, size in
                    let rect = CGRect(origin: .zero, size: size)
                    let path = shape.path(in: rect)
                    if theme.skeuomorphic {
                        let gradient = Gradient(colors: finish.colors)
                        context.fill(path, with: .linearGradient(gradient, startPoint: .zero,
                                                                 endPoint: CGPoint(x: size.width, y: size.height)))
                        if let wood = ThemeArt.asset("home-wood-table.webp") {
                            var grain = context
                            grain.clip(to: path)
                            grain.blendMode = .luminosity
                            grain.opacity = 0.16
                            ThemeArt.stage(grain, wood, in: rect, fill: true)
                        }
                    } else if case .seat(let color) = finish {
                        context.fill(path, with: .color(color))
                    } else {
                        context.fill(path, with: .color(theme.color(finish.lightText ? "action" : "panel")))
                    }
                    let border = active ? Color(hex: "ffdf78") : theme.color("border")
                    context.stroke(shape.inset(by: 0.6).path(in: rect), with: .color(border), lineWidth: active ? 2 : 0.8)
                    if theme.skeuomorphic {
                        context.stroke(shape.inset(by: 1.5).path(in: rect), with: .color(.brown.opacity(0.6)), lineWidth: 0.7)
                        context.stroke(shape.inset(by: 2.2).path(in: rect), with: .color(.white.opacity(0.4)), lineWidth: 0.6)
                    }
                }
                .shadow(color: .black.opacity(theme.skeuomorphic ? 0.58 : 0), radius: 1.25, y: 2)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
            }
            .contentShape(Rectangle())
    }
}

extension View {
    func tableSurface(_ finish: TableFinish = .brass, active: Bool = false) -> some View {
        modifier(TableSurface(finish: finish, active: active))
    }
}

struct TableButton: ButtonStyle {
    var finish: TableFinish = .brass
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .lineLimit(1).minimumScaleFactor(0.66)
            .padding(.horizontal, 3)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .tableSurface(finish)
            .opacity(enabled ? (configuration.isPressed ? 0.78 : 1) : 0.52)
            .offset(y: configuration.isPressed ? 1 : 0)
    }
}
