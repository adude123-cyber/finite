import SwiftUI

struct PostCard: View {
    @Environment(AppModel.self) private var app
    @State var post: Post
    var label: String? = nil
    var showComments = true
    var onRemoved: (() -> Void)? = nil
    @State private var page = 0
    @State private var viewer: Int?
    @State private var confirmDelete = false
    @State private var reporting = false
    @State private var removed = false

    var body: some View {
        if !removed { card }
    }

    var card: some View {
        VStack(alignment: .leading, spacing: 0) {
            header
            if post.isQuestion && post.photos.isEmpty {
                Text(post.caption).font(.serif(24)).padding(22).frame(maxWidth: .infinity, alignment: .leading)
                    .background(LinearGradient(colors: [Theme.accent.opacity(0.14), Theme.accent.opacity(0.05)], startPoint: .topLeading, endPoint: .bottomTrailing), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .padding(.horizontal, 12)
            } else if !post.photos.isEmpty {
                photos
            }
            actions
            if !(post.isQuestion && post.photos.isEmpty) && !post.caption.isEmpty {
                (Text(post.author.displayName).bold() + Text("  ") + Text(post.caption)).font(.subheadline).padding(.horizontal, 16).padding(.bottom, 14)
            }
            if let tags = post.tags?.filter({ $0.pending != true }), !tags.isEmpty {
                Text("With " + tags.map(\.user.firstName).formatted(.list(type: .and))).font(.footnote).foregroundStyle(Theme.muted).padding(.horizontal, 16).padding(.bottom, 12)
            }
        }
        .card(Theme.postRadius)
        .clipShape(RoundedRectangle(cornerRadius: Theme.postRadius, style: .continuous))
        .fullScreenCover(item: Binding(get: { viewer.map(IdentifiedInt.init) }, set: { viewer = $0?.value })) { v in
            PhotoViewer(photos: post.photos, start: v.value)
        }
        .confirmationDialog("Delete this post?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Delete", role: .destructive) { Task { try? await API.shared.deletePost(post.id); removed = true; onRemoved?(); app.show("Deleted.") } }
        } message: { Text("It’s removed for everyone, with its photos and comments.") }
        .sheet(isPresented: $reporting) { ReportSheet(kind: "post", id: post.id, user: post.author).presentationDetents([.medium]) }
    }

    var header: some View {
        HStack(spacing: 10) {
            NavigationLink(value: ProfileRoute(username: post.author.username)) {
                HStack(spacing: 10) {
                    Avatar(user: post.author, size: 36)
                    VStack(alignment: .leading, spacing: 1) {
                        HStack(spacing: 5) {
                            Text(post.author.displayName).font(.subheadline.weight(.semibold))
                            if post.fromCircle == true { Circle().fill(Theme.accent).frame(width: 6, height: 6).accessibilityLabel("in your circle") }
                            Text("· \(Fmt.ago(post.takenAt ?? post.createdAt))").font(.footnote).foregroundStyle(Theme.muted)
                        }
                        if post.isQuestion { Text("Asking the circle").font(.caption.weight(.semibold)).foregroundStyle(Theme.accent) }
                        else if let label { Text(label).font(.caption.weight(.semibold)).foregroundStyle(Theme.accent) }
                        else if let l = post.location, !l.isEmpty { Text(l).font(.caption).foregroundStyle(Theme.muted) }
                    }
                }
            }.buttonStyle(.plain)
            Spacer()
            Menu {
                if post.mine {
                    Button { Task { try? await API.shared.archive(post.id, post.archived != true); removed = post.archived != true; app.show(post.archived == true ? "Back on your profile." : "Archived. Only you can see it.") } } label: {
                        Label(post.archived == true ? "Unarchive" : "Archive (hide, don’t delete)", systemImage: "archivebox")
                    }
                    Button(role: .destructive) { confirmDelete = true } label: { Label("Delete post", systemImage: "trash") }
                } else {
                    Button { reporting = true } label: { Label("Report or block", systemImage: "flag") }
                }
            } label: { Image(systemName: "ellipsis").frame(width: 36, height: 36).foregroundStyle(Theme.ink) }
            .accessibilityLabel("More")
        }
        .padding(.horizontal, 14).padding(.vertical, 12)
    }

    var photos: some View {
        let aspect = post.photos.first?.aspect ?? 1
        return TabView(selection: $page) {
            ForEach(Array(post.photos.enumerated()), id: \.offset) { i, ph in
                RemoteImage(path: ph.url)
                    .contentShape(Rectangle())
                    .onTapGesture { viewer = i } // a tap opens the photo; liking is only ever the heart
                    .accessibilityLabel(ph.alt?.isEmpty == false ? ph.alt! : "Photo \(i + 1) of \(post.photos.count)")
                    .accessibilityAddTraits(.isButton)
                    .tag(i)
            }
        }
        .tabViewStyle(.page(indexDisplayMode: post.photos.count > 1 ? .automatic : .never))
        .aspectRatio(aspect, contentMode: .fit)
        .clipped()
    }

    var actions: some View {
        HStack(spacing: 6) {
            Button {
                post.likedByMe.toggle(); Haptics.tap()
                let on = post.likedByMe
                Task { do { try await API.shared.like(post.id, on) } catch { post.likedByMe = !on; app.show(error.localizedDescription) } }
            } label: {
                Image(systemName: post.likedByMe ? "heart.fill" : "heart").font(.title3)
                    .foregroundStyle(post.likedByMe ? Color(red: 0.9, green: 0.27, blue: 0.3) : Theme.ink)
                    .symbolEffect(.bounce, value: post.likedByMe)
                    .frame(width: 40, height: 40)
            }
            .accessibilityLabel(post.likedByMe ? "Liked" : "Like")
            if post.canComment == true && showComments {
                NavigationLink(value: PostRoute(id: post.id)) {
                    if post.isQuestion {
                        Label("Answer", systemImage: "bubble.left").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.accent)
                            .padding(.horizontal, 14).padding(.vertical, 8).background(Theme.accent.opacity(0.12), in: Capsule())
                    } else {
                        Image(systemName: "bubble.left").font(.title3).foregroundStyle(Theme.ink).frame(width: 40, height: 40)
                    }
                }.accessibilityLabel("Comments")
            }
            Spacer()
            if post.canKeep == true {
                Button {
                    let on = !(post.keptByMe ?? false); post.keptByMe = on; Haptics.tap()
                    Task { do { try await API.shared.keep(post.id, on) } catch { post.keptByMe = !on } }
                } label: {
                    Image(systemName: post.keptByMe == true ? "bookmark.fill" : "bookmark").font(.title3).foregroundStyle(Theme.ink).frame(width: 40, height: 40)
                }.accessibilityLabel(post.keptByMe == true ? "Kept. Only you can see your Keeps." : "Keep")
            }
        }
        .padding(.horizontal, 8).padding(.vertical, 4)
    }
}

struct IdentifiedInt: Identifiable { let value: Int; var id: Int { value } }

/// A post from another platform, read through Finite. Just the photo and words: no counts, no link out to its feed.
struct OtherPostCard: View {
    let post: OtherPost
    var label: String? = nil
    @State private var viewer: Int?
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Avatar(user: User(id: 0, username: post.username, displayName: post.account?.name ?? post.handle ?? post.username, avatar: post.account?.picture), size: 36)
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 5) {
                        Text(post.account?.name ?? post.handle ?? post.username).font(.subheadline.weight(.semibold))
                        if let d = post.date { Text("· \(Fmt.ago(d))").font(.footnote).foregroundStyle(Theme.muted) }
                    }
                    Text(label ?? "\(post.handle.map { "@\($0)" } ?? "") · \(post.platformName ?? "")").font(.caption).foregroundStyle(label == nil ? Theme.muted : Theme.accent)
                }
                Spacer()
            }.padding(14)
            if !post.photos.isEmpty {
                TabView {
                    ForEach(Array(post.photos.enumerated()), id: \.offset) { i, ph in
                        RemoteImage(path: ph.url).contentShape(Rectangle()).onTapGesture { viewer = i }
                    }
                }
                .tabViewStyle(.page(indexDisplayMode: post.photos.count > 1 ? .automatic : .never))
                .aspectRatio(post.photos.count > 1 ? 0.8 : 1, contentMode: .fit)
                .overlay(alignment: .topLeading) {
                    if post.video == true { Label("Video", systemImage: "play.fill").font(.caption.weight(.semibold)).padding(.horizontal, 9).padding(.vertical, 5).background(.ultraThinMaterial, in: Capsule()).padding(10) }
                }
            }
            if let c = post.caption, !c.isEmpty { Text(c).font(.subheadline).lineLimit(6).padding(14) }
        }
        .card(Theme.postRadius)
        .clipShape(RoundedRectangle(cornerRadius: Theme.postRadius, style: .continuous))
        .fullScreenCover(item: Binding(get: { viewer.map(IdentifiedInt.init) }, set: { viewer = $0?.value })) { v in PhotoViewer(photos: post.photos, start: v.value) }
    }
}

struct PostDetailView: View {
    @Environment(AppModel.self) private var app
    let id: Int
    @State private var post: Post?
    @State private var comments: [Comment] = []
    @State private var draft = ""
    @State private var error: String?
    @State private var sending = false
    @FocusState private var focused: Bool

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                if let post {
                    PostCard(post: post, showComments: false)
                    if post.canComment == true { commentsCard(post) }
                    else if !post.mine { Text("Only \(post.author.firstName)’s circle can comment.").font(.footnote).foregroundStyle(Theme.muted) }
                } else if let error { EmptyState(title: "Not here", message: error) }
                else { SkeletonPost() }
            }
            .frame(maxWidth: 620).frame(maxWidth: .infinity)
            .padding(12)
        }
        .scrollDismissesKeyboard(.interactively)
        .paperBackground()
        .navigationTitle(post?.isQuestion == true ? "Question" : "Post")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
    }

    func commentsCard(_ post: Post) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            SectionLabel(post.isQuestion ? "Answers" : "Comments")
            HStack(spacing: 10) {
                Avatar(user: app.me?.user, size: 32)
                TextField(post.isQuestion ? "Your answer…" : "Add a comment for \(post.author.firstName)…", text: $draft, axis: .vertical)
                    .lineLimit(1...5).focused($focused)
                    .padding(.horizontal, 14).padding(.vertical, 10)
                    .background(Theme.paper, in: RoundedRectangle(cornerRadius: 18))
                    .overlay(RoundedRectangle(cornerRadius: 18).strokeBorder(Theme.line))
                Button("Post") { send(post) }.font(.body.weight(.semibold)).disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || sending)
            }
            ForEach(comments) { c in
                HStack(alignment: .top, spacing: 10) {
                    Avatar(user: c.user, size: 32)
                    VStack(alignment: .leading, spacing: 2) {
                        HStack { Text(c.user.displayName).font(.subheadline.weight(.semibold)); Text(Fmt.ago(c.at)).font(.caption).foregroundStyle(Theme.muted) }
                        Text(c.text).font(.subheadline)
                    }
                    Spacer()
                }
                .contextMenu {
                    if c.canDelete == true { Button(role: .destructive) { Task { try? await API.shared.delete("/api/comments/\(c.id)"); await load() } } label: { Label("Delete", systemImage: "trash") } }
                }
            }
            if comments.isEmpty { Text("Only \(post.mine ? "your" : "\(post.author.firstName)’s") circle can see comments here.").font(.footnote).foregroundStyle(Theme.muted).frame(maxWidth: .infinity) }
        }
        .padding(16).card()
    }

    func load() async {
        do {
            let p = try await API.shared.post(id)
            post = p
            if p.canComment == true { comments = (try? await API.shared.comments(id)) ?? [] }
        } catch { self.error = error.localizedDescription }
    }

    func send(_ post: Post) {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        sending = true
        Task {
            do { try await API.shared.addComment(post.id, text); draft = ""; Haptics.tap(); comments = (try? await API.shared.comments(post.id)) ?? comments }
            catch { app.show(error.localizedDescription) }
            sending = false
        }
    }
}

/// Full screen: swipe between photos, pinch or double-tap to zoom, drag down to close.
struct PhotoViewer: View {
    let photos: [Photo]
    @State var start: Int
    @Environment(\.dismiss) private var dismiss
    @State private var drag: CGFloat = 0

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Color.black.opacity(1 - min(abs(drag) / 500, 0.6)).ignoresSafeArea()
            TabView(selection: $start) {
                ForEach(Array(photos.enumerated()), id: \.offset) { i, ph in
                    ZoomableImage(path: ph.url, onDrag: { drag = $0 }, onDismiss: { dismiss() })
                        .accessibilityLabel(ph.alt?.isEmpty == false ? ph.alt! : "Photo")
                        .tag(i)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: photos.count > 1 ? .always : .never))
            .offset(y: drag)
            Button { dismiss() } label: {
                Image(systemName: "xmark").font(.body.weight(.semibold)).foregroundStyle(.white).frame(width: 40, height: 40).background(.ultraThinMaterial, in: Circle())
            }
            .padding(16).accessibilityLabel("Close")
        }
        .statusBarHidden()
    }
}

struct ZoomableImage: View {
    let path: String
    var onDrag: (CGFloat) -> Void
    var onDismiss: () -> Void
    @State private var scale: CGFloat = 1
    @State private var last: CGFloat = 1
    @State private var offset: CGSize = .zero
    @State private var lastOffset: CGSize = .zero

    var body: some View {
        RemoteImage(path: path, contentMode: .fit)
            .scaleEffect(scale)
            .offset(offset)
            .gesture(MagnifyGesture()
                .onChanged { v in scale = max(1, min(last * v.magnification, 5)) }
                .onEnded { _ in last = scale; if scale <= 1 { withAnimation(.spring) { offset = .zero; lastOffset = .zero } } })
            .simultaneousGesture(DragGesture()
                .onChanged { v in
                    if scale > 1 { offset = CGSize(width: lastOffset.width + v.translation.width, height: lastOffset.height + v.translation.height) }
                    else if abs(v.translation.height) > abs(v.translation.width) { onDrag(v.translation.height) }
                }
                .onEnded { v in
                    if scale > 1 { lastOffset = offset }
                    else if abs(v.translation.height) > 120 { onDismiss() }
                    else { withAnimation(.spring) { onDrag(0) } }
                })
            .onTapGesture(count: 2) {
                // Double-tap zooms. It never likes.
                withAnimation(.spring(duration: 0.3)) {
                    if scale > 1 { scale = 1; last = 1; offset = .zero; lastOffset = .zero } else { scale = 2.5; last = 2.5 }
                }
            }
    }
}

struct ReportSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    let kind: String
    let id: Int
    let user: User
    @State private var reason = ""
    var body: some View {
        NavigationStack {
            Form {
                Section("Report") {
                    TextField("What’s wrong? (optional)", text: $reason, axis: .vertical).lineLimit(2...4)
                    Button("Send report") { Task { do { try await API.shared.report(kind: kind, id: id, reason: reason); app.show("Thanks. Someone will look at it."); dismiss() } catch { app.show(error.localizedDescription) } } }
                }
                Section {
                    Button("Block \(user.displayName)", role: .destructive) { Task { do { try await API.shared.block(user.id); app.show("Blocked. They aren’t told."); app.refreshToken &+= 1; dismiss() } catch { app.show(error.localizedDescription) } } }
                } footer: { Text("Blocked people can’t find you or see your posts, and you won’t see theirs.") }
            }
            .scrollContentBackground(.hidden).paperBackground()
            .navigationTitle(user.displayName).navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
    }
}
