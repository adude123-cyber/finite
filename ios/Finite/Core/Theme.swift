import SwiftUI
import UIKit

/// Finite's warm paper palette, matching the web app in light and dark.
enum Theme {
    static let paper = dyn(light: 0xf6f3ee, dark: 0x151412)
    static let card = dyn(light: 0xfffdf9, dark: 0x1e1c19)
    static let ink = dyn(light: 0x1d1b18, dark: 0xece8e1)
    static let muted = dyn(light: 0x6f6a62, dark: 0xa39d93)
    static let line = dyn(light: 0xe4ded4, dark: 0x2f2c27)
    static let accent = dyn(light: 0xcc6b45, dark: 0xe08561)
    static let calm = dyn(light: 0x5f9a82, dark: 0x7fb09b)

    static let postRadius: CGFloat = 24
    static let cardRadius: CGFloat = 20

    static func dyn(light: UInt32, dark: UInt32) -> Color {
        Color(UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: dark) : UIColor(hex: light) })
    }
}

extension UIColor {
    convenience init(hex: UInt32) {
        self.init(red: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: 1)
    }
}

extension Font {
    /// The serif used for titles and quotes, like the web app.
    static func serif(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font { .system(size: size, weight: weight, design: .serif) }
}

/// A rounded card on the paper background.
struct CardBackground: ViewModifier {
    var radius: CGFloat = Theme.cardRadius
    func body(content: Content) -> some View {
        content
            .background(Theme.card, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous).strokeBorder(Theme.line, lineWidth: 1))
    }
}
extension View {
    func card(_ radius: CGFloat = Theme.cardRadius) -> some View { modifier(CardBackground(radius: radius)) }
    func paperBackground() -> some View { background(Theme.paper.ignoresSafeArea()) }
}

/// Black pill, the primary action everywhere.
struct PrimaryButton: ButtonStyle {
    var full = true
    var compact = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(compact ? .subheadline.weight(.semibold) : .body.weight(.semibold))
            .frame(maxWidth: full ? .infinity : nil)
            .padding(.vertical, compact ? 8 : 14).padding(.horizontal, compact ? 14 : 22)
            .foregroundStyle(Theme.paper)
            .background(Theme.ink, in: Capsule())
            .opacity(configuration.isPressed ? 0.75 : 1)
            .scaleEffect(configuration.isPressed ? 0.98 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}
struct SecondaryButton: ButtonStyle {
    var full = true
    var compact = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(compact ? .subheadline.weight(.semibold) : .body.weight(.semibold))
            .frame(maxWidth: full ? .infinity : nil)
            .padding(.vertical, compact ? 8 : 12).padding(.horizontal, compact ? 14 : 18)
            .foregroundStyle(Theme.ink)
            .background(Theme.card, in: Capsule())
            .overlay(Capsule().strokeBorder(Theme.line))
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}

/// Small caps label above a group, like "FOR YOU".
struct SectionLabel: View {
    let text: String
    init(_ t: String) { text = t }
    var body: some View {
        Text(text.uppercased()).font(.caption.weight(.semibold)).tracking(1.2).foregroundStyle(Theme.muted)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

enum Fmt {
    static func ago(_ ms: Double, now: Date = Date()) -> String {
        let d = Date(timeIntervalSince1970: ms / 1000)
        let s = now.timeIntervalSince(d)
        if s < 60 { return "now" }
        if s < 3600 { return "\(Int(s / 60))m" }
        if s < 86400 { return "\(Int(s / 3600))h" }
        if Calendar.current.isDateInYesterday(d) { return "Yesterday" }
        if s < 6 * 86400 { return d.formatted(.dateTime.weekday(.abbreviated)) }
        return d.formatted(.dateTime.month(.abbreviated).day().year(Calendar.current.component(.year, from: d) == Calendar.current.component(.year, from: now) ? .omitted : .defaultDigits))
    }
    static func time(_ d: Date?) -> String { d?.formatted(date: .omitted, time: .shortened) ?? "" }
    static func duration(minutes m: Int) -> String {
        if m < 60 { return "\(m) min" }
        return m % 60 == 0 ? "\(m / 60) h" : "\(m / 60) h \(m % 60) min"
    }
}
