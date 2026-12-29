import Foundation

struct Quote: Hashable {
    let text: String
    let by: String
    let source: String?
}

/// The same quotes the web app shows when a delivery ends. One per hour, so it changes with each delivery.
enum Quotes {
    static let all: [Quote] = [
    Quote(text: "How we spend our days is, of course, how we spend our lives.", by: "Annie Dillard", source: "The Writing Life"),
    Quote(text: "Instructions for living a life: Pay attention. Be astonished. Tell about it.", by: "Mary Oliver", source: "“Sometimes”"),
    Quote(text: "Tell me, what is it you plan to do with your one wild and precious life?", by: "Mary Oliver", source: "“The Summer Day”"),
    Quote(text: "Almost everything will work again if you unplug it for a few minutes, including you.", by: "Anne Lamott", source: nil),
    Quote(text: "My experience is what I agree to attend to.", by: "William James", source: "The Principles of Psychology"),
    Quote(text: "Attention is the rarest and purest form of generosity.", by: "Simone Weil", source: nil),
    Quote(text: "It is not that we have a short time to live, but that we waste a lot of it.", by: "Seneca", source: "On the Shortness of Life"),
    Quote(text: "I went to the woods because I wished to live deliberately.", by: "Henry David Thoreau", source: "Walden"),
    Quote(text: "Rest is not idleness, and to lie sometimes on the grass under trees on a summer’s day… is by no means a waste of time.", by: "John Lubbock", source: "The Use of Life"),
    Quote(text: "The best way out is always through.", by: "Robert Frost", source: "“A Servant to Servants”"),
    Quote(text: "Life is what happens to us while we are making other plans.", by: "Allen Saunders", source: nil),
    ]
    static func forHour(_ date: Date = Date()) -> Quote {
        all[Int(date.timeIntervalSince1970 / 3600) % all.count]
    }
}
