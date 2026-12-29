import UIKit
import CoreImage
import CoreImage.CIFilterBuiltins

/// Crop shapes the composer offers, the same as the web app.
enum CropShape: String, CaseIterable, Identifiable {
    case portrait = "4:5", square = "1:1", landscape = "1.91:1", original = "Original"
    var id: String { rawValue }
    /// Width ÷ height, or nil to keep the photo's own (clamped to what the feed shows).
    var ratio: Double? {
        switch self {
        case .portrait: return 0.8
        case .square: return 1
        case .landscape: return 1.91
        case .original: return nil
        }
    }
}

enum Imaging {
    /// The centered crop rect (in pixels) for a given size, ratio, zoom (≥1) and offset (-1…1 of the slack on each axis).
    static func cropRect(size: CGSize, ratio: Double?, zoom: Double = 1, offset: CGPoint = .zero) -> CGRect {
        let own = size.width / size.height
        let r = ratio ?? min(max(own, 0.8), 1.91)
        var w: Double, h: Double
        if own > r { h = size.height; w = h * r } else { w = size.width; h = w / r }
        let z = max(1, zoom)
        w /= z; h /= z
        let slackX = (size.width - w) / 2, slackY = (size.height - h) / 2
        let ox = max(-1, min(1, offset.x)), oy = max(-1, min(1, offset.y))
        let x = slackX + ox * slackX, y = slackY + oy * slackY
        return CGRect(x: x.rounded(), y: y.rounded(), width: w.rounded(), height: h.rounded())
    }

    /// Crops, scales down to `maxEdge` and re-encodes as JPEG. Re-encoding drops the photo's location
    /// and other metadata before anything leaves the phone.
    static func prepare(_ image: UIImage, ratio: Double?, zoom: Double = 1, offset: CGPoint = .zero, maxEdge: CGFloat = 2048, quality: CGFloat = 0.85) -> Data? {
        let up = image.normalizedUp()
        guard let cg = up.cgImage else { return nil }
        let px = CGSize(width: cg.width, height: cg.height)
        let rect = cropRect(size: px, ratio: ratio, zoom: zoom, offset: offset)
        guard let cropped = cg.cropping(to: rect) else { return nil }
        let scale = min(1, maxEdge / max(rect.width, rect.height))
        let out = CGSize(width: (rect.width * scale).rounded(), height: (rect.height * scale).rounded())
        let fmt = UIGraphicsImageRendererFormat()
        fmt.scale = 1
        let img = UIGraphicsImageRenderer(size: out, format: fmt).image { _ in
            UIImage(cgImage: cropped).draw(in: CGRect(origin: .zero, size: out))
        }
        return img.jpegData(compressionQuality: quality)
    }

    /// A crisp QR code for a circle code link.
    static func qr(_ text: String, size: CGFloat = 600) -> UIImage? {
        let f = CIFilter.qrCodeGenerator()
        f.message = Data(text.utf8)
        f.correctionLevel = "M"
        guard let ci = f.outputImage else { return nil }
        let s = size / ci.extent.width
        let scaled = ci.transformed(by: CGAffineTransform(scaleX: s, y: s))
        guard let cg = CIContext().createCGImage(scaled, from: scaled.extent) else { return nil }
        return UIImage(cgImage: cg)
    }

    /// Pulls the circle token out of a scanned link like https://host/c/<token>.
    static func circleToken(from scanned: String) -> String? {
        guard let u = URL(string: scanned.trimmingCharacters(in: .whitespacesAndNewlines)) else { return nil }
        let parts = u.path.split(separator: "/")
        guard parts.count == 2, parts[0] == "c", parts[1].count >= 8 else { return nil }
        return String(parts[1])
    }
}

extension UIImage {
    func normalizedUp() -> UIImage {
        if imageOrientation == .up { return self }
        let fmt = UIGraphicsImageRendererFormat()
        fmt.scale = scale
        return UIGraphicsImageRenderer(size: size, format: fmt).image { _ in draw(in: CGRect(origin: .zero, size: size)) }
    }
}
