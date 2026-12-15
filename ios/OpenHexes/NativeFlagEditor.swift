import ImageIO
import PhotosUI
import SwiftUI

@MainActor
struct NativeFlagEditor: View {
    private enum Tool: String, CaseIterable {
        case pencil = "Pencil", line = "Line", rectangle = "Rectangle", circle = "Circle", eraser = "Eraser"

        var symbol: String {
            switch self {
            case .pencil: "pencil"
            case .line: "line.diagonal"
            case .rectangle: "rectangle.fill"
            case .circle: "circle.fill"
            case .eraser: "eraser"
            }
        }
    }

    let store: GameStore
    let onSave: (String, String) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.gameTheme) private var theme
    @State private var canvas: UIImage
    @State private var castle: Color
    @State private var ink = Color.black
    @State private var tool = Tool.pencil
    @State private var width = 4.0
    @State private var undo: [UIImage] = []
    @State private var redo: [UIImage] = []
    @State private var points: [CGPoint] = []
    @State private var picker: PhotosPickerItem?
    @State private var photo: UIImage?
    @State private var zoom = 1.0
    @State private var offset = CGSize.zero
    @State private var dragOrigin: CGSize?
    @State private var failure: String?

    init(store: GameStore, flag: String?, color: String, onSave: @escaping (String, String) -> Void) {
        self.store = store
        self.onSave = onSave
        _castle = State(initialValue: Color(hex: color))
        _canvas = State(initialValue: FlagRaster.open(flag, palette: store.catalog.flagPalette, color: color))
    }

    var body: some View {
        let photoLabel = store.t("Choose photo")
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    HStack {
                        PhotosPicker(selection: $picker, matching: .images) {
                            Label(photoLabel, systemImage: "photo")
                        }
                        .accessibilityIdentifier("flag-photo")
                        if picker != nil { ProgressView() }
                        Spacer()
                        if photo == nil {
                            historyButtons
                        }
                    }
                    .frame(minHeight: 44)
                    drawingArea
                    if photo == nil { paintingTools } else { croppingTools }
                    Divider()
                    HStack {
                        Image(systemName: "house.fill").foregroundStyle(Color(hex: store.castleColor(FlagRaster.hex(castle))))
                        ColorPicker(store.t("Your castle color"), selection: $castle, supportsOpacity: false)
                            .accessibilityIdentifier("flag-castle")
                    }
                    .frame(minHeight: 44)
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 18)
                .frame(maxWidth: 480)
                .frame(maxWidth: .infinity)
            }
            .background(theme.color("background"))
            .navigationTitle(store.t("Flag and castle color"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(store.t("Cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(store.t("Save"), action: save)
                        .disabled(picker != nil || !points.isEmpty)
                        .accessibilityIdentifier("flag-save")
                }
            }
            .alert(store.t("Error"), isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
                Button("OK") { failure = nil }
            } message: {
                Text(failure ?? "")
            }
            .task(id: picker) { await loadPhoto() }
        }
        .tint(theme.color("accent"))
    }

    private var historyButtons: some View {
        HStack(spacing: 0) {
            Button {
                guard let last = undo.popLast() else { return }
                redo.append(canvas)
                canvas = last
            } label: {
                Image(systemName: "arrow.uturn.backward").frame(width: 44, height: 44)
            }
            .accessibilityLabel(store.t("Undo"))
            .disabled(undo.isEmpty)
            Button {
                guard let next = redo.popLast() else { return }
                undo.append(canvas)
                canvas = next
            } label: {
                Image(systemName: "arrow.uturn.forward").frame(width: 44, height: 44)
            }
            .accessibilityLabel(store.t("Redo"))
            .disabled(redo.isEmpty)
        }
    }

    private var drawingArea: some View {
        Color.white
            .aspectRatio(1.5, contentMode: .fit)
            .overlay {
                GeometryReader { proxy in
                    Image(uiImage: preview)
                        .resizable()
                        .interpolation(.none)
                        .frame(width: proxy.size.width, height: proxy.size.height)
                        .contentShape(Rectangle())
                        .highPriorityGesture(drawingGesture(scale: max(0.01, proxy.size.width / FlagRaster.size.width)))
                        .accessibilityLabel(store.t("flag"))
                        .accessibilityIdentifier("flag-canvas")
                }
            }
            .overlay(Rectangle().strokeBorder(theme.color("border"), lineWidth: 1).allowsHitTesting(false))
    }

    private var paintingTools: some View {
        VStack(spacing: 10) {
            HStack(spacing: 4) {
                ForEach(Tool.allCases, id: \.self) { candidate in
                    Button { tool = candidate } label: {
                        Image(systemName: candidate.symbol)
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .foregroundStyle(tool == candidate ? theme.color("accentInk") : theme.color("text"))
                            .background(tool == candidate ? theme.color("accent") : theme.color("panel"),
                                        in: RoundedRectangle(cornerRadius: 9))
                    }
                    .accessibilityLabel(store.t(candidate.rawValue))
                    .accessibilityAddTraits(tool == candidate ? .isSelected : [])
                }
            }
            if tool != .rectangle && tool != .circle {
                HStack {
                    Circle().fill(tool == .eraser ? Color.white : ink)
                        .frame(width: width * 1.5, height: width * 1.5)
                        .overlay(Circle().stroke(.secondary, lineWidth: 0.5))
                        .frame(width: 28, height: 28)
                    Slider(value: $width, in: 1...16, step: 1)
                        .accessibilityLabel(store.t("Brush size"))
                        .accessibilityValue("\(Int(width)) px")
                    Text("\(Int(width)) px").font(.caption.monospacedDigit()).frame(width: 42)
                }
            }
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 2), count: 8), spacing: 0) {
                ForEach(store.catalog.flagPalette, id: \.self) { hex in
                    Button {
                        ink = Color(hex: hex)
                        if tool == .eraser { tool = .pencil }
                    } label: {
                        Circle().fill(Color(hex: hex))
                            .overlay(Circle().stroke(.primary.opacity(0.2), lineWidth: 1))
                            .padding(3)
                            .overlay(Circle().strokeBorder(.primary, lineWidth: ink == Color(hex: hex) ? 2 : 0))
                            .frame(maxWidth: 41, maxHeight: 41)
                            .frame(height: 44)
                            .contentShape(Rectangle())
                    }
                    .accessibilityLabel(hex)
                }
            }
            HStack {
                ColorPicker(store.t("Current color"), selection: $ink, supportsOpacity: false)
                    .onChange(of: ink) { if tool == .eraser { tool = .pencil } }
                Spacer(minLength: 20)
                Button(store.t("🗑️ Clear")) { commit(FlagRaster.image { _ in }) }
            }
            .frame(minHeight: 44)
        }
        .buttonStyle(.plain)
    }

    private var croppingTools: some View {
        VStack(spacing: 10) {
            Text(store.t("Drag to position the photo.")).font(.subheadline)
            HStack {
                Image(systemName: "minus.magnifyingglass")
                Slider(value: $zoom, in: 1...4)
                    .accessibilityLabel(store.t("Zoom in"))
                    .accessibilityValue("\(Int(zoom * 100))%")
                    .onChange(of: zoom) { offset = bounded(offset) }
                Image(systemName: "plus.magnifyingglass")
            }
            HStack {
                Button(store.t("Cancel")) { photo = nil }
                Spacer()
                Button(store.t("Crop")) {
                    commit(preview)
                    photo = nil
                }
                .buttonStyle(.borderedProminent)
            }
        }
    }

    private func drawingGesture(scale: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: 0)
            .onChanged { gesture in
                if photo != nil {
                    let start = dragOrigin ?? offset
                    dragOrigin = start
                    offset = bounded(CGSize(width: start.width + gesture.translation.width / scale,
                                            height: start.height + gesture.translation.height / scale))
                } else {
                    let point = CGPoint(x: gesture.location.x / scale, y: gesture.location.y / scale)
                    if points.isEmpty { points.append(CGPoint(x: gesture.startLocation.x / scale, y: gesture.startLocation.y / scale)) }
                    if point != points.last { points.append(point) }
                }
            }
            .onEnded { _ in
                dragOrigin = nil
                if !points.isEmpty {
                    commit(preview)
                    points.removeAll()
                }
            }
    }

    private var preview: UIImage {
        if let photo {
            return FlagRaster.image { _ in photo.draw(in: FlagRaster.frame(photo, zoom: zoom, offset: offset)) }
        }
        guard let start = points.first, let last = points.last else { return canvas }
        return FlagRaster.image { context in
            canvas.draw(at: .zero)
            let fill = tool == .eraser ? UIColor.white : UIColor(ink)
            fill.setFill()
            fill.setStroke()
            let shape = CGRect(x: min(start.x, last.x), y: min(start.y, last.y),
                               width: abs(last.x - start.x), height: abs(last.y - start.y))
            switch tool {
            case .rectangle: context.fill(shape)
            case .circle: context.fillEllipse(in: shape)
            case .pencil, .eraser, .line:
                context.setLineCap(.round)
                context.setLineJoin(.round)
                context.setLineWidth(width)
                if points.count == 1 {
                    context.fillEllipse(in: CGRect(x: start.x - width / 2, y: start.y - width / 2, width: width, height: width))
                } else {
                    context.addLines(between: tool == .line ? [start, last] : points)
                    context.strokePath()
                }
            }
        }
    }

    private func commit(_ image: UIImage) {
        if undo.count == 40 { undo.removeFirst() }
        undo.append(canvas)
        canvas = image
        redo.removeAll()
    }

    private func bounded(_ translation: CGSize) -> CGSize {
        guard let photo else { return .zero }
        let frame = FlagRaster.frame(photo, zoom: zoom, offset: .zero)
        let dx = max(0, (frame.width - FlagRaster.size.width) / 2)
        let dy = max(0, (frame.height - FlagRaster.size.height) / 2)
        return CGSize(width: min(dx, max(-dx, translation.width)), height: min(dy, max(-dy, translation.height)))
    }

    private func loadPhoto() async {
        guard let picker else { return }
        let data = try? await picker.loadTransferable(type: Data.self)
        guard !Task.isCancelled else { return }
        self.picker = nil
        guard let data, let image = FlagRaster.thumbnail(data) else {
            failure = store.t("This photo could not be opened.")
            return
        }
        zoom = 1
        offset = .zero
        dragOrigin = nil
        photo = image
    }

    private func save() {
        guard let data = preview.pngData(), data.count < 44_980 else {
            failure = store.t("This flag could not be saved.")
            return
        }
        onSave("data:image/png;base64," + data.base64EncodedString(), FlagRaster.hex(castle))
        dismiss()
    }
}

@MainActor
private enum FlagRaster {
    static let size = CGSize(width: 120, height: 80)

    static func image(_ paint: (CGContext) -> Void) -> UIImage {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.preferredRange = .standard
        format.opaque = true
        return UIGraphicsImageRenderer(size: size, format: format).image { context in
            UIColor.white.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            paint(context.cgContext)
        }
    }

    static func open(_ flag: String?, palette: [String], color: String) -> UIImage {
        let grid = flag?.utf8.count == 144 ? flag?.compactMap(\.hexDigitValue) : nil
        return image { context in
            if let grid, grid.count == 144, palette.count == 16 {
                context.setShouldAntialias(false)
                for (index, value) in grid.enumerated() {
                    UIColor(Color(hex: palette[value])).setFill()
                    let height = size.height / 12
                    context.fill(CGRect(x: CGFloat(index % 12) * 10, y: CGFloat(index / 12) * height, width: 10, height: height))
                }
            } else if let flag, flag.hasPrefix("data:image/"), flag.utf8.count < 60_000,
                      let split = flag.firstIndex(of: ","), flag[..<split].hasSuffix(";base64"),
                      let bytes = Data(base64Encoded: String(flag[flag.index(after: split)...])), let bitmap = thumbnail(bytes) {
                bitmap.draw(in: CGRect(origin: .zero, size: size))
            } else {
                UIColor(Color(hex: color)).setFill()
                context.fill(CGRect(origin: .zero, size: CGSize(width: size.width, height: size.height / 2)))
            }
        }
    }

    static func thumbnail(_ data: Data) -> UIImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: 1_200
              ] as CFDictionary) else { return nil }
        return UIImage(cgImage: image)
    }

    static func frame(_ image: UIImage, zoom: CGFloat, offset: CGSize) -> CGRect {
        let scale = max(size.width / image.size.width, size.height / image.size.height) * zoom
        let width = image.size.width * scale, height = image.size.height * scale
        return CGRect(x: (size.width - width) / 2 + offset.width, y: (size.height - height) / 2 + offset.height,
                      width: width, height: height)
    }

    static func hex(_ color: Color) -> String {
        var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0, alpha: CGFloat = 0
        UIColor(color).getRed(&red, green: &green, blue: &blue, alpha: &alpha)
        let values = [red, green, blue].map { Int((min(1, max(0, $0)) * 255).rounded()) }
        return String(format: "#%02x%02x%02x", values[0], values[1], values[2])
    }
}
