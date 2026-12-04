import SwiftUI

/// Social Studio: human-only post approvals, publishing with Bot handoff,
/// content queue CRUD, and Analytics / Custom Page panels.
struct SocialStudioView: View {
    @Environment(GrowthStore.self) private var growth
    var onLaunchPrompt: (String) -> Void
    var onAutoStartPrompt: ((String) -> Void)? = nil
    /// When presented as the top-level Studio tab, show quick links to Brand Kit & Credits.
    var embeddedInTab = false

    private enum Mode: String, CaseIterable, Identifiable {
        case posts, analytics
        var id: String { rawValue }
    }

    @State private var mode: Mode = .posts
    @State private var statusFilter: SocialPostStatus? = nil
    @State private var channelFilter: String? = nil
    @State private var selectedPost: SocialPost?
    @State private var showDraftPost = false
    @State private var showBrandKit = false
    @State private var showCredits = false
    @State private var pendingPrompt: String?
    @State private var pendingAutoStart = false
    @State private var feedbackBanner: String?

    var body: some View {
        VStack(spacing: 0) {
            studioHeader

            if let feedbackBanner {
                HStack(spacing: 8) {
                    LucideIcon("circle-check", size: 14)
                        .foregroundStyle(Theme.success)
                    Text(feedbackBanner)
                        .font(.caption)
                        .foregroundStyle(Theme.heading)
                    Spacer()
                    Button { self.feedbackBanner = nil } label: {
                        LucideIcon("x", size: 14).foregroundStyle(Theme.muted)
                    }
                    .buttonStyle(.plain)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                .background(Theme.surface)
            }

            if mode == .posts {
                postsBody
            } else {
                analyticsBody
            }
        }
        .background(Theme.canvas)
        .navigationTitle(embeddedInTab ? "" : "Social Studio")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if !embeddedInTab {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showDraftPost = true } label: {
                        LucideIcon("plus", size: 17)
                    }
                    .accessibilityLabel("Draft a post")
                }
            }
        }
        .task(id: growth.teamId) {
            await growth.loadPosts()
            if !growth.businessLoaded {
                await growth.loadBusinessContext()
            }
            if growth.overview == nil {
                await growth.loadOverview()
            }
            if mode == .analytics {
                await growth.loadDashboards()
            }
        }
        .onChange(of: mode) { _, next in
            if next == .analytics, growth.dashboards.isEmpty, !growth.loadingDashboards {
                Task { await growth.loadDashboards() }
            }
        }
        .sheet(item: $selectedPost, onDismiss: flushPendingPrompt) { post in
            SocialPostDetailSheet(
                post: latestPost(post),
                onLaunchPrompt: { prompt in
                    pendingPrompt = prompt
                    selectedPost = nil
                },
                onFeedback: { message in
                    showFeedback(message)
                }
            )
            .environment(growth)
        }
        .sheet(isPresented: $showDraftPost, onDismiss: flushPendingPrompt) {
            DraftPostWithBotSheet { idea, angle, platforms in
                pendingPrompt = GrowthPromptBuilder.draftPostPrompt(
                    idea: idea,
                    angle: angle,
                    platforms: platforms,
                    context: growth.businessContext
                )
                pendingAutoStart = true
                showDraftPost = false
            }
        }
        .sheet(isPresented: $showBrandKit, onDismiss: flushPendingPrompt) {
            NavigationStack {
                BrandKitView(
                    onLaunchPrompt: { prompt in
                        pendingPrompt = prompt
                        pendingAutoStart = false
                        showBrandKit = false
                    },
                    onAutoStartPrompt: { prompt in
                        pendingPrompt = prompt
                        pendingAutoStart = true
                        showBrandKit = false
                    }
                )
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button { showBrandKit = false } label: { LucideIcon("x") }
                            .accessibilityLabel("Close")
                    }
                }
            }
            .environment(growth)
        }
        .sheet(isPresented: $showCredits, onDismiss: flushPendingPrompt) {
            NavigationStack {
                GrowthOverviewView(
                    onLaunchPrompt: { prompt in
                        pendingPrompt = prompt
                        pendingAutoStart = false
                        showCredits = false
                    },
                    onAutoStartPrompt: { prompt in
                        pendingPrompt = prompt
                        pendingAutoStart = true
                        showCredits = false
                    }
                )
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button { showCredits = false } label: { LucideIcon("x") }
                            .accessibilityLabel("Close")
                    }
                }
            }
            .environment(growth)
        }
    }

    // MARK: - Header

    private var studioHeader: some View {
        VStack(spacing: 10) {
            if embeddedInTab {
                HStack(alignment: .center, spacing: 10) {
                    Text("Studio")
                        .font(.largeTitle.weight(.bold))
                        .foregroundStyle(Theme.heading)
                    Spacer()
                    Button { showBrandKit = true } label: {
                        HStack(spacing: 5) {
                            LucideIcon("sparkles", size: 14)
                            Text("Brand Kit").font(.caption.weight(.semibold))
                        }
                        .foregroundStyle(Theme.heading)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(Theme.surface, in: Capsule())
                    }
                    .buttonStyle(.plain)

                    Button { showCredits = true } label: {
                        LucideIcon("circle-dollar-sign", size: 16)
                            .foregroundStyle(Theme.heading)
                            .frame(width: 32, height: 32)
                            .background(Theme.surface, in: Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Growth credits")

                    Button { showDraftPost = true } label: {
                        LucideIcon("plus", size: 16)
                            .foregroundStyle(Theme.canvas)
                            .frame(width: 32, height: 32)
                            .background(Theme.heading, in: Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Draft a post")
                }
                .padding(.horizontal, 20)
                .padding(.top, 4)
            }

            Picker("Studio section", selection: $mode) {
                Text("Posts").tag(Mode.posts)
                Text("Analytics").tag(Mode.analytics)
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16)
            .padding(.top, embeddedInTab ? 0 : 8)
            .padding(.bottom, 8)
        }
    }

    // MARK: - Posts Tab

    private var postsBody: some View {
        let filtered = growth.filteredPosts(status: statusFilter, channel: channelFilter)
        return ScrollView {
            LazyVStack(spacing: 12) {
                if !growth.businessConfigured, !growth.loadingBusiness {
                    setupBrandPromptCard
                }

                statusFilterStrip

                if !growth.availableChannels.isEmpty {
                    channelFilterStrip
                }

                if let error = growth.postsError {
                    Text(error)
                        .font(.caption)
                        .foregroundStyle(.red)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(12)
                        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
                }

                if growth.loadingPosts && growth.posts.isEmpty {
                    ProgressView()
                        .padding(.top, 40)
                } else if filtered.isEmpty {
                    emptyPostsState
                } else {
                    ForEach(filtered) { post in
                        SocialPostCard(
                            post: post,
                            busy: growth.busyPostIds.contains(post.id),
                            onTap: { selectedPost = post },
                            onQuickApprove: { quickApprove(post) },
                            onQuickPublish: { quickPublish(post) }
                        )
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .refreshable {
            await growth.loadPosts()
        }
    }

    private var setupBrandPromptCard: some View {
        HStack(spacing: 12) {
            LucideIcon("zap", size: 18)
                .foregroundStyle(Theme.heading)
                .frame(width: 36, height: 36)
                .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 10))
            VStack(alignment: .leading, spacing: 2) {
                Text("Set up your Brand Kit")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Theme.heading)
                Text("Paste 1 URL so Bots draft on-brand posts.")
                    .font(.caption)
                    .foregroundStyle(Theme.muted)
            }
            Spacer()
            Button("Set up") { showBrandKit = true }
                .font(.caption.weight(.semibold))
                .buttonStyle(DesignPrimaryButtonStyle(minimumHeight: 32))
        }
        .padding(14)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14))
    }

    private var statusFilterStrip: some View {
        let items: [(SocialPostStatus?, LocalizedStringKey, Int)] = [
            (nil, "All", growth.postsSummary?.totalPosts ?? growth.posts.count),
            (.pendingApproval, "Needs sign-off", growth.pendingApprovalCount),
            (.scheduled, "Scheduled", growth.postsSummary?.scheduled ?? growth.posts.filter { $0.status == .scheduled }.count),
            (.draft, "Draft", growth.postsSummary?.draft ?? growth.posts.filter { $0.status == .draft }.count),
            (.published, "Published", growth.postsSummary?.published ?? growth.posts.filter { $0.status == .published }.count),
            (.failed, "Failed", growth.postsSummary?.failed ?? growth.posts.filter { $0.status == .failed }.count),
        ]
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, entry in
                    let active = statusFilter == entry.0
                    Button { statusFilter = entry.0 } label: {
                        HStack(spacing: 5) {
                            Text(entry.1)
                            if entry.2 > 0 {
                                Text("\(entry.2)")
                                    .font(.caption2.weight(.semibold).monospacedDigit())
                                    .padding(.horizontal, 5)
                                    .padding(.vertical, 1)
                                    .background((active ? Theme.canvas : Theme.muted).opacity(0.2), in: Capsule())
                            }
                        }
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(active ? Theme.canvas : Theme.heading)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 7)
                        .background(active ? Theme.heading : Theme.surface, in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private var channelFilterStrip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                channelChip(label: String(localized: "All channels"), value: nil)
                ForEach(growth.availableChannels, id: \.self) { slug in
                    channelChip(label: GrowthPromptBuilder.platformLabel(slug), value: slug)
                }
            }
        }
    }

    private func channelChip(label: String, value: String?) -> some View {
        let active = channelFilter == value
        return Button { channelFilter = value } label: {
            Text(label)
                .font(.caption2.weight(.medium))
                .foregroundStyle(active ? Theme.heading : Theme.muted)
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(active ? Theme.raised : Theme.sunken, in: Capsule())
                .overlay(
                    Capsule().stroke(active ? Theme.heading.opacity(0.35) : .clear, lineWidth: 1)
                )
        }
        .buttonStyle(.plain)
    }

    private var emptyPostsState: some View {
        VStack(spacing: 12) {
            LucideIcon("panels-top-left", size: 28)
                .foregroundStyle(Theme.muted)
            Text(statusFilter == nil ? "No social posts yet" : "No matching posts")
                .font(.headline)
                .foregroundStyle(Theme.heading)
            Text("Tell your Growth Bot what to create. It writes, designs, and queues drafts here for your sign-off.")
                .font(.callout)
                .foregroundStyle(Theme.muted)
                .multilineTextAlignment(.center)
            HStack(spacing: 10) {
                Button("Draft a post") { showDraftPost = true }
                    .buttonStyle(DesignPrimaryButtonStyle(minimumHeight: 40))
                Button("Launch Growth Bot") {
                    onLaunchPrompt(GrowthPromptBuilder.defaultGrowthBotMissionPrompt(context: growth.businessContext))
                }
                .buttonStyle(.bordered)
                .controlSize(.regular)
            }
        }
        .padding(.vertical, 36)
        .padding(.horizontal, 20)
        .frame(maxWidth: .infinity)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16))
    }

    // MARK: - Analytics / Custom Pages Tab

    private var analyticsBody: some View {
        ScrollView {
            LazyVStack(spacing: 12) {
                if let error = growth.dashboardsError {
                    Text(error)
                        .font(.caption)
                        .foregroundStyle(.red)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(12)
                        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
                }

                if growth.loadingDashboards && growth.dashboards.isEmpty {
                    ProgressView().padding(.top, 40)
                } else if growth.dashboards.isEmpty {
                    emptyAnalyticsState
                } else {
                    if growth.dashboards.count > 1 {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) {
                                ForEach(growth.dashboards) { board in
                                    let selected = growth.selectedDashboardId == board.id
                                    Button {
                                        Task { await growth.selectDashboard(board.id) }
                                    } label: {
                                        Text(board.name)
                                            .font(.caption.weight(.semibold))
                                            .foregroundStyle(selected ? Theme.canvas : Theme.heading)
                                            .padding(.horizontal, 12)
                                            .padding(.vertical, 7)
                                            .background(selected ? Theme.heading : Theme.surface, in: Capsule())
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                    }

                    if let detail = growth.selectedDashboardDetail {
                        if detail.panels.isEmpty {
                            Text("This page has no panels yet.")
                                .font(.callout)
                                .foregroundStyle(Theme.muted)
                                .padding(24)
                        } else {
                            ForEach(detail.panels) { panel in
                                DashboardPanelCard(
                                    panel: panel,
                                    canEdit: detail.canEdit == true,
                                    deleting: growth.deletingPanelIds.contains(panel.id),
                                    onLaunchPrompt: onLaunchPrompt,
                                    onDelete: {
                                        Task {
                                            if await growth.deletePanel(dashboardId: detail.dashboard.id, panelId: panel.id) {
                                                showFeedback(String(localized: "Removed panel."))
                                            }
                                        }
                                    }
                                )
                            }
                        }
                    } else {
                        ProgressView().padding(.top, 24)
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .refreshable {
            await growth.loadDashboards()
        }
    }

    private var emptyAnalyticsState: some View {
        VStack(spacing: 12) {
            LucideIcon("sparkles", size: 28)
                .foregroundStyle(Theme.muted)
            Text("No Social Command Center yet")
                .font(.headline)
                .foregroundStyle(Theme.heading)
            Text("Create a Social Command Center to track KPI briefs, top posts, outlier hooks, and connected channels.")
                .font(.callout)
                .foregroundStyle(Theme.muted)
                .multilineTextAlignment(.center)
            Button {
                Task { await growth.ensureSocialCommandCenter() }
            } label: {
                HStack(spacing: 6) {
                    if growth.creatingSocialDashboard {
                        ProgressView().controlSize(.small)
                    }
                    Text(growth.creatingSocialDashboard ? "Creating…" : "Create Social Command Center")
                }
            }
            .buttonStyle(DesignPrimaryButtonStyle(minimumHeight: 42))
            .disabled(growth.creatingSocialDashboard)
        }
        .padding(.vertical, 36)
        .padding(.horizontal, 20)
        .frame(maxWidth: .infinity)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16))
    }

    // MARK: - Helpers

    private func latestPost(_ fallback: SocialPost) -> SocialPost {
        growth.posts.first(where: { $0.id == fallback.id }) ?? fallback
    }

    private func flushPendingPrompt() {
        guard let prompt = pendingPrompt else { return }
        let autoStart = pendingAutoStart
        pendingPrompt = nil
        pendingAutoStart = false
        if autoStart, let onAutoStartPrompt {
            onAutoStartPrompt(prompt)
        } else {
            onLaunchPrompt(prompt)
        }
    }

    private func quickApprove(_ post: SocialPost) {
        let slot = post.scheduledDate ?? Date().addingTimeInterval(3600)
        Task {
            let outcome = await growth.approvePost(post, scheduledAt: slot, publishNow: false)
            switch outcome {
            case .succeeded:
                showFeedback(String(localized: "Approved and scheduled."))
            case .handOffToBot(let prompt):
                onLaunchPrompt(prompt)
            case .failed:
                break
            }
        }
    }

    private func quickPublish(_ post: SocialPost) {
        Task {
            let outcome = await growth.publishPost(post)
            switch outcome {
            case .succeeded(let updated, let published):
                if published == true || updated.status == .published {
                    showFeedback(String(localized: "Published \"\(updated.title)\"."))
                } else if let err = updated.lastError?.trimmedNilIfEmpty {
                    growth.postsError = err
                }
            case .handOffToBot(let prompt):
                onLaunchPrompt(prompt)
            case .failed:
                break
            }
        }
    }

    private func showFeedback(_ message: String) {
        feedbackBanner = message
        Task {
            try? await Task.sleep(for: .seconds(3.5))
            if feedbackBanner == message { feedbackBanner = nil }
        }
    }
}

// MARK: - Post Card

private struct SocialPostCard: View {
    let post: SocialPost
    let busy: Bool
    let onTap: () -> Void
    let onQuickApprove: () -> Void
    let onQuickPublish: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Button(action: onTap) {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 6) {
                        Text(GrowthPromptBuilder.platformLabel(post.channel))
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(Theme.heading)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background(Theme.sunken, in: Capsule())

                        if !post.format.isEmpty {
                            Text(post.format.capitalized)
                                .font(.caption2)
                                .foregroundStyle(Theme.muted)
                        }

                        if let ratio = post.aspectRatio {
                            Text(ratio)
                                .font(.caption2.monospacedDigit())
                                .foregroundStyle(Theme.muted)
                        }

                        Spacer()

                        SocialStatusBadge(status: post.status)
                    }

                    HStack(alignment: .top, spacing: 12) {
                        if let mediaURL = post.primaryMediaURL {
                            AsyncImage(url: mediaURL) { phase in
                                switch phase {
                                case .success(let image):
                                    image.resizable().scaledToFill()
                                default:
                                    Theme.sunken
                                }
                            }
                            .frame(width: 56, height: 56)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                        }

                        VStack(alignment: .leading, spacing: 4) {
                            Text(post.title)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(Theme.heading)
                                .multilineTextAlignment(.leading)
                                .lineLimit(2)

                            if let caption = post.body?.trimmedNilIfEmpty {
                                Text(caption)
                                    .font(.caption)
                                    .foregroundStyle(Theme.body)
                                    .multilineTextAlignment(.leading)
                                    .lineLimit(2)
                            }
                        }
                    }

                    HStack(spacing: 10) {
                        if let date = post.publishedDate {
                            Label(date.formatted(date: .abbreviated, time: .shortened), systemImage: "checkmark.circle")
                                .font(.caption2)
                                .foregroundStyle(Theme.success)
                        } else if let date = post.scheduledDate {
                            Label(date.formatted(date: .abbreviated, time: .shortened), systemImage: "clock")
                                .font(.caption2)
                                .foregroundStyle(Theme.muted)
                        }
                        if post.approvedByUserId != nil {
                            Label("Human approved", systemImage: "person.badge.shield.checkmark")
                                .font(.caption2)
                                .foregroundStyle(Theme.success)
                        }
                        Spacer()
                    }

                    if let note = post.reviewNote?.trimmedNilIfEmpty {
                        Text("Review note: \(note)")
                            .font(.caption2)
                            .foregroundStyle(Theme.attention)
                            .lineLimit(2)
                    }

                    if let err = post.lastError?.trimmedNilIfEmpty {
                        Text(err)
                            .font(.caption2)
                            .foregroundStyle(.red)
                            .lineLimit(2)
                    }
                }
            }
            .buttonStyle(.plain)

            if post.status == .pendingApproval || post.status == .scheduled || post.status == .failed {
                HStack(spacing: 8) {
                    if post.status == .pendingApproval {
                        Button(action: onQuickApprove) {
                            HStack(spacing: 5) {
                                if busy { ProgressView().controlSize(.mini) }
                                else { LucideIcon("check", size: 13) }
                                Text("Approve & schedule")
                                    .font(.caption.weight(.semibold))
                            }
                            .frame(maxWidth: .infinity)
                            .frame(height: 34)
                        }
                        .buttonStyle(DesignPrimaryButtonStyle(minimumHeight: 34))
                        .disabled(busy)
                    }

                    if post.status.canPublishNow {
                        Button(action: onQuickPublish) {
                            HStack(spacing: 5) {
                                if busy { ProgressView().controlSize(.mini) }
                                else { LucideIcon("arrow-up-right", size: 13) }
                                Text(post.status == .failed ? "Retry publish" : "Publish now")
                                    .font(.caption.weight(.semibold))
                            }
                            .frame(maxWidth: .infinity)
                            .frame(height: 34)
                        }
                        .buttonStyle(.bordered)
                        .disabled(busy)
                    }
                }
            }
        }
        .padding(14)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14))
    }
}

private struct SocialStatusBadge: View {
    let status: SocialPostStatus

    var body: some View {
        Text(label)
            .font(.caption2.weight(.semibold))
            .foregroundStyle(tint)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(tint.opacity(0.14), in: Capsule())
    }

    private var label: LocalizedStringKey {
        switch status {
        case .draft: "Draft"
        case .pendingApproval: "Needs sign-off"
        case .scheduled: "Scheduled"
        case .publishing: "Publishing"
        case .published: "Published"
        case .failed: "Failed"
        }
    }

    private var tint: Color {
        switch status {
        case .draft: Theme.muted
        case .pendingApproval: Theme.attention
        case .scheduled: Theme.link
        case .publishing: Theme.link
        case .published: Theme.success
        case .failed: .red
        }
    }
}

// MARK: - Post Detail & Human-Only Approvals Sheet

private struct SocialPostDetailSheet: View {
    @Environment(GrowthStore.self) private var growth
    @Environment(\.dismiss) private var dismiss

    let post: SocialPost
    let onLaunchPrompt: (String) -> Void
    let onFeedback: (String) -> Void

    @State private var scheduleDate: Date
    @State private var showRejectSheet = false
    @State private var rejectNote = ""
    @State private var showEditor = false
    @State private var confirmDelete = false
    @State private var actionError: String?

    init(post: SocialPost, onLaunchPrompt: @escaping (String) -> Void, onFeedback: @escaping (String) -> Void) {
        self.post = post
        self.onLaunchPrompt = onLaunchPrompt
        self.onFeedback = onFeedback
        _scheduleDate = State(initialValue: post.scheduledDate ?? Date().addingTimeInterval(3600))
    }

    private var busy: Bool { growth.busyPostIds.contains(post.id) }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Text("\(GrowthPromptBuilder.platformLabel(post.channel)) · \(post.format.capitalized)")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(Theme.muted)
                            Spacer()
                            SocialStatusBadge(status: post.status)
                        }

                        Text(post.title)
                            .font(.headline)
                            .foregroundStyle(Theme.heading)

                        if let mediaURL = post.primaryMediaURL {
                            AsyncImage(url: mediaURL) { phase in
                                switch phase {
                                case .success(let image):
                                    image.resizable().scaledToFit()
                                default:
                                    RoundedRectangle(cornerRadius: 10).fill(Theme.sunken).frame(height: 140)
                                }
                            }
                            .frame(maxWidth: .infinity, maxHeight: 220)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                        }

                        if let caption = post.body?.trimmedNilIfEmpty {
                            Text(caption)
                                .font(.body)
                                .foregroundStyle(Theme.body)
                                .textSelection(.enabled)
                        }

                        if !post.tags.isEmpty {
                            Text(post.tags.map { "#\($0)" }.joined(separator: " "))
                                .font(.caption)
                                .foregroundStyle(Theme.link)
                        }

                        if let liveURL = post.liveURL {
                            Link(destination: liveURL) {
                                Label("View live post", systemImage: "arrow.up.right.square")
                                    .font(.subheadline.weight(.medium))
                            }
                        }
                    }
                    .padding(.vertical, 4)
                }
                .listRowBackground(Theme.surface)

                if let metrics = post.metrics, metrics.hasAnyValue {
                    Section("Performance") {
                        HStack(spacing: 12) {
                            if let v = metrics.views { metricPill("Views", v) }
                            if let v = metrics.likes { metricPill("Likes", v) }
                            if let v = metrics.saves { metricPill("Saves", v) }
                            if let v = metrics.comments { metricPill("Comments", v) }
                            if let v = metrics.shares { metricPill("Shares", v) }
                        }
                    }
                    .listRowBackground(Theme.surface)
                }

                if post.status.canApprove || post.status.canPublishNow || post.status.canReject {
                    Section {
                        if post.status.canApprove {
                            DatePicker("Schedule time", selection: $scheduleDate, displayedComponents: [.date, .hourAndMinute])

                            Button {
                                approve()
                            } label: {
                                HStack {
                                    if busy { ProgressView().controlSize(.small) }
                                    else { LucideIcon("shield-check", size: 16) }
                                    Text("Approve & schedule")
                                        .fontWeight(.semibold)
                                }
                                .frame(maxWidth: .infinity)
                            }
                            .buttonStyle(DesignPrimaryButtonStyle(minimumHeight: 42))
                            .disabled(busy)
                        }

                        if post.status.canPublishNow {
                            Button {
                                publishNow()
                            } label: {
                                HStack {
                                    if busy { ProgressView().controlSize(.small) }
                                    else { LucideIcon("arrow-up-right", size: 16) }
                                    Text(post.status == .failed ? "Retry publish" : "Publish now")
                                        .fontWeight(.semibold)
                                }
                                .frame(maxWidth: .infinity)
                            }
                            .buttonStyle(.bordered)
                            .disabled(busy)
                        }

                        if post.status.canReject {
                            Button(role: .destructive) {
                                rejectNote = post.reviewNote ?? ""
                                showRejectSheet = true
                            } label: {
                                HStack {
                                    LucideIcon("x", size: 15)
                                    Text("Reject back to draft")
                                }
                                .frame(maxWidth: .infinity)
                            }
                            .disabled(busy)
                        }
                    } header: {
                        Text("Human sign-off")
                    } footer: {
                        Text("Only a signed-in human team member can approve, reject, or publish posts. If no publishing webhook is configured, Publish now hands off to a Bot chat.")
                    }
                    .listRowBackground(Theme.surface)
                }

                Section("Actions") {
                    Button {
                        onLaunchPrompt(GrowthPromptBuilder.revisePrompt(post: post))
                    } label: {
                        Label { Text("Revise with Bot") } icon: { LucideIcon("sparkles") }
                    }

                    if post.status.canEdit {
                        Button {
                            showEditor = true
                        } label: {
                            Label { Text("Edit post") } icon: { LucideIcon("pencil") }
                        }
                    }

                    Button(role: .destructive) {
                        confirmDelete = true
                    } label: {
                        Label { Text("Delete post") } icon: { LucideIcon("trash-2") }
                    }
                    .disabled(busy)
                }
                .listRowBackground(Theme.surface)

                if let note = post.reviewNote?.trimmedNilIfEmpty {
                    Section("Review note") {
                        Text(note).font(.callout).foregroundStyle(Theme.attention)
                    }
                    .listRowBackground(Theme.surface)
                }

                if let err = actionError ?? post.lastError?.trimmedNilIfEmpty {
                    Section("Error") {
                        Text(err).font(.callout).foregroundStyle(.red)
                    }
                    .listRowBackground(Theme.surface)
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .navigationTitle("Post details")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { LucideIcon("x") }
                        .accessibilityLabel("Close")
                }
            }
            .sheet(isPresented: $showEditor) {
                SocialPostEditorSheet(existing: post) { _ in
                    onFeedback(String(localized: "Updated post."))
                }
                .environment(growth)
            }
            .sheet(isPresented: $showRejectSheet) {
                NavigationStack {
                    Form {
                        Section {
                            TextField("What should change? (optional)", text: $rejectNote, axis: .vertical)
                                .lineLimit(3...6)
                        } header: {
                            Text("Review note")
                        } footer: {
                            Text("The post returns to Draft and any prior approval is cleared.")
                        }
                    }
                    .navigationTitle("Reject post")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { showRejectSheet = false } }
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Reject", role: .destructive) {
                                showRejectSheet = false
                                reject()
                            }
                        }
                    }
                }
                .presentationDetents([.medium])
            }
            .confirmationDialog("Delete this post?", isPresented: $confirmDelete, titleVisibility: .visible) {
                Button("Delete post", role: .destructive) {
                    Task {
                        if await growth.deletePost(post) {
                            onFeedback(String(localized: "Deleted post."))
                            dismiss()
                        }
                    }
                }
                Button("Cancel", role: .cancel) {}
            }
        }
    }

    private func metricPill(_ label: LocalizedStringKey, _ value: Int) -> some View {
        VStack(spacing: 2) {
            Text(value, format: .number.notation(.compactName))
                .font(.subheadline.weight(.semibold).monospacedDigit())
                .foregroundStyle(Theme.heading)
            Text(label)
                .font(.caption2)
                .foregroundStyle(Theme.muted)
        }
        .frame(maxWidth: .infinity)
    }

    private func approve() {
        actionError = nil
        Task {
            let outcome = await growth.approvePost(post, scheduledAt: scheduleDate, publishNow: false)
            switch outcome {
            case .succeeded:
                onFeedback(String(localized: "Approved and scheduled."))
                dismiss()
            case .handOffToBot(let prompt):
                onLaunchPrompt(prompt)
            case .failed(let message):
                actionError = message
            }
        }
    }

    private func reject() {
        actionError = nil
        Task {
            let outcome = await growth.rejectPost(post, reviewNote: rejectNote)
            switch outcome {
            case .succeeded:
                onFeedback(String(localized: "Returned post to draft."))
                dismiss()
            case .handOffToBot(let prompt):
                onLaunchPrompt(prompt)
            case .failed(let message):
                actionError = message
            }
        }
    }

    private func publishNow() {
        actionError = nil
        Task {
            let outcome = await growth.publishPost(post)
            switch outcome {
            case .succeeded(let updated, let published):
                if published == true || updated.status == .published {
                    onFeedback(String(localized: "Published \"\(updated.title)\"."))
                    dismiss()
                } else {
                    actionError = updated.lastError ?? String(localized: "The channel could not publish this post right now.")
                }
            case .handOffToBot(let prompt):
                onLaunchPrompt(prompt)
            case .failed(let message):
                actionError = message
            }
        }
    }
}

// MARK: - Edit Post Sheet

/// Edits a post a Bot already drafted. New posts start from `DraftPostWithBotSheet`, never a blank form.
private struct SocialPostEditorSheet: View {
    @Environment(GrowthStore.self) private var growth
    @Environment(\.dismiss) private var dismiss

    let existing: SocialPost
    let onSaved: (SocialPost) -> Void

    @State private var draft: SocialPostDraft
    @State private var saving = false
    @State private var errorMessage: String?

    init(existing: SocialPost, onSaved: @escaping (SocialPost) -> Void) {
        self.existing = existing
        self.onSaved = onSaved
        _draft = State(initialValue: SocialPostDraft(post: existing))
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Placement") {
                    Picker("Channel", selection: $draft.channel) {
                        ForEach(GrowthPromptBuilder.knownChannels, id: \.self) { slug in
                            Text(GrowthPromptBuilder.platformLabel(slug)).tag(slug)
                        }
                    }
                    Picker("Format", selection: $draft.format) {
                        ForEach(GrowthPromptBuilder.knownFormats, id: \.self) { fmt in
                            Text(fmt.capitalized).tag(fmt)
                        }
                    }
                    Picker("Aspect ratio", selection: $draft.aspectRatio) {
                        Text("Auto").tag("")
                        Text("9:16").tag("9:16")
                        Text("4:5").tag("4:5")
                        Text("16:9").tag("16:9")
                        Text("1:1").tag("1:1")
                    }
                }

                Section("Content") {
                    TextField("Hook or title", text: $draft.title)
                    TextField("Caption / body", text: $draft.body, axis: .vertical)
                        .lineLimit(4...10)
                    TextField("Media URL (https://…)", text: $draft.mediaUrl)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                    TextField("Tags (comma-separated)", text: $draft.tagsText)
                        .textInputAutocapitalization(.never)
                }

                Section("Schedule & queue") {
                    if existing.status == .draft || existing.status == .pendingApproval {
                        Toggle("Submit for human sign-off", isOn: $draft.submitForApproval)
                    }
                    Toggle("Target publish time", isOn: $draft.hasSchedule)
                    if draft.hasSchedule {
                        DatePicker("Scheduled for", selection: $draft.scheduledAt, displayedComponents: [.date, .hourAndMinute])
                    }
                }

                if let errorMessage {
                    Section {
                        Text(errorMessage).foregroundStyle(.red)
                    }
                }
            }
            .navigationTitle("Edit post")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(saving ? "Saving…" : "Save") { save() }
                        .disabled(!draft.canSubmit || saving)
                }
            }
        }
    }

    private func save() {
        saving = true
        errorMessage = nil
        Task {
            let saved = await growth.updatePost(existing, draft: draft)
            saving = false
            if let saved {
                onSaved(saved)
                dismiss()
            } else {
                errorMessage = growth.postsError ?? String(localized: "Couldn't save post.")
            }
        }
    }
}

// MARK: - Draft With Bot Sheet

/// Starts a new post the Bot way: say what to make, and a Growth Bot writes, designs and queues it.
private struct DraftPostWithBotSheet: View {
    @Environment(\.dismiss) private var dismiss
    /// The idea, the chosen angle and the picked channels (none lets the Bot choose).
    let onDraft: (String, String?, [String]) -> Void

    @State private var idea = ""
    @State private var angle: Angle?
    @State private var platforms: Set<String> = []
    @FocusState private var ideaFocused: Bool

    private static let platformChoices = ["x", "linkedin", "instagram", "tiktok"]

    /// The raw value is the angle as the Bot reads it; `label` is what people see.
    private enum Angle: String, CaseIterable, Identifiable {
        case productUpdate = "Product update"
        case customerStory = "Customer story"
        case hotTake = "Hot take"
        case behindTheScenes = "Behind the scenes"

        var id: Self { self }

        var label: LocalizedStringKey {
            switch self {
            case .productUpdate: "Product update"
            case .customerStory: "Customer story"
            case .hotTake: "Hot take"
            case .behindTheScenes: "Behind the scenes"
            }
        }
    }

    private var canDraft: Bool {
        angle != nil || idea.trimmedNilIfEmpty != nil
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    Text("What should your Growth Bot create?")
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(Theme.heading)

                    TextField("Announce our new Pro plan on X and LinkedIn with a punchy hook", text: $idea, axis: .vertical)
                        .lineLimit(3...6)
                        .focused($ideaFocused)
                        .padding(12)
                        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))

                    chipRow {
                        ForEach(Angle.allCases) { option in
                            chip(Text(option.label), active: angle == option) {
                                angle = angle == option ? nil : option
                            }
                        }
                    }

                    chipRow {
                        chip(Text("Auto (Bot picks)"), active: platforms.isEmpty) { platforms = [] }
                        ForEach(Self.platformChoices, id: \.self) { slug in
                            chip(Text(GrowthPromptBuilder.platformLabel(slug)), active: platforms.contains(slug)) {
                                if platforms.remove(slug) == nil { platforms.insert(slug) }
                            }
                        }
                    }

                    Text("Your Growth Bot uses your Brand Kit, writes the hook and caption, adds visuals, picks the best time, and queues the draft here for your sign-off.")
                        .font(.caption)
                        .foregroundStyle(Theme.muted)
                }
                .padding(20)
            }
            .background(Theme.canvas)
            .safeAreaInset(edge: .bottom) {
                Button {
                    onDraft(idea, angle?.rawValue, Self.platformChoices.filter(platforms.contains))
                } label: {
                    HStack(spacing: 6) {
                        LucideIcon("sparkles", size: 15)
                        Text("Draft with Bot")
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(DesignPrimaryButtonStyle())
                .disabled(!canDraft)
                .padding(.horizontal, 20)
                .padding(.bottom, 12)
                .background(Theme.canvas)
            }
            .navigationTitle("Draft with Bot")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { LucideIcon("x") }
                        .accessibilityLabel("Close")
                }
            }
            .onAppear { ideaFocused = true }
        }
        .presentationDetents([.height(560), .large])
    }

    private func chipRow(@ViewBuilder content: () -> some View) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) { content() }
        }
    }

    private func chip(_ label: Text, active: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            label
                .font(.caption.weight(.semibold))
                .foregroundStyle(active ? Theme.canvas : Theme.heading)
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .background(active ? Theme.heading : Theme.surface, in: Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(active ? .isSelected : [])
    }
}

// MARK: - Analytics / Custom Page Panel Renderer

private struct DashboardPanelCard: View {
    let panel: DashboardPanel
    let canEdit: Bool
    let deleting: Bool
    let onLaunchPrompt: (String) -> Void
    let onDelete: () -> Void
    @State private var confirmDelete = false

    var body: some View {
        let snapshot = panel.displaySnapshot
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(panel.title)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Theme.heading)
                Spacer()
                if let status = panel.currentSnapshot?.status, status != "complete" {
                    Text(status.capitalized)
                        .font(.caption2)
                        .foregroundStyle(Theme.muted)
                }
                if canEdit {
                    Button {
                        confirmDelete = true
                    } label: {
                        if deleting {
                            ProgressView().controlSize(.mini)
                        } else {
                            LucideIcon("trash-2", size: 14)
                                .foregroundStyle(Theme.muted)
                        }
                    }
                    .buttonStyle(.plain)
                    .disabled(deleting)
                    .accessibilityLabel("Remove panel")
                }
            }
            .confirmationDialog("Remove \"\(panel.title)\"?", isPresented: $confirmDelete, titleVisibility: .visible) {
                Button("Remove panel", role: .destructive) { onDelete() }
                Button("Cancel", role: .cancel) {}
            }

            if let output = snapshot?.output {
                outputView(output)
            } else if let err = panel.currentSnapshot?.error?.message.trimmedNilIfEmpty {
                Text(err).font(.caption).foregroundStyle(.red)
            } else {
                Text("No snapshot data yet.")
                    .font(.caption)
                    .foregroundStyle(Theme.muted)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14))
    }

    @ViewBuilder
    private func outputView(_ output: DashboardPanelOutput) -> some View {
        switch output {
        case .brief(let brief):
            if let headline = brief.headline?.trimmedNilIfEmpty {
                Text(headline)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Theme.heading)
            }
            if let highlights = brief.highlights, !highlights.isEmpty {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 100), spacing: 8)], spacing: 8) {
                    ForEach(highlights) { h in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(h.label)
                                .font(.caption2)
                                .foregroundStyle(Theme.muted)
                                .lineLimit(1)
                            Text(h.value)
                                .font(.subheadline.weight(.bold).monospacedDigit())
                                .foregroundStyle(briefToneColor(h.tone))
                                .lineLimit(1)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(8)
                        .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 8))
                    }
                }
            }
            if let body = brief.bodyMarkdown.trimmedNilIfEmpty {
                Text(body)
                    .font(.caption)
                    .foregroundStyle(Theme.body)
                    .lineLimit(6)
            }

        case .feed(let feed):
            if feed.items.isEmpty {
                Text("No items yet.").font(.caption).foregroundStyle(Theme.muted)
            } else {
                VStack(spacing: 8) {
                    ForEach(feed.items.prefix(6)) { item in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack(spacing: 6) {
                                if let ch = item.channel {
                                    Text(GrowthPromptBuilder.platformLabel(ch))
                                        .font(.caption2.weight(.semibold))
                                        .foregroundStyle(Theme.muted)
                                }
                                if let mult = item.outlierMultiplier {
                                    Text("\(String(format: "%.1f", mult))x")
                                        .font(.caption2.weight(.bold).monospacedDigit())
                                        .foregroundStyle(Theme.success)
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background(Theme.success.opacity(0.14), in: Capsule())
                                }
                                Spacer()
                            }
                            Text(item.title)
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(Theme.heading)
                                .lineLimit(2)
                            if let summary = item.summary?.trimmedNilIfEmpty {
                                Text(summary)
                                    .font(.caption2)
                                    .foregroundStyle(Theme.muted)
                                    .lineLimit(2)
                            }
                            HStack(spacing: 8) {
                                Button("Remix hook") {
                                    onLaunchPrompt(GrowthPromptBuilder.remixHookPrompt(item: item))
                                }
                                .font(.caption2.weight(.semibold))
                                .buttonStyle(.bordered)
                                .controlSize(.mini)

                                Button("Steal structure") {
                                    onLaunchPrompt(GrowthPromptBuilder.stealStructurePrompt(item: item))
                                }
                                .font(.caption2.weight(.semibold))
                                .buttonStyle(.bordered)
                                .controlSize(.mini)
                            }
                        }
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 10))
                    }
                }
            }

        case .statusList(let list):
            if list.items.isEmpty {
                Text("No channels reported yet.").font(.caption).foregroundStyle(Theme.muted)
            } else {
                VStack(spacing: 8) {
                    ForEach(list.items) { item in
                        HStack(spacing: 10) {
                            Circle()
                                .fill(statusColor(item.status))
                                .frame(width: 8, height: 8)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.label)
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(Theme.heading)
                                if let sub = item.sublabel?.trimmedNilIfEmpty {
                                    Text(sub).font(.caption2).foregroundStyle(Theme.muted)
                                }
                            }
                            Spacer()
                            if let val = item.value?.trimmedNilIfEmpty {
                                Text(val).font(.caption2.monospacedDigit()).foregroundStyle(Theme.muted)
                            }
                            if item.status == "error" || item.status == "warn" {
                                Button("Fix") {
                                    onLaunchPrompt(GrowthPromptBuilder.fixChannelPrompt(item: item))
                                }
                                .font(.caption2.weight(.semibold))
                                .buttonStyle(.bordered)
                                .controlSize(.mini)
                            }
                        }
                        .padding(.vertical, 2)
                    }
                }
            }

        case .scalar(let scalar):
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(formatScalar(scalar))
                    .font(.title2.weight(.bold).monospacedDigit())
                    .foregroundStyle(Theme.heading)
                if let delta = scalar.deltaPct {
                    Text("\(delta >= 0 ? "+" : "")\(String(format: "%.1f", delta))%")
                        .font(.caption.weight(.semibold).monospacedDigit())
                        .foregroundStyle(delta >= 0 ? Theme.success : .red)
                }
                Spacer()
            }
            if let sub = scalar.sublabel?.trimmedNilIfEmpty {
                Text(sub).font(.caption).foregroundStyle(Theme.muted)
            }

        case .table(let table):
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(table.rows.prefix(6).enumerated()), id: \.offset) { _, row in
                    HStack {
                        if let firstCol = table.columns.first {
                            Text(row[firstCol.key] ?? "—")
                                .font(.caption.weight(.medium))
                                .foregroundStyle(Theme.heading)
                                .lineLimit(1)
                        }
                        Spacer()
                        if table.columns.count > 1 {
                            let lastCol = table.columns[table.columns.count - 1]
                            Text(row[lastCol.key] ?? "—")
                                .font(.caption.monospacedDigit())
                                .foregroundStyle(Theme.muted)
                        }
                    }
                    .padding(.vertical, 2)
                }
            }

        case .chart(let chart):
            let maxVal = max(chart.points.map(\.primaryValue).max() ?? 1, 1)
            VStack(alignment: .leading, spacing: 6) {
                if let desc = chart.description?.trimmedNilIfEmpty {
                    Text(desc).font(.caption2).foregroundStyle(Theme.muted)
                }
                HStack(alignment: .bottom, spacing: 6) {
                    ForEach(chart.points.suffix(12)) { point in
                        VStack(spacing: 3) {
                            RoundedRectangle(cornerRadius: 3)
                                .fill(Theme.heading.opacity(0.8))
                                .frame(height: max(6, CGFloat(point.primaryValue / maxVal) * 64))
                            Text(point.label)
                                .font(.system(size: 9))
                                .foregroundStyle(Theme.muted)
                                .lineLimit(1)
                        }
                        .frame(maxWidth: .infinity)
                    }
                }
                .frame(height: 82, alignment: .bottom)
            }

        case .unknown(_, let title):
            Text(title.isEmpty ? "Panel updated." : title)
                .font(.caption)
                .foregroundStyle(Theme.muted)
        }
    }

    private func briefToneColor(_ tone: String?) -> Color {
        switch tone {
        case "positive": Theme.success
        case "warn": Theme.attention
        case "negative": .red
        default: Theme.heading
        }
    }

    private func statusColor(_ status: String) -> Color {
        switch status {
        case "ok": Theme.success
        case "warn": Theme.attention
        case "error": .red
        default: Theme.muted
        }
    }

    private func formatScalar(_ scalar: DashboardPanelOutput.ScalarOutput) -> String {
        switch scalar.unit {
        case "usd":
            return ModelRouterCredits.formatUSD(scalar.value)
        case "percent":
            return String(format: "%.1f%%", scalar.value)
        default:
            return scalar.value.rounded() == scalar.value
                ? Int(scalar.value).formatted(.number.notation(.compactName))
                : String(format: "%.1f", scalar.value)
        }
    }
}
