import Foundation

// The shapes the Finite server sends. Optional wherever the server may leave a field out,
// so a newer server never breaks an older app.

struct User: Codable, Identifiable, Hashable {
    let id: Int
    let username: String
    let displayName: String
    var bio: String?
    var avatar: String?
    var birthday: String?
    var since: Double?
    var relation: String?

    var firstName: String { displayName.split(separator: " ").first.map(String.init) ?? displayName }
    var initial: String { String(displayName.prefix(1)).uppercased() }
}

struct Me: Decodable {
    let user: User
    var downUntil: String?
    var tagsWaiting: Int?
    var postsToday: Int?
    var postsPerDay: Int?
    var postedToday: Bool?
    var circleSize: Int?
    var circleMax: Int?
    var toConfirm: Int?
    var followRequests: Int?
    var nextDelivery: String?
    var settings: Settings?

    struct Settings: Decodable {
        var deliveries: [Int]?
        var bedtime: Bedtime?
        struct Bedtime: Decodable { let start: Int; let end: Int }
    }
}

struct Photo: Codable, Hashable {
    var id: String?
    let url: String
    var width: Int?
    var height: Int?
    var alt: String?

    var aspect: Double {
        guard let w = width, let h = height, w > 0, h > 0 else { return 1 }
        // Same limits as the web app: between 4:5 portrait and 1.91:1 landscape.
        return min(max(Double(w) / Double(h), 0.8), 1.91)
    }
}

struct Tag: Codable, Hashable {
    let user: User
    var pending: Bool?
}

struct Post: Decodable, Identifiable, Hashable {
    let id: Int
    let author: User
    var caption: String
    var location: String?
    var photos: [Photo]
    let createdAt: Double
    var takenAt: Double?
    var imported: Bool?
    var likedByMe: Bool
    var mine: Bool
    var fromCircle: Bool?
    var canComment: Bool?
    var kind: String?
    var tags: [Tag]?
    var keptByMe: Bool?
    var canKeep: Bool?
    var hasComments: Bool?
    var archived: Bool?
    var instead: String?

    var isQuestion: Bool { kind == "ask" }
    var date: Date { Date(timeIntervalSince1970: (takenAt ?? createdAt) / 1000) }

    enum CodingKeys: String, CodingKey {
        case id, author, caption, location, photos, createdAt, takenAt, imported, likedByMe, mine, fromCircle, canComment, kind, tags, keptByMe, canKeep, hasComments, archived, instead
    }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        id = try c.decode(Int.self, forKey: .id)
        author = try c.decode(User.self, forKey: .author)
        caption = try c.decodeIfPresent(String.self, forKey: .caption) ?? ""
        location = try c.decodeIfPresent(String.self, forKey: .location)
        photos = try c.decodeIfPresent([Photo].self, forKey: .photos) ?? []
        createdAt = try c.decode(Double.self, forKey: .createdAt)
        takenAt = try c.decodeIfPresent(Double.self, forKey: .takenAt)
        imported = try c.decodeIfPresent(Bool.self, forKey: .imported)
        likedByMe = try c.decodeIfPresent(Bool.self, forKey: .likedByMe) ?? false
        mine = try c.decodeIfPresent(Bool.self, forKey: .mine) ?? false
        fromCircle = try c.decodeIfPresent(Bool.self, forKey: .fromCircle)
        canComment = try c.decodeIfPresent(Bool.self, forKey: .canComment)
        kind = try c.decodeIfPresent(String.self, forKey: .kind)
        tags = try c.decodeIfPresent([Tag].self, forKey: .tags)
        keptByMe = try c.decodeIfPresent(Bool.self, forKey: .keptByMe)
        canKeep = try c.decodeIfPresent(Bool.self, forKey: .canKeep)
        hasComments = try c.decodeIfPresent(Bool.self, forKey: .hasComments)
        archived = try c.decodeIfPresent(Bool.self, forKey: .archived)
        instead = try? c.decodeIfPresent(String.self, forKey: .instead)
    }
    static func == (a: Post, b: Post) -> Bool { a.id == b.id && a.likedByMe == b.likedByMe && a.keptByMe == b.keptByMe && a.caption == b.caption }
    func hash(into h: inout Hasher) { h.combine(id) }
}

/// A post from an account on another platform (Bluesky, Mastodon, Tumblr, YouTube…), read through Finite.
struct OtherPost: Decodable, Hashable {
    let id: String
    let username: String
    var platformName: String?
    var handle: String?
    var video: Bool?
    var caption: String?
    var date: Double?
    var photos: [Photo]
    var account: Account?

    struct Account: Decodable, Hashable {
        let username: String
        var name: String?
        var picture: String?
        var platformName: String?
        var handle: String?
        var bio: String?
        var label: String { handle ?? "@\(username)" }
        var asUser: User { User(id: 0, username: username, displayName: name ?? handle ?? username, avatar: picture) }
    }
}

/// Search results from other platforms: public accounts, read without logging in anywhere.
struct OtherSearch: Decodable {
    struct Hit: Decodable, Identifiable {
        let account: OtherPost.Account
        var recent: [OtherPost]
        var following: Bool
        var id: String { account.username }
    }
    var results: [Hit]
    var unsupported: String?
    var error: String?
}

struct OtherProfile: Decodable {
    let account: OtherPost.Account
    var following: Bool
    var posts: [OtherPost]
}

struct FeedItem: Decodable, Identifiable {
    let kind: String
    var post: Post?
    var ig: OtherPost?
    var user: User?
    var label: String?
    var yearsAgo: Int?
    var ref: String?

    var id: String {
        switch kind {
        case "post", "recap", "memory": return "\(kind)-\(post?.id ?? 0)"
        case "ig": return "ig-\(ig?.id ?? "")"
        default: return "\(kind)-\(ref ?? user?.username ?? "")"
        }
    }
}

struct SessionSummary: Decodable, Equatable { var posts: Int; var people: Int; var minutes: Int }

struct Feed: Decodable {
    /// ok · waiting (this delivery was read; the next comes on the hour) · bedtime · down (phone down)
    var state: String?
    var items: [FeedItem]?
    var nextDelivery: String?
    var lastDelivery: String?
    var until: String?
    var downUntil: String?
    var testMode: Bool?

    var isOpen: Bool { state == nil || state == "ok" }
}

struct Comment: Decodable, Identifiable {
    let id: Int
    let text: String
    let at: Double
    let user: User
    var mine: Bool?
    var canDelete: Bool?
}

struct GridPost: Decodable, Identifiable, Hashable {
    let id: Int
    var cover: String?
    var count: Int?
    var date: Double?
    var kind: String?
    var seen: Bool?
    var caption: String?
}

struct Profile: Decodable {
    let user: User
    var isSelf: Bool?
    var relation: String?
    var followsYou: Bool?
    var friendsSince: Double?
    var followMode: String?
    var posts: [GridPost]
    var tagged: [GridPost]?
    var hasYear: Bool?
}

struct SearchResult: Decodable, Identifiable {
    let id: Int
    let username: String
    let displayName: String
    var bio: String?
    var avatar: String?
    var relation: String?
    var asUser: User { User(id: id, username: username, displayName: displayName, bio: bio, avatar: avatar) }
}

struct SearchStatus: Decodable {
    let open: Bool
    var reason: String?
    var opensAt: String?
}

struct CircleCode: Decodable {
    let token: String
    let expiresAt: Double
    let url: String
    var slotMs: Double?
}

struct Upload: Decodable { let id: String; var width: Int?; var height: Int? }

struct NewPost: Encodable {
    struct Photo: Encodable { let uploadId: String; let alt: String }
    var caption: String
    var photos: [Photo]
    var audience: String   // "followers" (followers and circle) or "circle"
    var kind: String?      // "ask" for a question to your circle
    var tags: [Int]?
}

struct Idea: Decodable, Identifiable, Hashable {
    let id: String
    let text: String
    var minutes: Int?
    var kind: String
    var kindName: String?
    var link: Link?
    struct Link: Decodable, Hashable { let label: String; let url: String }
}

struct Plan: Decodable, Identifiable {
    let id: Int
    let text: String
    var place: String?
    var startsAt: Double?
    let author: User
    var imIn: Bool?
}

struct DoneThing: Decodable, Hashable {
    var id: Int?
    let text: String
}

struct Instead: Decodable {
    var ideas: [Idea]
    var mine: [String]?
    var done: [DoneThing]?
    var plans: [Plan]?
    var shufflesLeft: Int?
}

/// Free today: one line to your circle, for today only.
struct Free: Decodable {
    struct Mine: Decodable { let note: String; var at: Double?; var going: [User] }
    struct Friend: Decodable, Identifiable {
        let user: User
        let note: String
        var at: Double?
        var imIn: Bool
        var going: [User]
        var id: Int { user.id }
    }
    var mine: Mine?
    var circle: [Friend]
}

struct DownSummary: Decodable {
    let minutes: Int
    var did: [DoneThing]?
}

enum ISO {
    static let f: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    static func date(_ s: String?) -> Date? {
        guard let s else { return nil }
        return f.date(from: s) ?? ISO8601DateFormatter().date(from: s)
    }
}
