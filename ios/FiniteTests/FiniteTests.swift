import XCTest
@testable import Finite

final class DecodingTests: XCTestCase {
    private func decode<T: Decodable>(_ t: T.Type, _ json: String) throws -> T { try JSONDecoder().decode(T.self, from: Data(json.utf8)) }

    func testFeedWithPostsDecodes() throws {
        let f = try decode(Feed.self, """
        {"testMode":true,"lastDelivery":"2026-12-29T07:25:52.360Z","state":"ok","items":[
          {"kind":"post","post":{"id":4,"author":{"id":3,"username":"sam","displayName":"Sam Lindqvist","bio":"Mostly soup photos.","avatar":"/photos/a","birthday":null},
           "caption":"Soup number 41.","location":"","photos":[{"id":"x","url":"/photos/x","width":1080,"height":1350,"alt":""}],"createdAt":1798299243110,
           "takenAt":null,"imported":false,"likedByMe":false,"mine":false,"instead":null,"fromCircle":true,"canComment":true,"kind":"photo","tags":[],"keptByMe":false,"canKeep":true,"hasComments":false}},
          {"kind":"ig","label":"New to you","ig":{"id":"bsky:a/1","username":"bsky:a.bsky.social","platform":"bsky","platformName":"Bluesky","handle":"a.bsky.social","video":false,"caption":"Hi","date":1798299243110,
           "photos":[{"url":"/igimg/m/abc/0","alt":""}],"account":{"username":"bsky:a.bsky.social","name":"A","picture":null,"platformName":"Bluesky","handle":"a.bsky.social"}}},
          {"kind":"birthday","ref":"7","user":{"id":7,"username":"theo","displayName":"Theo Marsh"}}
        ]}
        """)
        XCTAssertTrue(f.isOpen)
        XCTAssertEqual(f.items?.count, 3)
        XCTAssertEqual(f.items?[0].post?.photos.first?.aspect ?? 0, 0.8, accuracy: 0.001)
        XCTAssertEqual(f.items?[1].ig?.platformName, "Bluesky")
        XCTAssertEqual(Set(f.items!.map(\.id)).count, 3, "every feed item needs its own id")
    }

    func testWaitingAndDownStates() throws {
        XCTAssertFalse(try decode(Feed.self, #"{"state":"waiting","items":[]}"#).isOpen)
        let d = try decode(Feed.self, #"{"state":"down","downUntil":"2026-12-29T09:00:00.000Z"}"#)
        XCTAssertNotNil(ISO.date(d.downUntil))
    }

    func testQuestionPostWithoutPhotos() throws {
        let p = try decode(Post.self, #"{"id":14,"author":{"id":3,"username":"sam","displayName":"Sam"},"caption":"Which bakery?","photos":[],"createdAt":1,"likedByMe":false,"mine":false,"kind":"ask"}"#)
        XCTAssertTrue(p.isQuestion)
        XCTAssertTrue(p.photos.isEmpty)
    }

    func testOlderServerWithoutNewFieldsStillDecodes() throws {
        let p = try decode(Post.self, #"{"id":1,"author":{"id":1,"username":"a","displayName":"A"},"createdAt":5}"#)
        XCTAssertEqual(p.caption, "")
        XCTAssertFalse(p.likedByMe)
        XCTAssertNil(p.keptByMe)
    }

    func testMeFreeTodayAndInstead() throws {
        let me = try decode(Me.self, #"{"downUntil":null,"tagsWaiting":0,"user":{"id":1,"username":"you","displayName":"You"},"settings":{"deliveries":[0],"bedtime":{"start":1380,"end":360}},"postsToday":2,"postsPerDay":5}"#)
        XCTAssertEqual(me.settings?.bedtime?.start, 1380)
        let f = try decode(Free.self, #"{"mine":{"note":"Lunch?","at":1,"going":[]},"circle":[{"user":{"id":2,"username":"maya","displayName":"Maya Okafor"},"note":"Free after 5 for a walk","at":2,"imIn":true,"going":[{"id":1,"username":"you","displayName":"You"}]}]}"#)
        XCTAssertEqual(f.mine?.note, "Lunch?")
        XCTAssertEqual(f.circle.first?.user.firstName, "Maya")
        XCTAssertTrue(f.circle.first?.imIn ?? false)
        XCTAssertNil(try decode(Free.self, #"{"mine":null,"circle":[]}"#).mine)
        let i = try decode(Instead.self, #"{"ideas":[{"id":"album","text":"Listen to a whole album","minutes":40,"kind":"rest","kindName":"Rest","link":{"label":"Open Spotify","url":"https://open.spotify.com/"}}],"mine":["Practice guitar"],"done":[],"plans":[]}"#)
        XCTAssertEqual(i.ideas.first?.link?.label, "Open Spotify")
        let s = try decode(DownSummary.self, #"{"minutes":42,"did":[{"text":"Walk","kind":"mine","minutes":null}]}"#)
        XCTAssertEqual(s.did?.first?.text, "Walk")
    }

    func testNewPostEncodesWhatTheServerReads() throws {
        let body = NewPost(caption: "Hi", photos: [.init(uploadId: "u1", alt: "A dog")], audience: "circle", kind: "ask", tags: [2])
        let obj = try JSONSerialization.jsonObject(with: JSONEncoder().encode(body)) as! [String: Any]
        XCTAssertEqual(obj["audience"] as? String, "circle")
        XCTAssertEqual(obj["kind"] as? String, "ask")
        XCTAssertEqual((obj["photos"] as? [[String: String]])?.first?["uploadId"], "u1")
    }
    func testOtherPlatformSearch() throws {
        let o = try decode(OtherSearch.self, #"{"results":[{"account":{"username":"bsky:nasa.gov","name":"NASA","picture":"/igimg/x","platformName":"Bluesky","handle":"@nasa.gov","bio":"Space"},"recent":[{"id":"a1","username":"bsky:nasa.gov","platformName":"Bluesky","photos":[{"url":"/igimg/p"}]}],"following":false}]}"#)
        XCTAssertEqual(o.results.first?.account.label, "@nasa.gov")
        XCTAssertEqual(o.results.first?.recent.first?.photos.count, 1)
        XCTAssertEqual(try decode(OtherSearch.self, #"{"results":[],"unsupported":"TikTok"}"#).unsupported, "TikTok")
        let p = try decode(OtherProfile.self, #"{"account":{"username":"tumblr:staff"},"following":true,"posts":[]}"#)
        XCTAssertEqual(p.account.label, "@tumblr:staff")
        XCTAssertTrue(p.following)
    }
}

final class ImagingTests: XCTestCase {
    func testPortraitCropOfLandscapePhotoIsCentered() {
        let r = Imaging.cropRect(size: CGSize(width: 4000, height: 3000), ratio: 0.8)
        XCTAssertEqual(r.height, 3000)
        XCTAssertEqual(r.width, 2400)
        XCTAssertEqual(r.minX, 800)
    }

    func testOffsetAndZoomStayInsideThePhoto() {
        let size = CGSize(width: 3000, height: 4000)
        for zoom in [1.0, 2.0, 4.0] {
            for o in [CGPoint(x: -5, y: -5), .zero, CGPoint(x: 5, y: 5)] {
                let r = Imaging.cropRect(size: size, ratio: 1, zoom: zoom, offset: o)
                XCTAssertGreaterThanOrEqual(r.minX, 0); XCTAssertGreaterThanOrEqual(r.minY, 0)
                XCTAssertLessThanOrEqual(r.maxX, size.width); XCTAssertLessThanOrEqual(r.maxY, size.height)
            }
        }
    }

    func testOriginalIsClampedToWhatTheFeedShows() {
        let tall = Imaging.cropRect(size: CGSize(width: 1000, height: 3000), ratio: nil)
        XCTAssertEqual(tall.width / tall.height, 0.8, accuracy: 0.01)
        let wide = Imaging.cropRect(size: CGSize(width: 4000, height: 1000), ratio: nil)
        XCTAssertEqual(wide.width / wide.height, 1.91, accuracy: 0.01)
    }

    func testPrepareMakesASmallJPEG() throws {
        let img = UIGraphicsImageRenderer(size: CGSize(width: 3000, height: 2000)).image { c in UIColor.orange.setFill(); c.fill(CGRect(x: 0, y: 0, width: 3000, height: 2000)) }
        let data = try XCTUnwrap(Imaging.prepare(img, ratio: 1, maxEdge: 1080))
        XCTAssertEqual(Array(data.prefix(2)), [0xFF, 0xD8], "JPEG")
        let out = try XCTUnwrap(UIImage(data: data))
        XCTAssertEqual(out.size.width * out.scale, 1080, accuracy: 1)
        XCTAssertEqual(out.size.height * out.scale, 1080, accuracy: 1)
    }

    func testCircleTokenFromScannedLinks() {
        XCTAssertEqual(Imaging.circleToken(from: "https://finite.example/c/1.59950951.XPEsi1DAKLfQs6M8fl1x1H"), "1.59950951.XPEsi1DAKLfQs6M8fl1x1H")
        XCTAssertNil(Imaging.circleToken(from: "https://finite.example/u/maya"))
        XCTAssertNil(Imaging.circleToken(from: "not a link"))
        XCTAssertNotNil(Imaging.qr("https://finite.example/c/1.2.3"))
    }
}

final class AppLogicTests: XCTestCase {
    func testServerAddressesAreNormalized() {
        XCTAssertEqual(API.normalizeServer("finite.example.com/")?.absoluteString, "https://finite.example.com")
        XCTAssertEqual(API.normalizeServer("localhost:8787")?.absoluteString, "http://localhost:8787")
        XCTAssertNil(API.normalizeServer("ftp://x"))
        XCTAssertNil(API.normalizeServer("   "))
    }

    func testRequestsCarryTheCSRFHeader() {
        let r = API.shared.request("POST", "/api/posts/1/like", body: ["liked": true])
        XCTAssertEqual(r.value(forHTTPHeaderField: "x-finite"), "1")
        XCTAssertEqual(r.value(forHTTPHeaderField: "content-type"), "application/json")
    }

    func testQuotesChangeHourlyAndAreAttributed() {
        let a = Quotes.forHour(Date(timeIntervalSince1970: 3600 * 10))
        let b = Quotes.forHour(Date(timeIntervalSince1970: 3600 * 11))
        XCTAssertNotEqual(a, b)
        XCTAssertTrue(Quotes.all.allSatisfy { !$0.by.isEmpty })
    }

    func testAgoFormatting() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        XCTAssertEqual(Fmt.ago((now.timeIntervalSince1970 - 30) * 1000, now: now), "now")
        XCTAssertEqual(Fmt.ago((now.timeIntervalSince1970 - 600) * 1000, now: now), "10m")
        XCTAssertEqual(Fmt.ago((now.timeIntervalSince1970 - 7200) * 1000, now: now), "2h")
        XCTAssertEqual(Fmt.duration(minutes: 90), "1 h 30 min")
    }
}
