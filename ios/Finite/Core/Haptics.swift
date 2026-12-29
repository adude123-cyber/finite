import UIKit

/// Light taps for deliberate actions only (a like, sending, scanning). Never for anything that wants your attention.
enum Haptics {
    @MainActor static func tap() { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
    @MainActor static func soft() { UIImpactFeedbackGenerator(style: .soft).impactOccurred() }
    @MainActor static func success() { UINotificationFeedbackGenerator().notificationOccurred(.success) }
    @MainActor static func warn() { UINotificationFeedbackGenerator().notificationOccurred(.warning) }
}
