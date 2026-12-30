// Run with `xcrun swift PreviewIcon.swift`. The output is always beside this source.
import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

let space = CGColorSpace(name: CGColorSpace.sRGB)!
let side = 1024

func bitmap(_ width: Int) -> CGContext {
    CGContext(data: nil, width: width, height: width, bitsPerComponent: 8, bytesPerRow: 0,
              space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
}

func color(_ hex: UInt32, _ alpha: CGFloat = 1) -> CGColor {
    let rgb = [16, 8, 0].map { CGFloat((hex >> $0) & 0xff) / 255 }
    return CGColor(colorSpace: space, components: rgb + [alpha])!
}

func blend(_ colors: [CGColor]) -> CGGradient {
    CGGradient(colorsSpace: space, colors: colors as CFArray, locations: nil)!
}

let ink = bitmap(side * 3)
ink.scaleBy(x: 3, y: 3)
ink.translateBy(x: 0, y: CGFloat(side))
ink.scaleBy(x: 1, y: -1)

func light(_ colors: [CGColor], from: CGPoint, to: CGPoint, inside path: CGPath? = nil) {
    ink.saveGState()
    if let path {
        ink.addPath(path)
        ink.clip()
    }
    ink.drawLinearGradient(blend(colors), start: from, end: to, options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    ink.restoreGState()
}

func glow(_ tint: CGColor, at center: CGPoint, radius: CGFloat) {
    ink.drawRadialGradient(blend([tint, tint.copy(alpha: 0)!]), startCenter: center, startRadius: 0,
                           endCenter: center, endRadius: radius, options: [])
}

// Point-up tiles with soft corners. All three use the same bevel and light source.
func hexagon(_ radius: CGFloat, y: CGFloat = 0) -> CGPath {
    let points = (0..<6).map { index in
        let angle = CGFloat(index) * .pi / 3
        return CGPoint(x: sin(angle) * radius, y: y - cos(angle) * radius)
    }
    let path = CGMutablePath()
    path.move(to: CGPoint(x: (points[5].x + points[0].x) / 2, y: (points[5].y + points[0].y) / 2))
    for index in points.indices {
        path.addArc(tangent1End: points[index], tangent2End: points[(index + 1) % 6], radius: 26)
    }
    path.closeSubpath()
    return path
}

func tile(at center: CGPoint, face: [UInt32], edge: [UInt32], bevel: [UInt32]) {
    ink.saveGState()
    defer { ink.restoreGState() }
    ink.translateBy(x: center.x, y: center.y)
    let radius: CGFloat = 196
    let back = hexagon(radius, y: 23)
    for (offset, blur, strength) in [(CGSize(width: 10, height: -19), 40.0, 0.46), (CGSize(width: 3, height: -6), 10.0, 0.52)] {
        ink.saveGState()
        ink.setShadow(offset: offset, blur: blur, color: color(0x001c20, strength))
        ink.setFillColor(color(edge[1]))
        ink.addPath(back)
        ink.fillPath()
        ink.restoreGState()
    }
    light(edge.map { color($0) }, from: CGPoint(x: -160, y: 135), to: CGPoint(x: 160, y: 105), inside: back)
    let upper = CGPoint(x: -86, y: -125)
    let lower = CGPoint(x: 79, y: 136)
    light(bevel.map { color($0) }, from: upper, to: lower, inside: hexagon(radius))
    light(face.map { color($0) }, from: upper, to: lower, inside: hexagon(radius - 10))
}

// Punch a glint through the top tile. The dark upper rim and warm lower lip imply depth.
func sparkle(y: CGFloat) -> CGPath {
    let path = CGMutablePath()
    path.move(to: CGPoint(x: 0, y: -109))
    let transform = CGAffineTransform(translationX: 512, y: y).scaledBy(x: 0.9, y: 1)
    for step in 0..<4 {
        let turn = CGAffineTransform(rotationAngle: CGFloat(step) * .pi / 2)
        path.addCurve(to: CGPoint(x: 109, y: 0).applying(turn),
                      control1: CGPoint(x: 17, y: -30).applying(turn),
                      control2: CGPoint(x: 30, y: -17).applying(turn))
    }
    path.closeSubpath()
    var matrix = transform
    return path.copy(using: &matrix)!
}

light([color(0x196d6a), color(0x0b5251), color(0x052c36)], from: .zero, to: CGPoint(x: 660, y: 1070))
glow(color(0x4db5a3, 0.49), at: CGPoint(x: 272, y: 130), radius: 740)
glow(color(0x00656b, 0.25), at: CGPoint(x: 880, y: 820), radius: 530)

let top: CGFloat = 296
tile(at: CGPoint(x: 320, y: 633),
     face: [0xfffff6, 0xffefca, 0xf3d499],
     edge: [0xc08749, 0xad6e32, 0x915125, 0x6f3a21],
     bevel: [0xffffff, 0xfff7db, 0xdfae70, 0xc17d42])
tile(at: CGPoint(x: 704, y: 633),
     face: [0xffc58d, 0xfa8c54, 0xdf5834],
     edge: [0xb24727, 0x95311c, 0x76231d, 0x691d1a],
     bevel: [0xffecc0, 0xffb173, 0xef7540, 0xba4028])
tile(at: CGPoint(x: 512, y: top),
     face: [0xffeeaa, 0xffcf5b, 0xffac34],
     edge: [0xe49b39, 0xba6520, 0x9f521f, 0x82421b],
     bevel: [0xfff9cb, 0xffed99, 0xffba3c, 0xe58629])
let star = sparkle(y: top)
ink.addPath(star)
ink.setStrokeColor(color(0xffec95))
ink.setLineWidth(8)
ink.setLineJoin(.round)
ink.strokePath()
light([color(0x052c36), color(0x0a524f), color(0x186962)],
      from: CGPoint(x: 480, y: top - 37), to: CGPoint(x: 543, y: top + 55), inside: star)

let finished = bitmap(side)
finished.interpolationQuality = .high
finished.draw(ink.makeImage()!, in: CGRect(x: 0, y: 0, width: side, height: side))
let target = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("PreviewIcon.png")
let output = CGImageDestinationCreateWithURL(target as CFURL, UTType.png.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(output, finished.makeImage()!, nil)
precondition(CGImageDestinationFinalize(output), "Could not save preview icon")
