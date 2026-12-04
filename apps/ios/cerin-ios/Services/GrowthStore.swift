import Foundation
import Observation

/// Team-scoped state for Cerin Growth: Business Context & Brand Kit,
/// Social Studio posts & human-only approvals, Growth Credits Overview, and Analytics Pages.
@MainActor
@Observable
final class GrowthStore {
    let token: String
    private(set) var teamId: String?

    // MARK: - Business Context & Brand Kit
    private(set) var businessContext: BusinessContext?
    private(set) var businessConfigured = false
    private(set) var businessLoaded = false
    private(set) var loadingBusiness = false
    private(set) var savingBusiness = false
    private(set) var bootstrapping = false
    private(set) var extracting = false
    private(set) var lastBootstrapResult: BootstrapBusinessResult?
    var businessError: String?

    // MARK: - Growth Overview, Credits & Billing
    private(set) var overview: GrowthOverview?
    private(set) var loadingOverview = false
    var overviewError: String?
    private(set) var boxUsage: BoxUsageSummary?
    private(set) var billingSummary: BillingSubscriptionSummary?
    private(set) var loadingBilling = false
    private(set) var openingBilling = false
    var billingError: String?

    // MARK: - Social Studio
    private(set) var posts: [SocialPost] = []
    private(set) var postsSummary: SocialPostsSummary?
    private(set) var loadingPosts = false
    private(set) var busyPostIds: Set<String> = []
    var postsError: String?

    // MARK: - Custom Pages / Analytics
    private(set) var dashboards: [CerinDashboard] = []
    private(set) var selectedDashboardId: String?
    private(set) var selectedDashboardDetail: CerinDashboardDetail?
    private(set) var loadingDashboards = false
    private(set) var creatingSocialDashboard = false
    private(set) var deletingPanelIds: Set<String> = []
    var dashboardsError: String?

    init(token: String) {
        self.token = token
    }

    /// Number of posts currently waiting for human approval.
    var pendingApprovalCount: Int {
        if let summary = postsSummary { return summary.pendingApproval }
        return posts.filter { $0.status == .pendingApproval }.count
    }

    /// Unique channels represented in the current queue, sorted alphabetically.
    var availableChannels: [String] {
        Array(Set(posts.map { $0.channel.lowercased() })).sorted()
    }

    func filteredPosts(status: SocialPostStatus?, channel: String?) -> [SocialPost] {
        posts.filter { post in
            if let status, post.status != status { return false }
            if let channel, post.channel.lowercased() != channel.lowercased() { return false }
            return true
        }
    }

    /// Switches active workspace team, clearing stale state and in-flight flags so
    /// responses from the prior team never overwrite or disable controls on the new team.
    func select(teamId: String?) {
        guard teamId != self.teamId else { return }
        self.teamId = teamId
        businessContext = nil
        businessConfigured = false
        businessLoaded = false
        loadingBusiness = false
        savingBusiness = false
        bootstrapping = false
        extracting = false
        lastBootstrapResult = nil
        businessError = nil
        overview = nil
        loadingOverview = false
        overviewError = nil
        boxUsage = nil
        billingSummary = nil
        loadingBilling = false
        openingBilling = false
        billingError = nil
        posts = []
        postsSummary = nil
        loadingPosts = false
        busyPostIds = []
        postsError = nil
        dashboards = []
        selectedDashboardId = nil
        selectedDashboardDetail = nil
        loadingDashboards = false
        creatingSocialDashboard = false
        deletingPanelIds = []
        dashboardsError = nil
    }

    // MARK: - Loading

    func loadOverview() async {
        guard let teamId else { return }
        loadingOverview = true
        overviewError = nil
        defer { if self.teamId == teamId { loadingOverview = false } }
        do {
            let result = try await GrowthAPI.getGrowthOverview(token: token, teamId: teamId)
            guard self.teamId == teamId else { return }
            overview = result
        } catch {
            guard self.teamId == teamId else { return }
            // Fallback to model-router balance alone if overview route is unavailable on an older server.
            if let balance = try? await GrowthAPI.getModelRouterBalance(token: token, teamId: teamId),
               self.teamId == teamId {
                overview = GrowthOverview(
                    rails: .empty,
                    cloudComputerProvider: "none",
                    modelRouter: balance,
                    businessContext: GrowthBusinessStatus(
                        configured: businessConfigured,
                        companyName: businessContext?.companyName,
                        websiteUrl: businessContext?.websiteUrl
                    )
                )
            } else {
                overviewError = error.localizedDescription
            }
        }
    }

    func loadBusinessContext() async {
        guard let teamId else { return }
        loadingBusiness = true
        businessError = nil
        defer { if self.teamId == teamId { loadingBusiness = false } }
        do {
            let response = try await GrowthAPI.getBusinessContext(token: token, teamId: teamId)
            guard self.teamId == teamId else { return }
            businessConfigured = response.configured
            businessContext = response.context
            businessLoaded = true
        } catch {
            guard self.teamId == teamId else { return }
            businessError = error.localizedDescription
        }
    }

    @discardableResult
    func saveBusinessContext(_ draft: BusinessContext) async -> Bool {
        guard let teamId, businessLoaded else { return false }
        savingBusiness = true
        businessError = nil
        defer { if self.teamId == teamId { savingBusiness = false } }
        do {
            let input = draft.sanitizedInput()
            let response = try await GrowthAPI.patchBusinessContext(token: token, teamId: teamId, patch: input)
            guard self.teamId == teamId else { return false }
            businessConfigured = response.configured
            businessContext = response.context ?? draft
            syncOverviewBusinessStatus()
            return true
        } catch {
            guard self.teamId == teamId else { return false }
            businessError = error.localizedDescription
            return false
        }
    }

    func extractFromURL(_ url: String) async -> BusinessContext? {
        guard let teamId, let clean = url.trimmedNilIfEmpty else { return nil }
        extracting = true
        businessError = nil
        defer { if self.teamId == teamId { extracting = false } }
        do {
            let result = try await GrowthAPI.extractBusinessContext(token: token, teamId: teamId, url: clean)
            guard self.teamId == teamId else { return nil }
            return result.draft
        } catch {
            guard self.teamId == teamId else { return nil }
            businessError = error.localizedDescription
            return nil
        }
    }

    func bootstrap(url: String, channels: [String] = [], createSocialDashboard: Bool = true) async -> BootstrapBusinessResult? {
        guard let teamId, let clean = url.trimmedNilIfEmpty else { return nil }
        bootstrapping = true
        businessError = nil
        defer { if self.teamId == teamId { bootstrapping = false } }
        do {
            let result = try await GrowthAPI.bootstrapBusiness(
                token: token,
                teamId: teamId,
                url: clean,
                channels: channels,
                createSocialDashboard: createSocialDashboard
            )
            guard self.teamId == teamId else { return nil }
            lastBootstrapResult = result
            if let ctx = result.context {
                businessContext = ctx
                businessConfigured = true
                businessLoaded = true
            }
            overview = GrowthOverview(
                rails: result.growthRails,
                cloudComputerProvider: overview?.cloudComputerProvider ?? "none",
                modelRouter: result.credits,
                businessContext: GrowthBusinessStatus(
                    configured: true,
                    companyName: result.context?.companyName,
                    websiteUrl: result.context?.websiteUrl
                )
            )
            if let dashboard = result.dashboard, !dashboards.contains(where: { $0.id == dashboard.id }) {
                dashboards.insert(dashboard, at: 0)
                selectedDashboardId = dashboard.id
            }
            return result
        } catch {
            guard self.teamId == teamId else { return nil }
            businessError = error.localizedDescription
            return nil
        }
    }

    // MARK: - Social Studio Actions

    enum PostActionOutcome: Equatable {
        case succeeded(SocialPost, published: Bool?)
        case handOffToBot(prompt: String)
        case failed(String)
    }

    func loadPosts() async {
        guard let teamId else { return }
        loadingPosts = true
        postsError = nil
        defer { if self.teamId == teamId { loadingPosts = false } }
        do {
            let response = try await GrowthAPI.listSocialPosts(token: token, teamId: teamId)
            guard self.teamId == teamId else { return }
            posts = response.posts
            postsSummary = response.summary
        } catch {
            guard self.teamId == teamId else { return }
            postsError = error.localizedDescription
        }
    }

    @discardableResult
    func createPost(_ draft: SocialPostDraft) async -> SocialPost? {
        guard let teamId, draft.canSubmit else { return nil }
        postsError = nil
        do {
            let post = try await GrowthAPI.createSocialPost(token: token, teamId: teamId, payload: draft.createPayload())
            guard self.teamId == teamId else { return nil }
            upsertLocalPost(post)
            return post
        } catch {
            guard self.teamId == teamId else { return nil }
            postsError = error.localizedDescription
            return nil
        }
    }

    @discardableResult
    func updatePost(_ existing: SocialPost, draft: SocialPostDraft) async -> SocialPost? {
        guard let teamId, draft.canSubmit, !busyPostIds.contains(existing.id) else { return nil }
        busyPostIds.insert(existing.id)
        postsError = nil
        defer { busyPostIds.remove(existing.id) }
        do {
            let post = try await GrowthAPI.updateSocialPost(
                token: token,
                teamId: teamId,
                postId: existing.id,
                payload: draft.patchPayload(
                    preservingStatus: existing.status,
                    hadMediaUrl: existing.mediaUrl != nil,
                    hadScheduledAt: existing.scheduledAt != nil
                )
            )
            guard self.teamId == teamId else { return nil }
            upsertLocalPost(post)
            return post
        } catch {
            guard self.teamId == teamId else { return nil }
            postsError = error.localizedDescription
            return nil
        }
    }

    @discardableResult
    func deletePost(_ post: SocialPost) async -> Bool {
        guard let teamId, !busyPostIds.contains(post.id) else { return false }
        busyPostIds.insert(post.id)
        postsError = nil
        defer { busyPostIds.remove(post.id) }
        do {
            try await GrowthAPI.deleteSocialPost(token: token, teamId: teamId, postId: post.id)
            guard self.teamId == teamId else { return false }
            posts.removeAll { $0.id == post.id }
            recomputeSummary()
            return true
        } catch {
            guard self.teamId == teamId else { return false }
            postsError = error.localizedDescription
            return false
        }
    }

    func approvePost(_ post: SocialPost, scheduledAt: Date? = nil, publishNow: Bool = false) async -> PostActionOutcome {
        guard let teamId, !busyPostIds.contains(post.id) else { return .failed("") }
        busyPostIds.insert(post.id)
        postsError = nil
        defer { busyPostIds.remove(post.id) }
        do {
            let result = try await GrowthAPI.approveSocialPost(
                token: token,
                teamId: teamId,
                postId: post.id,
                scheduledAt: scheduledAt,
                publishNow: publishNow
            )
            guard self.teamId == teamId else { return .succeeded(result.post, published: result.published) }
            upsertLocalPost(result.post)
            return .succeeded(result.post, published: result.published)
        } catch {
            guard self.teamId == teamId else { return .failed(error.localizedDescription) }
            if GrowthAPI.shouldHandOffApproveToBot(error) {
                return .handOffToBot(prompt: GrowthPromptBuilder.approvePrompt(post: post, scheduledAt: scheduledAt))
            }
            postsError = error.localizedDescription
            return .failed(error.localizedDescription)
        }
    }

    func rejectPost(_ post: SocialPost, reviewNote: String? = nil) async -> PostActionOutcome {
        guard let teamId, !busyPostIds.contains(post.id) else { return .failed("") }
        busyPostIds.insert(post.id)
        postsError = nil
        defer { busyPostIds.remove(post.id) }
        do {
            let result = try await GrowthAPI.rejectSocialPost(
                token: token,
                teamId: teamId,
                postId: post.id,
                reviewNote: reviewNote
            )
            guard self.teamId == teamId else { return .succeeded(result.post, published: nil) }
            upsertLocalPost(result.post)
            return .succeeded(result.post, published: nil)
        } catch {
            guard self.teamId == teamId else { return .failed(error.localizedDescription) }
            postsError = error.localizedDescription
            return .failed(error.localizedDescription)
        }
    }

    /// Publishes an approved/scheduled/failed post via server webhook; hands off to Bot when
    /// no publisher webhook is configured (`social_publisher_not_configured` / 503 / 404 / `route_not_found`).
    func publishPost(_ post: SocialPost) async -> PostActionOutcome {
        guard let teamId, !busyPostIds.contains(post.id) else { return .failed("") }
        busyPostIds.insert(post.id)
        postsError = nil
        defer { busyPostIds.remove(post.id) }
        do {
            let result = try await GrowthAPI.publishSocialPost(token: token, teamId: teamId, postId: post.id)
            guard self.teamId == teamId else { return .succeeded(result.post, published: result.published) }
            upsertLocalPost(result.post)
            return .succeeded(result.post, published: result.published)
        } catch {
            guard self.teamId == teamId else { return .failed(error.localizedDescription) }
            if GrowthAPI.shouldHandOffPublishToBot(error) {
                return .handOffToBot(prompt: GrowthPromptBuilder.publishPrompt(post: post))
            }
            postsError = error.localizedDescription
            return .failed(error.localizedDescription)
        }
    }

    // MARK: - Dashboards / Analytics

    func loadDashboards() async {
        guard let teamId else { return }
        loadingDashboards = true
        dashboardsError = nil
        defer { if self.teamId == teamId { loadingDashboards = false } }
        do {
            let list = try await GrowthAPI.listDashboards(token: token, teamId: teamId)
            guard self.teamId == teamId else { return }
            dashboards = list
            let preferredId = selectedDashboardId
                ?? list.first(where: { $0.name.localizedCaseInsensitiveContains("social") })?.id
                ?? list.first?.id
            if let preferredId {
                await selectDashboard(preferredId)
            } else {
                selectedDashboardDetail = nil
            }
        } catch {
            guard self.teamId == teamId else { return }
            dashboardsError = error.localizedDescription
        }
    }

    func selectDashboard(_ dashboardId: String) async {
        guard let teamId else { return }
        selectedDashboardId = dashboardId
        dashboardsError = nil
        do {
            let detail = try await GrowthAPI.getDashboard(token: token, teamId: teamId, dashboardId: dashboardId)
            guard self.teamId == teamId, selectedDashboardId == dashboardId else { return }
            selectedDashboardDetail = detail
        } catch {
            guard self.teamId == teamId else { return }
            dashboardsError = error.localizedDescription
        }
    }

    func loadBilling() async {
        guard let teamId else { return }
        loadingBilling = true
        billingError = nil
        defer { if self.teamId == teamId { loadingBilling = false } }
        do {
            let usage = try await GrowthAPI.getBoxUsage(token: token, teamId: teamId)
            guard self.teamId == teamId else { return }
            boxUsage = usage
            if let billingUrl = usage.billingUrl?.trimmedNilIfEmpty {
                do {
                    let summary = try await GrowthAPI.getBillingSummary(token: token, billingUrl: billingUrl, teamId: teamId)
                    guard self.teamId == teamId else { return }
                    billingSummary = summary
                } catch GrowthAPI.BillingError.forbidden {
                    guard self.teamId == teamId else { return }
                    billingSummary = nil
                } catch {
                    guard self.teamId == teamId else { return }
                    billingError = error.localizedDescription
                }
            } else {
                billingSummary = nil
            }
        } catch {
            guard self.teamId == teamId else { return }
            billingError = error.localizedDescription
        }
    }

    func buyCredits(_ pack: CreditPackPlan) async -> URL? {
        guard let teamId, let billingUrl = boxUsage?.billingUrl?.trimmedNilIfEmpty, !openingBilling else { return nil }
        openingBilling = true
        billingError = nil
        defer { if self.teamId == teamId { openingBilling = false } }
        do {
            let url = try await GrowthAPI.createBillingCheckout(token: token, billingUrl: billingUrl, teamId: teamId, plan: pack.rawValue)
            guard self.teamId == teamId else { return nil }
            return url
        } catch {
            guard self.teamId == teamId else { return nil }
            billingError = error.localizedDescription
            return nil
        }
    }

    func openBoxPlanCheckout(vcpus: Int) async -> URL? {
        guard let teamId, let billingUrl = boxUsage?.billingUrl?.trimmedNilIfEmpty, !openingBilling else { return nil }
        openingBilling = true
        billingError = nil
        defer { if self.teamId == teamId { openingBilling = false } }
        do {
            let url = try await GrowthAPI.createBillingCheckout(
                token: token,
                billingUrl: billingUrl,
                teamId: teamId,
                plan: "cerin_box_\(vcpus)vcpu_monthly"
            )
            guard self.teamId == teamId else { return nil }
            return url
        } catch GrowthAPI.BillingError.alreadySubscribed {
            do {
                let portal = try await GrowthAPI.createBillingPortal(token: token, billingUrl: billingUrl, teamId: teamId)
                guard self.teamId == teamId else { return nil }
                return portal
            } catch {
                guard self.teamId == teamId else { return nil }
                billingError = error.localizedDescription
                return nil
            }
        } catch {
            guard self.teamId == teamId else { return nil }
            billingError = error.localizedDescription
            return nil
        }
    }

    func openBillingPortal() async -> URL? {
        guard let teamId, let billingUrl = boxUsage?.billingUrl?.trimmedNilIfEmpty, !openingBilling else { return nil }
        openingBilling = true
        billingError = nil
        defer { if self.teamId == teamId { openingBilling = false } }
        do {
            let url = try await GrowthAPI.createBillingPortal(token: token, billingUrl: billingUrl, teamId: teamId)
            guard self.teamId == teamId else { return nil }
            return url
        } catch {
            guard self.teamId == teamId else { return nil }
            billingError = error.localizedDescription
            return nil
        }
    }

    func ensureSocialCommandCenter() async {
        guard let teamId else { return }
        creatingSocialDashboard = true
        dashboardsError = nil
        defer { if self.teamId == teamId { creatingSocialDashboard = false } }
        do {
            let created = try await GrowthAPI.createSocialCommandCenter(token: token, teamId: teamId)
            guard self.teamId == teamId else { return }
            if !dashboards.contains(where: { $0.id == created.id }) {
                dashboards.insert(created, at: 0)
            }
            await selectDashboard(created.id)
        } catch {
            guard self.teamId == teamId else { return }
            if GrowthAPI.isRouteMissing(error) {
                dashboardsError = String(localized: "Social Command Center is not available yet. Update your Cerin server to enable Social Command Center.")
            } else {
                dashboardsError = error.localizedDescription
            }
        }
    }

    @discardableResult
    func deletePanel(dashboardId: String, panelId: String) async -> Bool {
        guard let teamId, !deletingPanelIds.contains(panelId) else { return false }
        deletingPanelIds.insert(panelId)
        dashboardsError = nil
        defer { if self.teamId == teamId { deletingPanelIds.remove(panelId) } }
        do {
            try await GrowthAPI.deleteDashboardPanel(token: token, teamId: teamId, dashboardId: dashboardId, panelId: panelId)
            guard self.teamId == teamId else { return false }
            if var detail = selectedDashboardDetail, detail.dashboard.id == dashboardId {
                detail.panels.removeAll { $0.id == panelId }
                selectedDashboardDetail = detail
            }
            return true
        } catch {
            guard self.teamId == teamId else { return false }
            dashboardsError = error.localizedDescription
            return false
        }
    }

    // MARK: - Helpers

    private func upsertLocalPost(_ post: SocialPost) {
        if let idx = posts.firstIndex(where: { $0.id == post.id }) {
            posts[idx] = post
        } else {
            posts.insert(post, at: 0)
        }
        recomputeSummary()
    }

    private func recomputeSummary() {
        postsSummary = SocialPostsSummary(
            totalPosts: posts.count,
            draft: posts.filter { $0.status == .draft }.count,
            pendingApproval: posts.filter { $0.status == .pendingApproval }.count,
            scheduled: posts.filter { $0.status == .scheduled || $0.status == .publishing }.count,
            published: posts.filter { $0.status == .published }.count,
            failed: posts.filter { $0.status == .failed }.count
        )
    }

    private func syncOverviewBusinessStatus() {
        guard var current = overview else { return }
        current.businessContext = GrowthBusinessStatus(
            configured: businessConfigured,
            companyName: businessContext?.companyName,
            websiteUrl: businessContext?.websiteUrl
        )
        overview = current
    }
}
