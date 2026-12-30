import ImageIO
import SwiftUI

struct PlayerBanner: View {
    @Environment(\.gameTheme) private var theme
    let flag: String?
    let palette: [String]
    let color: Color
    let height: CGFloat
    var fillArtwork = false

    private static let imageCache: NSCache<NSString, UIImage> = {
        let cache = NSCache<NSString, UIImage>()
        cache.countLimit = 32
        return cache
    }()

    var body: some View {
        HStack(spacing: 2) {
            if theme.adaptiveColors {
                RoundedRectangle(cornerRadius: 2).fill(color)
                    .frame(width: 7, height: height)
                    .overlay(RoundedRectangle(cornerRadius: 2).strokeBorder(.primary.opacity(0.45), lineWidth: 0.75))
            }
            artwork
        }
        .accessibilityHidden(true)
    }

    private var artwork: some View {
        Group {
            if let flag, let image = Self.embeddedImage(flag) {
                Image(uiImage: image).resizable().aspectRatio(contentMode: fillArtwork ? .fill : .fit)
            } else if let flag, flag.utf8.count == 144, palette.count == 16 {
                let pixels = flag.compactMap { $0.hexDigitValue }
                if pixels.count == 144 {
                    Canvas { context, size in
                        let width = size.width / 12
                        let height = size.height / 12
                        for (i, pixel) in pixels.enumerated() {
                            let rect = CGRect(x: CGFloat(i % 12) * width, y: CGFloat(i / 12) * height,
                                              width: width, height: height)
                            context.fill(Path(rect), with: .color(Color(hex: palette[pixel])), style: FillStyle(antialiased: false))
                        }
                    }
                } else {
                    color
                }
            } else {
                color
            }
        }
        .frame(width: height * 1.5, height: height)
        .clipped()
    }

    private static func embeddedImage(_ flag: String) -> UIImage? {
        guard flag.hasPrefix("data:image/"), flag.utf8.count < 60_000 else { return nil }
        let key = flag as NSString
        if let cached = imageCache.object(forKey: key) { return cached }
        guard let separator = flag.firstIndex(of: ","), flag[..<separator].hasSuffix(";base64"),
              let data = Data(base64Encoded: String(flag[flag.index(after: separator)...])),
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              let thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: 200
              ] as CFDictionary) else { return nil }
        let image = UIImage(cgImage: thumbnail)
        imageCache.setObject(image, forKey: key)
        return image
    }
}
