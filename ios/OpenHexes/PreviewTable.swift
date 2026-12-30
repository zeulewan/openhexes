#if OPENHEXES_PREVIEWS
import SwiftUI

struct PreviewTable: View {
    @Environment(PreviewSession.self) private var session
    let store: GameStore
    @AppStorage("OpenHexes.physicalDetails") private var physicalDetails = true
    @AppStorage("OpenHexes.boardStyle") private var style = BoardStyle.tabletop
    @AppStorage("OpenHexes.softTileEdges") private var softEdges = false
    @AppStorage("OpenHexes.counts") private var counts = true
    @AppStorage("OpenHexes.recentLog") private var recentLog = false
    @State private var settings = false
    @State private var costs = false
    @State private var showBanner = true

    private var theme: GameTheme {
        store.theme(style, custom: nil, dark: session.palette.dark, physicalDetails: physicalDetails)
    }

    var body: some View {
        GeometryReader { frame in
            let landscape = frame.size.width > frame.size.height && frame.size.width > 570
            if let live = store.snapshot.game {
                let game = store.beforeToss ?? live
                VStack(spacing: 4) {
                    MatchView(game: game, store: store, softEdges: softEdges, landscape: landscape,
                              expandedSidebar: landscape && frame.size.width >= 790 && frame.size.height >= 500,
                              compactPortrait: !landscape && frame.size.height < 700,
                              openSettings: { settings = true }, openCosts: { costs = true })
                        .padding(.top, 5)
                        .modifier(PreviewDiscardTimer(game: game, store: store))
                    PreviewBar()
                }
                .allowsHitTesting(store.beforeToss == nil)
                .task(id: store.beforeToss == nil ? nil : live.rollCount) {
                    guard store.beforeToss != nil else { return }
                    // A suspended or unavailable renderer must never block controls.
                    do { try await Task.sleep(for: .seconds(4)) } catch { return }
                    store.revealToss(live.rollCount)
                }
                .safeAreaInset(edge: .top, spacing: 2) {
                    if session.screen == .alerts && showBanner {
                        Button { showBanner = false } label: {
                            Label(store.t("Your turn"), systemImage: "bell.fill")
                                .font(.subheadline.bold()).frame(maxWidth: .infinity, minHeight: 36)
                                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 20))
                        }.padding(.horizontal).accessibilityIdentifier("sample-alert")
                    }
                }
            } else {
                Button("Back to previews") { session.close() }.frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .overlay(alignment: .bottom) {
            if store.beforeToss == nil, let text = store.notice {
                Text(text).font(.footnote.bold()).padding(10).background(.regularMaterial, in: Capsule())
                    .padding(.bottom, 105).allowsHitTesting(false)
                    .task(id: text) {
                        try? await Task.sleep(for: .seconds(2))
                        if !Task.isCancelled { store.notice = nil }
                    }
            }
        }
        .foregroundStyle(session.palette.ink)
        .background {
            GeometryReader { frame in
                if theme.skeuomorphic, let image = ThemeArt.asset("home-wood-table.webp") {
                    Image(uiImage: image).resizable().scaledToFill().frame(width: frame.size.width, height: frame.size.height)
                        .clipped().overlay(Color(hex: "f6dfbb").opacity(0.51))
                } else { theme.color("background") }
            }.ignoresSafeArea()
        }
        .preferredColorScheme(session.palette.dark ? .dark : .light)
        .alert("Preview", isPresented: Binding(get: { store.error != nil }, set: { _ in store.error = nil })) {
            Button("OK") { store.error = nil }
        } message: { Text(store.error ?? "") }
        .sheet(isPresented: $settings) { options }
        .sheet(isPresented: $costs) {
            NavigationStack {
                List { CostList(store: store) }
                    .navigationTitle(store.t("Building Costs"))
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { Button(store.t("Close")) { costs = false } }
            }
        }
        .previewDiceFlight(store: store)
        .environment(\.gameTheme, theme)
        .tint(theme.color("accent"))
    }

    private var options: some View {
        NavigationStack {
            Form {
                Section("At the table") {
                    Toggle(isOn: $recentLog) {
                        Label(store.t("Show last 3 moves"), systemImage: "text.alignleft")
                    }.accessibilityIdentifier("recent-log-toggle")
                    TurnVibrationSetting(store: store)
                    DiscardTimerSetting()
                }
                if let game = store.snapshot.game {
                    Section("Your pieces left") { PreviewPieceStock(game: game, store: store) }
                }
                Section(store.t("Appearance")) {
                    Picker(store.t("Visual theme"), selection: $style) {
                        ForEach(BoardStyle.allCases) { Text($0.name).tag($0) }
                    }
                    if theme.classicArtwork {
                        Toggle("Skeuomorphic mode", isOn: $physicalDetails).accessibilityIdentifier("skeuomorphic-mode")
                    }
                    PreviewColorControls(store: store)
                    HeroIsland(preview: store.homePreview,
                               colors: store.catalog.colorModes.first { $0.id == store.colorMode }?.colors ?? [],
                               softEdges: softEdges)
                        .transformEnvironment(\.gameTheme) { $0.uprightBoard = session.fourAcross }
                        .frame(maxWidth: .infinity).frame(height: 224)
                        .clipShape(RoundedRectangle(cornerRadius: 13))
                        .accessibilityHidden(true)
                    if theme.classicArtwork { Toggle(store.t("Soft tile edges"), isOn: $softEdges) }
                    Toggle(store.t("Show resource counts"), isOn: $counts)
                }
                Section {
                    Button("Restart sample") { settings = false; session.start() }
                    Button("All layouts") { settings = false; session.close() }
                }
            }
            .navigationTitle(store.t("Settings"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button(store.t("Close")) { settings = false }.accessibilityIdentifier("settings-close") }
        }
    }
}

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

struct PreviewSheet: ViewModifier {
    @Environment(PreviewSession.self) private var preview: PreviewSession?
    let isTrade: Bool

    @ViewBuilder func body(content: Content) -> some View {
        if let preview, !preview.isLive {
            content
                .safeAreaInset(edge: .bottom, spacing: 0) { PreviewBar(sheet: true) }
                .presentationBackground(preview.palette.surface)
                .environment(\.colorScheme, preview.palette.dark ? .dark : .light)
                .preferredColorScheme(preview.palette.dark ? .dark : .light)
                .foregroundStyle(preview.palette.ink)
                .presentationDetents(isTrade && preview.style == 9 ? [.medium, .large] : [.large])
        } else {
            content
        }
    }
}
#endif
