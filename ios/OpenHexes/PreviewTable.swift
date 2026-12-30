#if OPENHEXES_PREVIEWS
import SwiftUI

struct PreviewColorControls: View {
    let store: GameStore
    @AppStorage("OpenHexes.lastColorVision") private var lastMode = "deutan"

    var body: some View {
        let modes = store.catalog.colorModes.filter { $0.id != "standard" }
        Toggle(store.t("Colorblind-friendly mode"), isOn: Binding(
            get: { store.colorMode != "standard" },
            set: { enabled in
                if enabled {
                    let mode = modes.first { $0.id == lastMode } ?? modes.first { $0.id == "deutan" } ?? modes.first
                    if let mode { store.setColorMode(mode.id) }
                } else {
                    if store.colorMode != "standard" { lastMode = store.colorMode }
                    store.setColorMode("standard")
                }
            }
        ))
        .disabled(modes.isEmpty)
        .accessibilityIdentifier("colorblind-toggle")

        if let selected = modes.first(where: { $0.id == store.colorMode }) {
            VStack(spacing: 8) {
                Picker(store.t("Mode"), selection: Binding(get: { selected.id }, set: { id in
                    lastMode = id
                    store.setColorMode(id)
                })) {
                    ForEach(modes) { mode in Text(mode.name).tag(mode.id) }
                }
                .pickerStyle(.menu)
                .accessibilityIdentifier("colorblind-mode")
                HStack(spacing: 5) {
                    ForEach(selected.colors, id: \.self) { hex in
                        RoundedRectangle(cornerRadius: 4).fill(Color(hex: hex))
                            .overlay(RoundedRectangle(cornerRadius: 4).strokeBorder(.primary.opacity(0.4), lineWidth: 0.75))
                    }
                }
                .frame(height: 18)
                .accessibilityHidden(true)
            }
            .padding(.vertical, 4)
        }
    }
}
#endif
