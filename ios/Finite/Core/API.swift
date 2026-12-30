import Foundation

/// An error the Finite server explained in words, or a connection problem.
struct APIError: LocalizedError, Equatable {
    let status: Int
    let message: String
    var errorDescription: String? { message }

    static let offline = APIError(status: 0, message: "You’re offline. This needs a connection.")
}

/// Talks to the same JSON API the web app uses. The login is a cookie, kept by URLSession's
/// shared cookie store, so photos (which need the same cookie) load through the same session.
final class API: @unchecked Sendable {
    static let shared = API()

    private(set) var base: URL
    let session: URLSession
    private let decoder: JSONDecoder = {
        let d = JSONDecoder()
        return d
    }()

    static let defaultServer = "https://orange-trout-jr9rx57xxrxv355gx-8787.app.github.dev"
    private static let serverKey = "finite.server"

    init(session: URLSession? = nil) {
        let saved = UserDefaults.standard.string(forKey: API.serverKey) ?? API.defaultServer
        base = URL(string: saved) ?? URL(string: API.defaultServer)!
        if let session { self.session = session } else {
            let c = URLSessionConfiguration.default
            c.httpCookieStorage = .shared
            c.httpShouldSetCookies = true
            c.httpCookieAcceptPolicy = .always
            c.requestCachePolicy = .useProtocolCachePolicy
            c.urlCache = URLCache(memoryCapacity: 30 << 20, diskCapacity: 200 << 20)
            self.session = URLSession(configuration: c)
        }
    }

    /// Point the app at another Finite server (for example a local one while testing).
    func setServer(_ text: String) -> Bool {
        guard let url = API.normalizeServer(text) else { return false }
        base = url
        UserDefaults.standard.set(url.absoluteString, forKey: API.serverKey)
        return true
    }

    static func normalizeServer(_ text: String) -> URL? {
        var t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        while t.hasSuffix("/") { t.removeLast() }
        if t.isEmpty { return nil }
        if !t.contains("://") { t = (t.hasPrefix("localhost") || t.hasPrefix("127.") ? "http://" : "https://") + t }
        guard let u = URL(string: t), let scheme = u.scheme, ["http", "https"].contains(scheme), u.host != nil else { return nil }
        return u
    }

    /// Turns a server path like /photos/abc into a full URL.
    func url(_ path: String?) -> URL? {
        guard let path, !path.isEmpty else { return nil }
        if path.hasPrefix("http://") || path.hasPrefix("https://") { return URL(string: path) }
        return URL(string: path, relativeTo: base)?.absoluteURL
    }

    func request(_ method: String, _ path: String, body: Encodable? = nil, raw: Data? = nil, contentType: String? = nil) -> URLRequest {
        var r = URLRequest(url: URL(string: path, relativeTo: base)!.absoluteURL)
        r.httpMethod = method
        r.setValue("1", forHTTPHeaderField: "x-finite") // the server's CSRF check
        r.setValue("Finite-iOS/1.0", forHTTPHeaderField: "x-finite-client")
        if let raw {
            r.httpBody = raw
            r.setValue(contentType ?? "image/jpeg", forHTTPHeaderField: "content-type")
        } else if let body {
            r.httpBody = try? JSONEncoder().encode(AnyEncodable(body))
            r.setValue("application/json", forHTTPHeaderField: "content-type")
        }
        r.timeoutInterval = 25
        return r
    }

    @discardableResult
    func send<T: Decodable>(_ method: String, _ path: String, body: Encodable? = nil, raw: Data? = nil, as: T.Type = T.self) async throws -> T {
        let (data, res): (Data, URLResponse)
        #if DEBUG
        let t0 = Date()
        defer { if UserDefaults.standard.bool(forKey: "finite.trace") { print("[api] \(method) \(path) \(Int(Date().timeIntervalSince(t0) * 1000))ms") } }
        #endif
        do { (data, res) = try await session.data(for: request(method, path, body: body, raw: raw)) }
        catch {
            #if DEBUG
            if UserDefaults.standard.bool(forKey: "finite.trace") { print("[api] \(method) \(path) failed: \(error)") }
            #endif
            throw APIError.offline
        }
        let status = (res as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let msg = (try? JSONDecoder().decode(ErrorBody.self, from: data))?.error ?? "Something went wrong."
            if status == 401 { NotificationCenter.default.post(name: .finiteLoggedOut, object: nil) }
            throw APIError(status: status, message: msg)
        }
        if T.self == Empty.self { return Empty() as! T }
        do { return try decoder.decode(T.self, from: data) }
        catch { throw APIError(status: status, message: "The server sent something this app doesn’t understand yet.") }
    }

    func get<T: Decodable>(_ path: String, as t: T.Type = T.self) async throws -> T { try await send("GET", path, as: t) }
    func post(_ path: String, _ body: Encodable? = nil) async throws { _ = try await send("POST", path, body: body ?? [String: String](), as: Empty.self) }
    func delete(_ path: String, _ body: Encodable? = nil) async throws { _ = try await send("DELETE", path, body: body, as: Empty.self) }

    func clearSession() {
        HTTPCookieStorage.shared.cookies?.forEach { HTTPCookieStorage.shared.deleteCookie($0) }
        session.configuration.urlCache?.removeAllCachedResponses()
    }

    // MARK: - Endpoints

    func login(username: String, password: String) async throws {
        try await post("/api/login", ["username": username, "password": password])
    }
    func signup(name: String, username: String, password: String, invite: String?) async throws -> String {
        var b = ["displayName": name, "username": username, "password": password, "tz": TimeZone.current.identifier]
        if let invite, !invite.isEmpty { b["invite"] = invite }
        return try await send("POST", "/api/signup", body: b, as: SignupResult.self).recoveryCode
    }
    func logout() async { try? await post("/api/logout"); clearSession() }
    func me() async throws -> Me { try await get("/api/me") }
    func feed() async throws -> Feed { try await get("/api/feed") }
    func post(_ id: Int) async throws -> Post { try await get("/api/posts/\(id)") }
    func comments(_ id: Int) async throws -> [Comment] { try await get("/api/posts/\(id)/comments", as: Comments.self).comments }
    func addComment(_ id: Int, _ text: String) async throws { try await post("/api/posts/\(id)/comments", ["text": text]) }
    func like(_ id: Int, _ on: Bool) async throws { try await post("/api/posts/\(id)/like", ["liked": on]) }
    func keep(_ id: Int, _ on: Bool) async throws {
        if on { try await post("/api/keeps/\(id)") } else { try await delete("/api/keeps/\(id)") }
    }
    func markSeen(_ id: Int) async { try? await post("/api/views", ["postId": id]) }
    /// Ends this delivery's session. The summary says what you saw, never more than that.
    func done() async -> SessionSummary? {
        struct R: Decodable { var summary: SessionSummary? }
        return (try? await send("POST", "/api/feed/done", body: [String: String](), as: R.self))?.summary
    }
    func friends() async throws -> [User] { try await get("/api/friends") }
    func profile(_ username: String) async throws -> Profile { try await get("/api/users/\(username.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? username)") }
    func search(_ q: String) async throws -> [SearchResult] {
        try await get("/api/search?q=\(q.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")", as: SearchResults.self).results
    }
    func searchStatus() async throws -> SearchStatus { try await get("/api/search/status") }
    func searchOther(_ q: String) async throws -> OtherSearch { try await get("/api/ig/search?q=\(enc(q))") }
    func otherProfile(_ username: String) async throws -> OtherProfile {
        do { return try await get("/api/ig/u/\(enc(username))") }
        catch {
            struct Lookup: Decodable { let account: OtherPost.Account; var recent: [OtherPost]; var following: Bool }
            let l: Lookup = try await get("/api/ig/lookup?username=\(enc(username))")
            return OtherProfile(account: l.account, following: l.following, posts: l.recent)
        }
    }
    func followOther(_ username: String, _ on: Bool) async throws {
        if on { try await post("/api/ig/follows", ["username": username]) } else { try await delete("/api/ig/follows/\(enc(username))") }
    }
    private func enc(_ s: String) -> String { s.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-._~"))) ?? s }
    func follow(_ id: Int) async throws -> String { try await send("POST", "/api/follows", body: ["userId": id], as: Relation.self).relation }
    func unfollow(_ id: Int) async throws { try await delete("/api/follows/\(id)") }
    func circleCode() async throws -> CircleCode { try await get("/api/circle/code") }
    func joinCircle(token: String) async throws -> User {
        let hold = try await send("POST", "/api/circle/hold", body: ["token": token], as: Hold.self)
        return try await send("POST", "/api/circle/join", body: ["hold": hold.hold], as: Joined.self).user
    }
    func upload(jpeg: Data) async throws -> Upload { try await send("POST", "/api/uploads", raw: jpeg, as: Upload.self) }
    func createPost(_ draft: NewPost) async throws -> Int { try await send("POST", "/api/posts", body: draft, as: Created.self).id }
    func deletePost(_ id: Int) async throws { try await delete("/api/posts/\(id)") }
    func archive(_ id: Int, _ on: Bool) async throws { try await post("/api/posts/\(id)/archive", ["archived": on]) }
    func instead() async throws -> Instead { try await get("/api/instead") }
    func didThis(_ idea: Idea) async throws { try await post("/api/instead/done", DoneBody(ideaId: idea.id, kind: idea.kind, minutes: idea.minutes, text: idea.text)) }
    func didThis(text: String) async throws { try await post("/api/instead/done", DoneBody(ideaId: nil, kind: "mine", minutes: nil, text: text)) }
    func free() async throws -> Free { try await get("/api/free") }
    func setFree(_ note: String) async throws { _ = try await send("PUT", "/api/free", body: ["note": note], as: Empty.self) }
    func clearFree() async throws { try await delete("/api/free") }
    func joinFree(_ userId: Int, _ on: Bool) async throws { try await post("/api/free/\(userId)/join", ["in": on]) }
    func phoneDown(minutes: Int) async throws { try await post("/api/me/phonedown", ["minutes": minutes]) }
    func endPhoneDown() async throws -> DownSummary { try await send("POST", "/api/me/phonedown/end", body: [String: String](), as: DownSummary.self) }
    func report(kind: String, id: Int, reason: String) async throws { try await post("/api/reports", ReportBody(kind: kind, id: id, reason: reason)) }
    func block(_ userId: Int) async throws { try await post("/api/blocks", ["userId": userId]) }
    func deleteAccount(password: String) async throws { try await delete("/api/me", ["password": password]); clearSession() }
    func keeps() async throws -> [GridPost] { try await get("/api/me/keeps", as: GridPosts.self).posts }
}

extension Notification.Name {
    static let finiteLoggedOut = Notification.Name("finite.loggedOut")
}

struct Empty: Decodable {}
private struct ErrorBody: Decodable { let error: String }
private struct SignupResult: Decodable { let recoveryCode: String }
private struct Comments: Decodable { let comments: [Comment] }
private struct SearchResults: Decodable { let results: [SearchResult] }
private struct Relation: Decodable { let relation: String }
private struct Hold: Decodable { let hold: String }
private struct Joined: Decodable { let user: User }
private struct Created: Decodable { let id: Int }
struct GridPosts: Decodable { let posts: [GridPost] }
private struct DoneBody: Encodable { let ideaId: String?; let kind: String; let minutes: Int?; let text: String }
private struct ReportBody: Encodable { let kind: String; let id: Int; let reason: String }

/// Lets `send` take any Encodable body.
struct AnyEncodable: Encodable {
    let value: Encodable
    init(_ v: Encodable) { value = v }
    func encode(to encoder: Encoder) throws { try value.encode(to: encoder) }
}
