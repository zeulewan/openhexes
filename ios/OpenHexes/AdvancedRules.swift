import SwiftUI

struct AdvancedRules: View {
    @Binding var options: GameOptions
    let store: GameStore

    var body: some View {
        Form {
            if !options.sailing { presets }
            Section(store.t("Setup")) {
                HStack(spacing: 0) {
                    Text(store.t("Starting placements"))
                    SetupInfo(title: store.t("Starting placements"),
                              detail: store.t("Place this many settlements and roads per player before the first roll."))
                    Spacer()
                    Text(String(options.placements)).monospacedDigit().padding(.trailing, 8)
                    Stepper(store.t("Starting placements"), value: $options.placements, in: 1...3).labelsHidden()
                }
                Toggle(store.t("Random first player"), isOn: $options.randomStart)
                mode("setupCity")
                rule(store.t("Extra starting resources"), store.t("Everyone starts with one extra card of each resource."),
                     Binding(get: { (options.startBonus ?? 0) > 0 }, set: { options.startBonus = $0 ? 1 : 0 }))
            }
            Section(store.t("Visibility")) {
                mode("flipped")
                mode("blindfold")
                mode("hiddenNumbers")
                mode("fog")
                if options.sailing { mode("discovery") }
            }
            Section(store.t("Economy")) {
                mode("balancedDice")
                mode("doubleProd")
                mode("outOfTurnBank")
                rule(store.t("More knights"), store.t("Most development cards are knights."),
                     Binding(get: { options.deck == "war" }, set: { options.deck = $0 ? "war" : "normal" }))
                robber
            }
            Section(store.t("Events")) {
                mode("events")
                mode("chaos")
                if options.modes.contains("chaos") {
                    Picker(store.t("Living land: what gets shuffled"), selection: $options.chaosWhat) {
                        Text(store.t("Numbers")).tag("numbers")
                        Text(store.t("Resources")).tag("resources")
                        Text(store.t("Both")).tag("both")
                    }
                    Stepper(options.chaosEvery == 1 ? store.t("Every round") : store.t("Every {n} rounds", ["n": options.chaosEvery]),
                            value: $options.chaosEvery, in: 1...12)
                }
            }
            Button(store.t("Reset rules")) {
                options = store.applyingPreset(options.sailing ? "seafaring" : "classic", to: options)
                options.shuffle()
            }
        }
        .contentMargins(.top, 6, for: .scrollContent)
        .navigationTitle(store.t("Advanced"))
        .onChange(of: options) { old, new in
            var previous = old
            previous.seed = new.seed
            if previous != new && new.preset == old.preset && !["custom", "seafaring"].contains(new.preset) {
                options.preset = "custom"
            }
            if old.hidesBoard != new.hidesBoard { options.shuffle() }
        }
    }

    private var presets: some View {
        Section {
            NavigationLink {
                List(store.catalog.presets.filter { $0.id != "seafaring" }) { preset in
                    Button {
                        options = store.applyingPreset(preset.id, to: options)
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(store.t(preset.name)).font(.headline)
                                if let detail = preset.desc {
                                    Text(store.t(detail)).font(.subheadline).foregroundStyle(.secondary)
                                }
                            }
                            Spacer()
                            if options.preset == preset.id { Image(systemName: "checkmark") }
                        }
                    }
                }
                .navigationTitle(store.t("Preset"))
            } label: {
                LabeledContent(store.t("Preset"), value: store.t(store.catalog.presets.first { $0.id == options.preset }?.name ?? "Custom rules"))
            }
        }
    }

    private var robber: some View {
        let value = Binding(get: {
            options.modes.contains("noRobber") ? "noRobber" : options.modes.contains("friendlyRobber") ? "friendlyRobber" : "standard"
        }, set: { selection in
            options.modes.subtract(["friendlyRobber", "noRobber"])
            if selection != "standard" { options.modes.insert(selection) }
        })
        let details = store.catalog.modes.filter { ["friendlyRobber", "noRobber"].contains($0.id) }.map {
            store.t($0.name) + " · " + store.t($0.desc ?? "")
        }.joined(separator: "\n\n")
        return HStack(spacing: 0) {
            Text(store.t("Robber"))
            SetupInfo(title: store.t("Robber"), detail: details)
            Spacer()
            Picker(store.t("Robber"), selection: value) {
                Text(store.t("Standard")).tag("standard")
                Text(store.t("Friendly")).tag("friendlyRobber")
                Text(store.t("Off")).tag("noRobber")
            }.labelsHidden()
        }
    }

    @ViewBuilder private func mode(_ id: String) -> some View {
        if let option = store.catalog.modes.first(where: { $0.id == id }) {
            rule(store.t(option.name), id == "setupCity" ? store.t("Starting city upgrades your last starting settlement.") : store.t(option.desc ?? ""),
                 Binding(get: { options.modes.contains(id) }, set: { enabled in
                     if enabled { options.modes.insert(id) } else { options.modes.remove(id) }
                 }))
            .accessibilityIdentifier("mode-" + id)
        }
    }

    private func rule(_ title: String, _ detail: String, _ value: Binding<Bool>) -> some View {
        HStack(spacing: 6) {
            Text(title).fixedSize(horizontal: false, vertical: true).accessibilityHidden(true)
            Spacer(minLength: 0)
            SetupInfo(title: title, detail: detail)
            Toggle(title, isOn: value).labelsHidden()
        }
        .listRowInsets(EdgeInsets(top: 2, leading: 16, bottom: 2, trailing: 16))
    }
}
