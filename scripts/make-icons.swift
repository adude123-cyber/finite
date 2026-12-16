// Finite's mark: an almost-closed ring (a feed that ends), ink on warm paper.
import AppKit
let out = CommandLine.arguments[1]
func render(_ s: Int, _ name: String, padded: Bool) {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: s, pixelsHigh: s, bitsPerSample: 8, samplesPerPixel: 4,
                               hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let S = CGFloat(s)
    NSColor(red: 0.965, green: 0.953, blue: 0.933, alpha: 1).setFill()
    NSRect(x: 0, y: 0, width: S, height: S).fill()
    let r = S * (padded ? 0.26 : 0.32)
    let c = NSPoint(x: S / 2, y: S / 2)
    let arc = NSBezierPath()
    arc.appendArc(withCenter: c, radius: r, startAngle: 115, endAngle: 65, clockwise: false)
    arc.lineWidth = S * 0.075
    arc.lineCapStyle = .round
    NSColor(red: 0.11, green: 0.10, blue: 0.09, alpha: 1).setStroke()
    arc.stroke()
    let d = S * 0.075
    NSColor(red: 0.80, green: 0.42, blue: 0.27, alpha: 1).setFill()
    let end = NSPoint(x: c.x + r * cos(65 * .pi / 180), y: c.y + r * sin(65 * .pi / 180))
    NSBezierPath(ovalIn: NSRect(x: end.x - d * 0.9, y: end.y - d * 0.9 + S * 0.12, width: d * 1.8, height: d * 1.8)).fill()
    NSGraphicsContext.restoreGraphicsState()
    let png = rep.representation(using: .png, properties: [:])!
    try! png.write(to: URL(fileURLWithPath: "\(out)/\(name)"))
}
render(192, "icon-192.png", padded: false)
render(512, "icon-512.png", padded: false)
render(512, "icon-maskable-512.png", padded: true)
render(180, "apple-touch-icon.png", padded: false)
