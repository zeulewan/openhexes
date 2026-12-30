#if OPENHEXES_PREVIEWS
import SwiftUI

struct PreviewTable: View {
    @Environment(PreviewSession.self) private var session
    let store: GameStore
    @AppStorage("OpenHexes.boardStyle") private var style = BoardStyle.tabletop
    @AppStorage("OpenHexes.softTileEdges") private var softEdges = false
    @AppStorage("OpenHexes.counts") private var counts = true
    @State private var settings = false
    @State private var costs = false
    @State private var showBanner = true

    private var theme: GameTheme { store.theme(style, custom: nil, dark: session.palette.dark) }

    var body: some View {
        GeometryReader { frame in
            let landscape = frame.size.width > frame.size.height && frame.size.width > 570
            if let game = store.snapshot.game {
                VStack(spacing: 4) {
                    MatchView(game: game, store: store, softEdges: softEdges, landscape: landscape,
                              expandedSidebar: landscape && frame.size.width >= 790 && frame.size.height >= 500,
                              compactPortrait: !landscape && frame.size.height < 700,
                              openSettings: { settings = true }, openCosts: { costs = true })
                        .padding(.top, 5)
                    PreviewBar()
                }
                .overlay(alignment: .top) {
                    if session.screen == .alerts && showBanner {
                        Button { showBanner = false } label: {
                            Label("Your turn · Sample notification", systemImage: "bell.fill")
                                .font(.headline).padding().frame(maxWidth: .infinity)
                                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 20))
                        }.padding().accessibilityIdentifier("sample-alert")
                    }
                }
            } else {
                Button("Back to previews") { session.close() }.frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .overlay(alignment: .bottom) {
            if let text = store.notice {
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
                if [1, 5, 6].contains(session.style), let image = ThemeArt.asset("home-wood-table.webp") {
                    Image(uiImage: image).resizable().scaledToFill().frame(width: frame.size.width, height: frame.size.height)
                        .clipped().overlay(Color(hex: "f6dfbb").opacity(0.51))
                } else { session.palette.background }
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
        .environment(\.gameTheme, theme)
        .tint(theme.color("accent"))
    }

    private var options: some View {
        NavigationStack {
            Form {
                Section(store.t("Appearance")) {
                    Picker(store.t("Visual theme"), selection: $style) {
                        ForEach(BoardStyle.allCases) { Text($0.name).tag($0) }
                    }
                    PreviewColorControls(store: store)
                    HeroIsland(preview: store.homePreview,
                               colors: store.catalog.colorModes.first { $0.id == store.colorMode }?.colors ?? [],
                               softEdges: softEdges)
                        .frame(maxWidth: .infinity).frame(height: 224)
                        .clipShape(RoundedRectangle(cornerRadius: 13))
                        .accessibilityHidden(true)
                    if theme.classicArtwork { Toggle(store.t("Soft tile edges"), isOn: $softEdges) }
                    Toggle(store.t("Show resource counts"), isOn: $counts)
                }
                Section {
                    Button("Restart sample") { settings = false; session.start(session.style) }
                    Button("All layouts") { settings = false; session.close() }
                }
            }
            .navigationTitle(store.t("Settings"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button(store.t("Close")) { settings = false }.accessibilityIdentifier("settings-close") }
        }
    }
}
#endif
