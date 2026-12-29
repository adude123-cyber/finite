import SwiftUI
import PhotosUI

struct DraftPhoto: Identifiable {
    let id = UUID()
    let image: UIImage
    var offset: CGPoint = .zero
    var zoom: Double = 1
    var alt = ""
}

struct ComposeView: View {
    @Environment(AppModel.self) private var app
    @State private var picks: [PhotosPickerItem] = []
    @State private var photos: [DraftPhoto] = []
    @State private var shape: CropShape = .portrait
    @State private var caption = ""
    @State private var circleOnly = false
    @State private var asking = false
    @State private var friends: [User] = []
    @State private var tagged = Set<Int>()
    @State private var sharing = false
    @State private var current = 0
    @State private var loadingPicks = false

    private var left: Int { max(0, (app.me?.postsPerDay ?? 5) - (app.me?.postsToday ?? 0)) }
    private var canShare: Bool {
        if sharing || left == 0 { return false }
        if asking { return caption.trimmingCharacters(in: .whitespacesAndNewlines).count >= 3 }
        return !photos.isEmpty
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                if app.me?.downUntil != nil, let d = ISO.date(app.me?.downUntil), d > Date() {
                    EmptyState(title: "Your phone is down", message: "Posting opens again at \(Fmt.time(d)).")
                } else if left == 0 {
                    EmptyState(title: "That’s today’s posts.", message: "Up to \(app.me?.postsPerDay ?? 5) a day. Tomorrow’s are yours too.")
                } else {
                    VStack(spacing: 6) {
                        Text(asking ? "Ask your circle" : "Today’s post").font(.serif(30))
                        Text(asking ? "A question for the people you know, answered in comments. Photos optional." : "Up to \(app.me?.postsPerDay ?? 5) posts a day (\(app.me?.postsToday ?? 0) so far), up to 10 photos each. It arrives with the next delivery.")
                            .font(.subheadline).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
                    }
                    if photos.isEmpty { emptyPicker } else { editor }
                    if !asking && photos.isEmpty {
                        Button { withAnimation { asking = true; circleOnly = true } } label: {
                            VStack(alignment: .leading, spacing: 3) {
                                Text("Ask your circle").font(.body.weight(.semibold)).foregroundStyle(Theme.accent)
                                Text("A question, answered in comments. Photos optional.").font(.footnote).foregroundStyle(Theme.muted)
                            }.frame(maxWidth: .infinity, alignment: .leading).padding(16)
                            .background(Theme.accent.opacity(0.07), in: RoundedRectangle(cornerRadius: 18)).overlay(RoundedRectangle(cornerRadius: 18).strokeBorder(Theme.accent.opacity(0.3)))
                        }.buttonStyle(.plain)
                    }
                    if asking || !photos.isEmpty { details }
                }
            }
            .frame(maxWidth: 620).frame(maxWidth: .infinity)
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
        .paperBackground()
        .navigationTitle("New post").navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if asking || !photos.isEmpty {
                ToolbarItem(placement: .cancellationAction) { Button("Clear") { reset() } }
                ToolbarItem(placement: .confirmationAction) { Button(sharing ? "Sharing…" : "Share") { share() }.bold().disabled(!canShare) }
            }
        }
        .onChange(of: picks) { _, items in Task { await loadPicks(items) } }
        .task { friends = (try? await API.shared.friends()) ?? []; await app.refreshMe() }
    }

    var emptyPicker: some View {
        PhotosPicker(selection: $picks, maxSelectionCount: 10, matching: .images) {
            VStack(spacing: 10) {
                if loadingPicks { ProgressView() } else { Image(systemName: "plus.app").font(.system(size: 30)).foregroundStyle(Theme.accent) }
                Text(asking ? "Add a photo (optional)" : "Add photos").font(.headline).foregroundStyle(Theme.ink)
                Text("Up to 10 · you’ll crop them next").font(.footnote).foregroundStyle(Theme.muted)
            }
            .frame(maxWidth: .infinity).frame(height: asking ? 140 : 260)
            .background(Theme.line.opacity(0.35), in: RoundedRectangle(cornerRadius: 22))
            .overlay(RoundedRectangle(cornerRadius: 22).strokeBorder(Theme.muted.opacity(0.4), style: StrokeStyle(lineWidth: 1.2, dash: [5, 5])))
        }
        .accessibilityLabel("Add photos")
    }

    var editor: some View {
        VStack(spacing: 12) {
            TabView(selection: $current) {
                ForEach(Array(photos.enumerated()), id: \.element.id) { i, p in
                    CropPreview(photo: $photos[i], ratio: shape.ratio).tag(i)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: photos.count > 1 ? .always : .never))
            .aspectRatio(shape.ratio ?? 1, contentMode: .fit)
            .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
            Text("Drag to reposition, pinch to zoom").font(.caption).foregroundStyle(Theme.muted)
            Picker("Crop", selection: $shape) { ForEach(CropShape.allCases) { Text($0.rawValue).tag($0) } }.pickerStyle(.segmented)
            HStack {
                PhotosPicker(selection: $picks, maxSelectionCount: 10, matching: .images) { Label("Change photos", systemImage: "photo.on.rectangle") }.font(.subheadline)
                Spacer()
            }
            if photos.indices.contains(current) {
                TextField("Describe photo \(current + 1) for people who can’t see it (alt text)", text: $photos[current].alt, axis: .vertical)
                    .font(.subheadline).lineLimit(1...3).padding(12).card(14)
            }
        }
    }

    var details: some View {
        VStack(spacing: 14) {
            TextField(asking ? "What do you want to ask?" : "Write a caption…", text: $caption, axis: .vertical)
                .font(asking ? .serif(22) : .body).lineLimit(2...8).padding(14).card(16)
            if !asking {
                Picker("Who sees it", selection: $circleOnly) {
                    Text("Followers and circle").tag(false)
                    Text("Circle only").tag(true)
                }.pickerStyle(.segmented)
            } else {
                Text("Questions go to your circle only.").font(.footnote).foregroundStyle(Theme.muted).frame(maxWidth: .infinity, alignment: .leading)
            }
            if !friends.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    SectionLabel("With (from your circle)")
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(friends) { f in
                                let on = tagged.contains(f.id)
                                Button { if on { tagged.remove(f.id) } else { tagged.insert(f.id) }; Haptics.soft() } label: {
                                    HStack(spacing: 6) { Avatar(user: f, size: 22); Text(f.firstName).font(.subheadline) }
                                        .padding(.leading, 5).padding(.trailing, 12).padding(.vertical, 5)
                                        .background(on ? Theme.accent.opacity(0.15) : Theme.card, in: Capsule())
                                        .overlay(Capsule().strokeBorder(on ? Theme.accent : Theme.line))
                                }.buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
                            }
                        }
                    }
                    Text("Tags show only after they say yes.").font(.caption).foregroundStyle(Theme.muted)
                }
            }
            Button(sharing ? "Sharing…" : "Share") { share() }.buttonStyle(PrimaryButton()).disabled(!canShare).opacity(canShare ? 1 : 0.5)
        }
    }

    func loadPicks(_ items: [PhotosPickerItem]) async {
        guard !items.isEmpty else { return }
        loadingPicks = true
        var out: [DraftPhoto] = []
        for it in items {
            if let data = try? await it.loadTransferable(type: Data.self), let img = UIImage(data: data) { out.append(DraftPhoto(image: img)) }
        }
        photos = out; current = 0; loadingPicks = false
    }

    func reset() { photos = []; picks = []; caption = ""; asking = false; tagged = []; circleOnly = false; current = 0 }

    func share() {
        sharing = true
        let shape = self.shape
        Task {
            do {
                var ups: [NewPost.Photo] = []
                for p in photos {
                    guard let jpeg = Imaging.prepare(p.image, ratio: shape.ratio, zoom: p.zoom, offset: p.offset) else { continue }
                    let u = try await API.shared.upload(jpeg: jpeg)
                    ups.append(.init(uploadId: u.id, alt: p.alt))
                }
                _ = try await API.shared.createPost(NewPost(caption: caption, photos: ups, audience: circleOnly || asking ? "circle" : "followers", kind: asking ? "ask" : nil, tags: tagged.isEmpty ? nil : Array(tagged)))
                Haptics.success()
                app.show(asking ? "Asked. Answers come in comments." : "Shared. It arrives with the next delivery.")
                reset()
                await app.refreshMe()
                app.section = .home
            } catch { app.show(error.localizedDescription); Haptics.warn() }
            sharing = false
        }
    }
}

/// Shows the crop live: drag to move the photo inside the frame, pinch to zoom.
struct CropPreview: View {
    @Binding var photo: DraftPhoto
    let ratio: Double?
    @State private var start: CGPoint?
    @State private var startZoom: Double?

    var body: some View {
        GeometryReader { g in
            let px = photo.image.size
            let rect = Imaging.cropRect(size: px, ratio: ratio, zoom: photo.zoom, offset: photo.offset)
            let s = g.size.width / rect.width
            Image(uiImage: photo.image).resizable()
                .frame(width: px.width * s, height: px.height * s)
                .offset(x: -rect.minX * s, y: -rect.minY * s)
                .frame(width: g.size.width, height: g.size.height, alignment: .topLeading)
                .clipped()
                .contentShape(Rectangle())
                .gesture(DragGesture()
                    .onChanged { v in
                        let base = start ?? photo.offset
                        if start == nil { start = base }
                        let slackX = max((px.width - rect.width) / 2, 1) * s, slackY = max((px.height - rect.height) / 2, 1) * s
                        photo.offset = CGPoint(x: max(-1, min(1, base.x - v.translation.width / slackX)), y: max(-1, min(1, base.y - v.translation.height / slackY)))
                    }
                    .onEnded { _ in start = nil })
                .simultaneousGesture(MagnifyGesture()
                    .onChanged { v in let b = startZoom ?? photo.zoom; if startZoom == nil { startZoom = b }; photo.zoom = max(1, min(4, b * v.magnification)) }
                    .onEnded { _ in startZoom = nil })
        }
        .accessibilityLabel("Crop preview")
    }
}
