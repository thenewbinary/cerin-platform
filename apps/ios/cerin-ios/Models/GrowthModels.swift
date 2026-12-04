import Foundation

// MARK: - Business Context & Brand Kit

struct BusinessContextResponse: Codable, Equatable, Sendable {
    var configured: Bool
    var context: BusinessContext?
}

struct ExtractBusinessContextResult: Codable, Equatable, Sendable {
    var applied: Bool
    var draft: BusinessContext
    var context: BusinessContext?
}

struct BootstrapBusinessResult: Codable, Equatable, Sendable {
    var context: BusinessContext?
    var dashboard: CerinDashboard?
    var createdDashboard: Bool
    var growthBotMissionPrompt: String
    var credits: ModelRouterCredits
    var growthRails: GrowthRails
}

struct BusinessContext: Codable, Equatable, Sendable {
    var teamId: String?
    var companyName: String?
    var websiteUrl: String?
    var tagline: String?
    var overview: String?
    var icp: BusinessICP?
    var brandKit: BrandKit?
    var products: [BusinessProduct]?
    var socialHandles: [BusinessSocialHandle]?
    var competitors: [BusinessCompetitor]?
    var assets: [BusinessAsset]?
    var extractedFromUrl: String?
    var extractedAt: String?
    var updatedBy: String?
    var createdAt: String?
    var updatedAt: String?

    init(
        teamId: String? = nil,
        companyName: String? = nil,
        websiteUrl: String? = nil,
        tagline: String? = nil,
        overview: String? = nil,
        icp: BusinessICP? = nil,
        brandKit: BrandKit? = nil,
        products: [BusinessProduct]? = nil,
        socialHandles: [BusinessSocialHandle]? = nil,
        competitors: [BusinessCompetitor]? = nil,
        assets: [BusinessAsset]? = nil,
        extractedFromUrl: String? = nil,
        extractedAt: String? = nil,
        updatedBy: String? = nil,
        createdAt: String? = nil,
        updatedAt: String? = nil
    ) {
        self.teamId = teamId
        self.companyName = companyName
        self.websiteUrl = websiteUrl
        self.tagline = tagline
        self.overview = overview
        self.icp = icp
        self.brandKit = brandKit
        self.products = products
        self.socialHandles = socialHandles
        self.competitors = competitors
        self.assets = assets
        self.extractedFromUrl = extractedFromUrl
        self.extractedAt = extractedAt
        self.updatedBy = updatedBy
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    /// Produces a clean payload conforming to `businessContextInputSchema`:
    /// trimmed values, non-empty string lists, and omitted blank fields.
    func sanitizedInput() -> BusinessContextInput {
        let cleanProducts = (products ?? []).compactMap { item -> BusinessProduct? in
            let name = item.name.trimmedNilIfEmpty
            guard let name else { return nil }
            return BusinessProduct(
                id: item.id.trimmedNilIfEmpty ?? UUID().uuidString.lowercased(),
                name: name,
                summary: item.summary?.trimmedNilIfEmpty,
                price: item.price?.trimmedNilIfEmpty,
                url: item.url?.trimmedNilIfEmpty,
                imageUrl: item.imageUrl?.trimmedNilIfEmpty
            )
        }
        let cleanHandles = (socialHandles ?? []).compactMap { item -> BusinessSocialHandle? in
            guard let platform = item.platform.trimmedNilIfEmpty,
                  let handle = item.handle.trimmedNilIfEmpty else { return nil }
            return BusinessSocialHandle(
                platform: platform,
                handle: handle,
                url: item.url?.trimmedNilIfEmpty
            )
        }
        let cleanCompetitors = (competitors ?? []).compactMap { item -> BusinessCompetitor? in
            guard let name = item.name.trimmedNilIfEmpty else { return nil }
            return BusinessCompetitor(
                name: name,
                url: item.url?.trimmedNilIfEmpty,
                handle: item.handle?.trimmedNilIfEmpty,
                notes: item.notes?.trimmedNilIfEmpty
            )
        }
        let cleanAssets = (assets ?? []).compactMap { item -> BusinessAsset? in
            guard let name = item.name.trimmedNilIfEmpty,
                  let url = item.url.trimmedNilIfEmpty else { return nil }
            return BusinessAsset(
                id: item.id.trimmedNilIfEmpty ?? UUID().uuidString.lowercased(),
                name: name,
                kind: item.kind,
                url: url,
                notes: item.notes?.trimmedNilIfEmpty
            )
        }
        return BusinessContextInput(
            companyName: companyName?.trimmingCharacters(in: .whitespacesAndNewlines),
            websiteUrl: websiteUrl?.trimmingCharacters(in: .whitespacesAndNewlines),
            tagline: tagline?.trimmingCharacters(in: .whitespacesAndNewlines),
            overview: overview?.trimmingCharacters(in: .whitespacesAndNewlines),
            icp: icp?.sanitized(),
            brandKit: brandKit?.sanitized(),
            products: cleanProducts,
            socialHandles: cleanHandles,
            competitors: cleanCompetitors,
            assets: cleanAssets
        )
    }

    /// Merges extracted draft values into this context, filling missing fields
    /// while preserving existing human-edited values where already set.
    func mergingExtractedDraft(_ draft: BusinessContext) -> BusinessContext {
        var next = self
        if next.companyName?.trimmedNilIfEmpty == nil { next.companyName = draft.companyName }
        if next.websiteUrl?.trimmedNilIfEmpty == nil { next.websiteUrl = draft.websiteUrl }
        if next.tagline?.trimmedNilIfEmpty == nil { next.tagline = draft.tagline }
        if next.overview?.trimmedNilIfEmpty == nil { next.overview = draft.overview }

        if let draftICP = draft.icp {
            var icp = next.icp ?? BusinessICP()
            if icp.audience?.trimmedNilIfEmpty == nil { icp.audience = draftICP.audience }
            if (icp.painPoints ?? []).isEmpty { icp.painPoints = draftICP.painPoints }
            if (icp.buyingTriggers ?? []).isEmpty { icp.buyingTriggers = draftICP.buyingTriggers }
            next.icp = icp
        }

        if let draftKit = draft.brandKit {
            var kit = next.brandKit ?? BrandKit()
            if kit.logoUrl?.trimmedNilIfEmpty == nil { kit.logoUrl = draftKit.logoUrl }
            if (kit.toneOfVoice ?? []).isEmpty { kit.toneOfVoice = draftKit.toneOfVoice }
            if (kit.visualStyle ?? []).isEmpty { kit.visualStyle = draftKit.visualStyle }
            if (kit.doSay ?? []).isEmpty { kit.doSay = draftKit.doSay }
            if (kit.neverSay ?? []).isEmpty { kit.neverSay = draftKit.neverSay }
            if let draftColors = draftKit.colors {
                var colors = kit.colors ?? BrandColors()
                if colors.primary?.trimmedNilIfEmpty == nil { colors.primary = draftColors.primary }
                if colors.secondary?.trimmedNilIfEmpty == nil { colors.secondary = draftColors.secondary }
                if colors.accent?.trimmedNilIfEmpty == nil { colors.accent = draftColors.accent }
                if colors.background?.trimmedNilIfEmpty == nil { colors.background = draftColors.background }
                if colors.text?.trimmedNilIfEmpty == nil { colors.text = draftColors.text }
                if (colors.palette ?? []).isEmpty { colors.palette = draftColors.palette }
                kit.colors = colors
            }
            if let draftFonts = draftKit.fonts {
                var fonts = kit.fonts ?? BrandFonts()
                if fonts.heading?.trimmedNilIfEmpty == nil { fonts.heading = draftFonts.heading }
                if fonts.body?.trimmedNilIfEmpty == nil { fonts.body = draftFonts.body }
                kit.fonts = fonts
            }
            next.brandKit = kit
        }

        if (next.products ?? []).isEmpty, let items = draft.products, !items.isEmpty { next.products = items }
        if (next.socialHandles ?? []).isEmpty, let items = draft.socialHandles, !items.isEmpty { next.socialHandles = items }
        if (next.competitors ?? []).isEmpty, let items = draft.competitors, !items.isEmpty { next.competitors = items }
        if (next.assets ?? []).isEmpty, let items = draft.assets, !items.isEmpty { next.assets = items }
        return next
    }
}

struct BusinessContextInput: Codable, Equatable, Sendable {
    var companyName: String?
    var websiteUrl: String?
    var tagline: String?
    var overview: String?
    var icp: BusinessICP?
    var brandKit: BrandKit?
    var products: [BusinessProduct]?
    var socialHandles: [BusinessSocialHandle]?
    var competitors: [BusinessCompetitor]?
    var assets: [BusinessAsset]?
}

struct BusinessICP: Codable, Equatable, Sendable {
    var audience: String?
    var painPoints: [String]?
    var buyingTriggers: [String]?

    func sanitized() -> BusinessICP? {
        let audience = audience?.trimmingCharacters(in: .whitespacesAndNewlines)
        let pains = painPoints.map { $0.compactMap(\.trimmedNilIfEmpty) }
        let triggers = buyingTriggers.map { $0.compactMap(\.trimmedNilIfEmpty) }
        if audience == nil && pains == nil && triggers == nil { return nil }
        return BusinessICP(
            audience: audience,
            painPoints: pains,
            buyingTriggers: triggers
        )
    }
}

struct BrandKit: Codable, Equatable, Sendable {
    var colors: BrandColors?
    var fonts: BrandFonts?
    var logoUrl: String?
    var toneOfVoice: [String]?
    var visualStyle: [String]?
    var doSay: [String]?
    var neverSay: [String]?

    func sanitized() -> BrandKit? {
        let cleanColors = colors?.sanitized()
        let cleanFonts = fonts?.sanitized()
        let cleanLogo = logoUrl?.trimmingCharacters(in: .whitespacesAndNewlines)
        let tone = toneOfVoice.map { $0.compactMap(\.trimmedNilIfEmpty) }
        let style = visualStyle.map { $0.compactMap(\.trimmedNilIfEmpty) }
        let dos = doSay.map { $0.compactMap(\.trimmedNilIfEmpty) }
        let nevers = neverSay.map { $0.compactMap(\.trimmedNilIfEmpty) }
        if cleanColors == nil && cleanFonts == nil && cleanLogo == nil &&
            tone == nil && style == nil && dos == nil && nevers == nil {
            return nil
        }
        return BrandKit(
            colors: cleanColors,
            fonts: cleanFonts,
            logoUrl: cleanLogo,
            toneOfVoice: tone,
            visualStyle: style,
            doSay: dos,
            neverSay: nevers
        )
    }
}

struct BrandColors: Codable, Equatable, Sendable {
    var primary: String?
    var secondary: String?
    var accent: String?
    var background: String?
    var text: String?
    var palette: [String]?

    struct Swatch: Identifiable, Equatable, Sendable {
        var id: String { "\(role)-\(hex)" }
        var role: String
        var hex: String
    }

    /// Named brand swatches plus any extra palette entries, deduplicated by hex.
    var displaySwatches: [Swatch] {
        var seen = Set<String>()
        var out: [Swatch] = []
        let named: [(String, String?)] = [
            ("Primary", primary),
            ("Secondary", secondary),
            ("Accent", accent),
            ("Background", background),
            ("Text", text),
        ]
        for (role, raw) in named {
            guard let hex = raw?.trimmedNilIfEmpty else { continue }
            seen.insert(hex.lowercased())
            out.append(Swatch(role: role, hex: hex))
        }
        for raw in palette ?? [] {
            guard let hex = raw.trimmedNilIfEmpty else { continue }
            let key = hex.lowercased()
            guard !seen.contains(key) else { continue }
            seen.insert(key)
            out.append(Swatch(role: "Palette", hex: hex))
        }
        return out
    }

    func sanitized() -> BrandColors? {
        let p = primary?.trimmingCharacters(in: .whitespacesAndNewlines)
        let s = secondary?.trimmingCharacters(in: .whitespacesAndNewlines)
        let a = accent?.trimmingCharacters(in: .whitespacesAndNewlines)
        let b = background?.trimmingCharacters(in: .whitespacesAndNewlines)
        let t = text?.trimmingCharacters(in: .whitespacesAndNewlines)
        let pal = palette.map { $0.compactMap(\.trimmedNilIfEmpty) }
        if p == nil && s == nil && a == nil && b == nil && t == nil && pal == nil { return nil }
        return BrandColors(
            primary: p,
            secondary: s,
            accent: a,
            background: b,
            text: t,
            palette: pal
        )
    }
}

struct BrandFonts: Codable, Equatable, Sendable {
    var heading: String?
    var body: String?

    func sanitized() -> BrandFonts? {
        let h = heading?.trimmingCharacters(in: .whitespacesAndNewlines)
        let b = body?.trimmingCharacters(in: .whitespacesAndNewlines)
        if h == nil && b == nil { return nil }
        return BrandFonts(heading: h, body: b)
    }
}

struct BusinessProduct: Codable, Equatable, Identifiable, Sendable {
    var id: String
    var name: String
    var summary: String?
    var price: String?
    var url: String?
    var imageUrl: String?

    init(
        id: String = UUID().uuidString.lowercased(),
        name: String,
        summary: String? = nil,
        price: String? = nil,
        url: String? = nil,
        imageUrl: String? = nil
    ) {
        self.id = id
        self.name = name
        self.summary = summary
        self.price = price
        self.url = url
        self.imageUrl = imageUrl
    }
}

struct BusinessSocialHandle: Codable, Equatable, Identifiable, Sendable {
    var id: String { "\(platform.lowercased()):\(handle.lowercased())" }
    var platform: String
    var handle: String
    var url: String?
}

struct BusinessCompetitor: Codable, Equatable, Identifiable, Sendable {
    var id: String { "\(name.lowercased()):\(handle?.lowercased() ?? url?.lowercased() ?? "")" }
    var name: String
    var url: String?
    var handle: String?
    var notes: String?
}

enum BusinessAssetKind: String, Codable, CaseIterable, Identifiable, Sendable {
    case logo, product, reference, doc
    var id: String { rawValue }
}

struct BusinessAsset: Codable, Equatable, Identifiable, Sendable {
    var id: String
    var name: String
    var kind: BusinessAssetKind
    var url: String
    var notes: String?

    init(
        id: String = UUID().uuidString.lowercased(),
        name: String,
        kind: BusinessAssetKind = .reference,
        url: String,
        notes: String? = nil
    ) {
        self.id = id
        self.name = name
        self.kind = kind
        self.url = url
        self.notes = notes
    }
}

// MARK: - Growth Overview & Credits

struct GrowthRails: Codable, Equatable, Sendable {
    var socialIntel: Bool
    var treg: Bool
    var phonicVoice: Bool
    var openCommerce: Bool

    static let empty = GrowthRails(socialIntel: false, treg: false, phonicVoice: false, openCommerce: false)

    var enabledCount: Int {
        [socialIntel, treg, phonicVoice, openCommerce].filter { $0 }.count
    }
}

struct ModelRouterCredits: Codable, Equatable, Sendable {
    var enabled: Bool
    var grantedUsd: Double
    var usedUsd: Double
    var remainingUsd: Double

    static let empty = ModelRouterCredits(enabled: false, grantedUsd: 0, usedUsd: 0, remainingUsd: 0)

    /// Fraction of granted credits consumed, clamped to 0...1.
    var usedFraction: Double {
        guard grantedUsd > 0 else { return 0 }
        return min(max(usedUsd / grantedUsd, 0), 1)
    }

    /// Fraction of granted credits remaining, clamped to 0...1.
    var remainingFraction: Double {
        guard grantedUsd > 0 else { return 0 }
        return min(max(remainingUsd / grantedUsd, 0), 1)
    }

    static func formatUSD(_ value: Double) -> String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .currency
        formatter.currencyCode = "USD"
        formatter.locale = Locale(identifier: "en_US")
        formatter.minimumFractionDigits = 2
        formatter.maximumFractionDigits = 2
        return formatter.string(from: NSNumber(value: value)) ?? String(format: "$%.2f", value)
    }
}

struct GrowthBusinessStatus: Codable, Equatable, Sendable {
    var configured: Bool
    var companyName: String?
    var websiteUrl: String?
}

struct GrowthOverview: Codable, Equatable, Sendable {
    var rails: GrowthRails
    var cloudComputerProvider: String
    var modelRouter: ModelRouterCredits
    var businessContext: GrowthBusinessStatus
}

// MARK: - Stripe Billing, Box Plans & Credit Packs

enum CreditPackPlan: String, CaseIterable, Identifiable, Sendable {
    case credits25 = "cerin_credits_25"
    case credits100 = "cerin_credits_100"
    case credits500 = "cerin_credits_500"

    var id: String { rawValue }

    var usd: Int {
        switch self {
        case .credits25: 25
        case .credits100: 100
        case .credits500: 500
        }
    }

    var formattedAmount: String {
        ModelRouterCredits.formatUSD(Double(usd))
    }
}

struct BoxPlanTier: Identifiable, Equatable, Sendable {
    var id: Int { vcpus }
    var name: String
    var vcpus: Int
    var usdPerMonth: Int
    var recommended: Bool

    var stripePlanId: String { "cerin_box_\(vcpus)vcpu_monthly" }

    static let catalog: [BoxPlanTier] = [
        BoxPlanTier(name: "Starter", vcpus: 2, usdPerMonth: 20, recommended: false),
        BoxPlanTier(name: "Pro", vcpus: 4, usdPerMonth: 50, recommended: true),
        BoxPlanTier(name: "Scale", vcpus: 8, usdPerMonth: 100, recommended: false),
    ]

    static func matching(vcpus: Int?) -> BoxPlanTier? {
        guard let vcpus else { return nil }
        return catalog.first { $0.vcpus == vcpus }
    }
}

struct BoxUsageSummary: Codable, Equatable, Sendable {
    var limitVcpus: Int?
    var subscribed: Bool
    var usedVcpus: Int?
    var boxVcpus: Int?
    var billingUrl: String?
}

struct BillingSubscriptionSummary: Codable, Equatable, Sendable {
    struct Card: Codable, Equatable, Sendable {
        var brand: String
        var last4: String
    }

    struct Plan: Codable, Equatable, Sendable {
        var vcpus: Int
        var status: String
        var currentPeriodEnd: String?
        var cancelAt: String?
        var card: Card?
    }

    var plan: Plan?
}

// MARK: - Social Studio & Human-Only Approvals

enum SocialPostStatus: String, Codable, CaseIterable, Identifiable, Sendable {
    case draft
    case pendingApproval = "pending_approval"
    case scheduled
    case publishing
    case published
    case failed

    var id: String { rawValue }

    /// Matches backend `APPROVABLE_STATUSES` in `social-posts-review.ts`.
    var canApprove: Bool {
        switch self {
        case .draft, .pendingApproval, .scheduled, .failed: true
        case .publishing, .published: false
        }
    }

    var canReject: Bool {
        switch self {
        case .pendingApproval, .scheduled, .failed: true
        case .draft, .publishing, .published: false
        }
    }

    var canPublishNow: Bool {
        self == .scheduled || self == .failed
    }

    var canEdit: Bool {
        self != .publishing
    }
}

struct SocialPostMetrics: Codable, Equatable, Sendable {
    var views: Int?
    var likes: Int?
    var saves: Int?
    var comments: Int?
    var shares: Int?

    var hasAnyValue: Bool {
        views != nil || likes != nil || saves != nil || comments != nil || shares != nil
    }
}

struct SocialPost: Codable, Equatable, Identifiable, Sendable {
    var id: String
    var teamId: String
    var dashboardId: String?
    var channel: String
    var format: String
    var aspectRatio: String?
    var title: String
    var body: String?
    var mediaUrl: String?
    var mediaUrls: [String]
    var assetPaths: [String]
    var durationSec: Int?
    var slideCount: Int?
    var tags: [String]
    var status: SocialPostStatus
    var scheduledAt: String?
    var publishedAt: String?
    var externalPostId: String?
    var externalUrl: String?
    var metrics: SocialPostMetrics?
    var outlierMultiplier: Double?
    var approvedByUserId: String?
    var approvedAt: String?
    var reviewNote: String?
    var createdByUserId: String?
    var createdByBotId: String?
    var publishOutcomeUncertain: Bool
    var lastError: String?
    var createdAt: String
    var updatedAt: String

    enum CodingKeys: String, CodingKey {
        case id, teamId, dashboardId, channel, format, aspectRatio, title, body
        case mediaUrl, mediaUrls, assetPaths, durationSec, slideCount, tags, status
        case scheduledAt, publishedAt, externalPostId, externalUrl, metrics
        case outlierMultiplier, approvedByUserId, approvedAt, reviewNote
        case createdByUserId, createdByBotId, publishOutcomeUncertain, lastError
        case createdAt, updatedAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        teamId = try c.decode(String.self, forKey: .teamId)
        dashboardId = try c.decodeIfPresent(String.self, forKey: .dashboardId)
        channel = try c.decode(String.self, forKey: .channel)
        format = try c.decodeIfPresent(String.self, forKey: .format) ?? "post"
        aspectRatio = try c.decodeIfPresent(String.self, forKey: .aspectRatio)
        title = try c.decode(String.self, forKey: .title)
        body = try c.decodeIfPresent(String.self, forKey: .body)
        mediaUrl = try c.decodeIfPresent(String.self, forKey: .mediaUrl)
        mediaUrls = try c.decodeIfPresent([String].self, forKey: .mediaUrls) ?? []
        assetPaths = try c.decodeIfPresent([String].self, forKey: .assetPaths) ?? []
        durationSec = try c.decodeIfPresent(Int.self, forKey: .durationSec)
        slideCount = try c.decodeIfPresent(Int.self, forKey: .slideCount)
        tags = try c.decodeIfPresent([String].self, forKey: .tags) ?? []
        status = try c.decode(SocialPostStatus.self, forKey: .status)
        scheduledAt = try c.decodeIfPresent(String.self, forKey: .scheduledAt)
        publishedAt = try c.decodeIfPresent(String.self, forKey: .publishedAt)
        externalPostId = try c.decodeIfPresent(String.self, forKey: .externalPostId)
        externalUrl = try c.decodeIfPresent(String.self, forKey: .externalUrl)
        metrics = try c.decodeIfPresent(SocialPostMetrics.self, forKey: .metrics)
        outlierMultiplier = try c.decodeIfPresent(Double.self, forKey: .outlierMultiplier)
        approvedByUserId = try c.decodeIfPresent(String.self, forKey: .approvedByUserId)
        approvedAt = try c.decodeIfPresent(String.self, forKey: .approvedAt)
        reviewNote = try c.decodeIfPresent(String.self, forKey: .reviewNote)
        createdByUserId = try c.decodeIfPresent(String.self, forKey: .createdByUserId)
        createdByBotId = try c.decodeIfPresent(String.self, forKey: .createdByBotId)
        publishOutcomeUncertain = try c.decodeIfPresent(Bool.self, forKey: .publishOutcomeUncertain) ?? false
        lastError = try c.decodeIfPresent(String.self, forKey: .lastError)
        createdAt = try c.decode(String.self, forKey: .createdAt)
        updatedAt = try c.decode(String.self, forKey: .updatedAt)
    }

    init(
        id: String,
        teamId: String,
        dashboardId: String? = nil,
        channel: String,
        format: String = "post",
        aspectRatio: String? = nil,
        title: String,
        body: String? = nil,
        mediaUrl: String? = nil,
        mediaUrls: [String] = [],
        assetPaths: [String] = [],
        durationSec: Int? = nil,
        slideCount: Int? = nil,
        tags: [String] = [],
        status: SocialPostStatus,
        scheduledAt: String? = nil,
        publishedAt: String? = nil,
        externalPostId: String? = nil,
        externalUrl: String? = nil,
        metrics: SocialPostMetrics? = nil,
        outlierMultiplier: Double? = nil,
        approvedByUserId: String? = nil,
        approvedAt: String? = nil,
        reviewNote: String? = nil,
        createdByUserId: String? = nil,
        createdByBotId: String? = nil,
        publishOutcomeUncertain: Bool = false,
        lastError: String? = nil,
        createdAt: String = "",
        updatedAt: String = ""
    ) {
        self.id = id
        self.teamId = teamId
        self.dashboardId = dashboardId
        self.channel = channel
        self.format = format
        self.aspectRatio = aspectRatio
        self.title = title
        self.body = body
        self.mediaUrl = mediaUrl
        self.mediaUrls = mediaUrls
        self.assetPaths = assetPaths
        self.durationSec = durationSec
        self.slideCount = slideCount
        self.tags = tags
        self.status = status
        self.scheduledAt = scheduledAt
        self.publishedAt = publishedAt
        self.externalPostId = externalPostId
        self.externalUrl = externalUrl
        self.metrics = metrics
        self.outlierMultiplier = outlierMultiplier
        self.approvedByUserId = approvedByUserId
        self.approvedAt = approvedAt
        self.reviewNote = reviewNote
        self.createdByUserId = createdByUserId
        self.createdByBotId = createdByBotId
        self.publishOutcomeUncertain = publishOutcomeUncertain
        self.lastError = lastError
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    var scheduledDate: Date? { GrowthDateParser.parse(scheduledAt) }
    var publishedDate: Date? { GrowthDateParser.parse(publishedAt) }
    var primaryMediaURL: URL? {
        (mediaUrl?.trimmedNilIfEmpty ?? mediaUrls.first?.trimmedNilIfEmpty).flatMap(URL.init(string:))
    }
    var liveURL: URL? {
        externalUrl?.trimmedNilIfEmpty.flatMap(URL.init(string:))
    }
}

struct SocialPostsSummary: Codable, Equatable, Sendable {
    var totalPosts: Int
    var draft: Int
    var pendingApproval: Int
    var scheduled: Int
    var published: Int
    var failed: Int

    init(totalPosts: Int = 0, draft: Int = 0, pendingApproval: Int = 0, scheduled: Int = 0, published: Int = 0, failed: Int = 0) {
        self.totalPosts = totalPosts
        self.draft = draft
        self.pendingApproval = pendingApproval
        self.scheduled = scheduled
        self.published = published
        self.failed = failed
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        totalPosts = try c.decodeIfPresent(Int.self, forKey: .totalPosts) ?? 0
        draft = try c.decodeIfPresent(Int.self, forKey: .draft) ?? 0
        pendingApproval = try c.decodeIfPresent(Int.self, forKey: .pendingApproval) ?? 0
        scheduled = try c.decodeIfPresent(Int.self, forKey: .scheduled) ?? 0
        published = try c.decodeIfPresent(Int.self, forKey: .published) ?? 0
        failed = try c.decodeIfPresent(Int.self, forKey: .failed) ?? 0
    }
}

struct SocialPostsResponse: Codable, Equatable, Sendable {
    var posts: [SocialPost]
    var summary: SocialPostsSummary?
}

struct SocialPostActionResult: Codable, Equatable, Sendable {
    var post: SocialPost
    var published: Bool?
}

struct SocialPostDraft: Equatable, Sendable {
    var channel: String = "instagram"
    var format: String = "post"
    var aspectRatio: String = ""
    var title: String = ""
    var body: String = ""
    var mediaUrl: String = ""
    var tagsText: String = ""
    var submitForApproval: Bool = true
    var hasSchedule: Bool = false
    var scheduledAt: Date = Date().addingTimeInterval(3600)

    init(post: SocialPost) {
        channel = post.channel
        format = post.format
        aspectRatio = post.aspectRatio ?? ""
        title = post.title
        body = post.body ?? ""
        mediaUrl = post.mediaUrl ?? ""
        tagsText = post.tags.joined(separator: ", ")
        submitForApproval = post.status != .draft
        if let date = post.scheduledDate {
            hasSchedule = true
            scheduledAt = date
        } else {
            hasSchedule = false
            scheduledAt = Date().addingTimeInterval(3600)
        }
    }

    var parsedTags: [String] {
        tagsText
            .split(separator: ",")
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
    }

    var normalizedChannel: String {
        channel.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    var normalizedFormat: String {
        let f = format.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return f.isEmpty ? "post" : f
    }

    var validMediaURL: String? {
        guard let raw = mediaUrl.trimmedNilIfEmpty,
              let url = URL(string: raw),
              let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https" else { return nil }
        return raw
    }

    var canSubmit: Bool {
        !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !normalizedChannel.isEmpty
    }

    struct PatchPayload: Encodable, Equatable, Sendable {
        var channel: String
        var format: String
        var aspectRatio: String?
        var title: String
        var body: String
        var mediaUrl: String?
        var clearMediaUrl: Bool
        var tags: [String]
        var status: String?
        var scheduledAt: String?
        var clearScheduledAt: Bool

        private enum CodingKeys: String, CodingKey {
            case channel, format, aspectRatio, title, body, mediaUrl, tags, status, scheduledAt
        }

        func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(channel, forKey: .channel)
            try c.encode(format, forKey: .format)
            try c.encodeIfPresent(aspectRatio, forKey: .aspectRatio)
            try c.encode(title, forKey: .title)
            try c.encode(body, forKey: .body)
            if let mediaUrl {
                try c.encode(mediaUrl, forKey: .mediaUrl)
            } else if clearMediaUrl {
                try c.encodeNil(forKey: .mediaUrl)
            }
            try c.encode(tags, forKey: .tags)
            try c.encodeIfPresent(status, forKey: .status)
            if let scheduledAt {
                try c.encode(scheduledAt, forKey: .scheduledAt)
            } else if clearScheduledAt {
                try c.encodeNil(forKey: .scheduledAt)
            }
        }
    }

    func patchPayload(preservingStatus current: SocialPostStatus, hadMediaUrl: Bool = true, hadScheduledAt: Bool = true) -> PatchPayload {
        let nextStatus: String? = switch current {
        case .draft, .pendingApproval:
            submitForApproval ? "pending_approval" : "draft"
        default:
            nil
        }
        let cleanedMedia = validMediaURL
        let clearMedia = cleanedMedia == nil && hadMediaUrl && mediaUrl.trimmedNilIfEmpty == nil
        return PatchPayload(
            channel: normalizedChannel,
            format: normalizedFormat,
            aspectRatio: aspectRatio.trimmedNilIfEmpty,
            title: title.trimmingCharacters(in: .whitespacesAndNewlines),
            body: body.trimmingCharacters(in: .whitespacesAndNewlines),
            mediaUrl: cleanedMedia,
            clearMediaUrl: clearMedia,
            tags: parsedTags,
            status: nextStatus,
            scheduledAt: hasSchedule ? GrowthDateParser.format(scheduledAt) : nil,
            clearScheduledAt: !hasSchedule && hadScheduledAt
        )
    }
}

// MARK: - Custom Pages / Analytics Dashboards

struct CerinDashboard: Codable, Equatable, Identifiable, Sendable {
    var id: String
    var teamId: String?
    var name: String
    var description: String?
    var panelCount: Int?
    var updatedAt: String?
}

struct CerinDashboardDetail: Codable, Equatable, Identifiable, Sendable {
    var id: String { dashboard.id }
    var dashboard: CerinDashboard
    var panels: [DashboardPanel]
    var canEdit: Bool?
}

struct DashboardPanel: Codable, Equatable, Identifiable, Sendable {
    var id: String
    var title: String
    var kind: String?
    var description: String?
    var currentSnapshot: DashboardPanelSnapshot?
    var lastSuccessfulSnapshot: DashboardPanelSnapshot?

    /// Prefers the live snapshot when it has output; falls back to the last known-good snapshot.
    var displaySnapshot: DashboardPanelSnapshot? {
        if currentSnapshot?.output != nil { return currentSnapshot }
        return lastSuccessfulSnapshot ?? currentSnapshot
    }
}

struct DashboardPanelSnapshot: Codable, Equatable, Identifiable, Sendable {
    struct SnapshotError: Codable, Equatable, Sendable {
        var message: String
        var kind: String?
    }

    var id: String
    var status: String
    var error: SnapshotError?
    var finishedAt: String?
    var output: DashboardPanelOutput?

    enum CodingKeys: String, CodingKey {
        case id, status, error, finishedAt, output
    }

    init(id: String, status: String, error: SnapshotError? = nil, finishedAt: String? = nil, output: DashboardPanelOutput? = nil) {
        self.id = id
        self.status = status
        self.error = error
        self.finishedAt = finishedAt
        self.output = output
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        status = try c.decode(String.self, forKey: .status)
        finishedAt = try c.decodeIfPresent(String.self, forKey: .finishedAt)
        output = try c.decodeIfPresent(DashboardPanelOutput.self, forKey: .output)
        if let structured = try? c.decodeIfPresent(SnapshotError.self, forKey: .error) {
            error = structured
        } else if let plain = try? c.decodeIfPresent(String.self, forKey: .error) {
            error = SnapshotError(message: plain, kind: nil)
        } else {
            error = nil
        }
    }
}

enum DashboardPanelOutput: Equatable, Sendable {
    case brief(BriefOutput)
    case feed(FeedOutput)
    case statusList(StatusListOutput)
    case scalar(ScalarOutput)
    case table(TableOutput)
    case chart(ChartOutput)
    case unknown(kind: String, title: String)

    struct BriefHighlight: Codable, Equatable, Identifiable, Sendable {
        var id: String { "\(label)-\(value)" }
        var label: String
        var value: String
        var tone: String?
    }

    struct BriefOutput: Codable, Equatable, Sendable {
        var title: String
        var headline: String?
        var bodyMarkdown: String
        var highlights: [BriefHighlight]?
    }

    struct FeedOutput: Codable, Equatable, Sendable {
        var title: String
        var view: String?
        var items: [DashboardFeedItem]
    }

    struct StatusListOutput: Codable, Equatable, Sendable {
        var title: String
        var items: [DashboardStatusListItem]
    }

    struct ScalarOutput: Codable, Equatable, Sendable {
        var title: String
        var value: Double
        var unit: String
        var deltaPct: Double?
        var sublabel: String?
    }

    struct TableColumn: Codable, Equatable, Identifiable, Sendable {
        var id: String { key }
        var key: String
        var label: String?
        var numeric: Bool?
    }

    struct TableOutput: Equatable, Sendable {
        var title: String
        var columns: [TableColumn]
        var rows: [[String: String]]
    }

    struct ChartSeries: Codable, Equatable, Identifiable, Sendable {
        var id: String { key }
        var key: String
        var label: String?
    }

    struct ChartPoint: Equatable, Identifiable, Sendable {
        var id: String { "\(label)-\(index)" }
        var index: Int
        var label: String
        var primaryValue: Double
    }

    struct ChartOutput: Equatable, Sendable {
        var title: String
        var description: String?
        var type: String
        var xKey: String
        var series: [ChartSeries]
        var points: [ChartPoint]
    }
}

extension DashboardPanelOutput: Codable {
    private enum KindKey: String, CodingKey { case kind, title }

    init(from decoder: Decoder) throws {
        let base = try decoder.container(keyedBy: KindKey.self)
        let kind = try base.decodeIfPresent(String.self, forKey: .kind) ?? "unknown"
        let title = try base.decodeIfPresent(String.self, forKey: .title) ?? ""
        switch kind {
        case "brief":
            self = .brief(try BriefOutput(from: decoder))
        case "feed":
            self = .feed(try FeedOutput(from: decoder))
        case "status_list":
            self = .statusList(try StatusListOutput(from: decoder))
        case "scalar":
            self = .scalar(try ScalarOutput(from: decoder))
        case "table":
            let raw = try JSONValue(from: decoder)
            let cols: [TableColumn] = (raw["columns"]?.arrayValue ?? []).compactMap { col in
                guard let key = col["key"]?.stringValue else { return nil }
                return TableColumn(key: key, label: col["label"]?.stringValue, numeric: col["numeric"]?.boolValue)
            }
            let rows: [[String: String]] = (raw["rows"]?.arrayValue ?? []).map { row in
                var mapped: [String: String] = [:]
                if case .object(let dict) = row {
                    for (k, v) in dict {
                        mapped[k] = Self.stringifyCell(v)
                    }
                }
                return mapped
            }
            self = .table(TableOutput(title: title, columns: cols, rows: rows))
        case "chart":
            let raw = try JSONValue(from: decoder)
            let xKey = raw["xKey"]?.stringValue ?? "x"
            let series: [ChartSeries] = (raw["series"]?.arrayValue ?? []).compactMap { s in
                guard let key = s["key"]?.stringValue else { return nil }
                return ChartSeries(key: key, label: s["label"]?.stringValue)
            }
            let primaryKey = series.first?.key
            let points: [ChartPoint] = (raw["data"]?.arrayValue ?? []).enumerated().map { idx, row in
                let label = row[xKey].map(Self.stringifyCell) ?? "\(idx + 1)"
                let val = primaryKey.flatMap { row[$0]?.numberValue } ?? 0
                return ChartPoint(index: idx, label: label, primaryValue: val)
            }
            self = .chart(ChartOutput(
                title: title,
                description: raw["description"]?.stringValue,
                type: raw["type"]?.stringValue ?? "bar",
                xKey: xKey,
                series: series,
                points: points
            ))
        default:
            self = .unknown(kind: kind, title: title)
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: KindKey.self)
        switch self {
        case .brief(let b):
            try container.encode("brief", forKey: .kind)
            try b.encode(to: encoder)
        case .feed(let f):
            try container.encode("feed", forKey: .kind)
            try f.encode(to: encoder)
        case .statusList(let s):
            try container.encode("status_list", forKey: .kind)
            try s.encode(to: encoder)
        case .scalar(let sc):
            try container.encode("scalar", forKey: .kind)
            try sc.encode(to: encoder)
        case .table(let t):
            try container.encode("table", forKey: .kind)
            try container.encode(t.title, forKey: .title)
        case .chart(let c):
            try container.encode("chart", forKey: .kind)
            try container.encode(c.title, forKey: .title)
        case .unknown(let kind, let title):
            try container.encode(kind, forKey: .kind)
            try container.encode(title, forKey: .title)
        }
    }

    private static func stringifyCell(_ value: JSONValue) -> String {
        switch value {
        case .string(let s): return s
        case .number(let n):
            return n.rounded() == n ? String(Int(n)) : String(format: "%.2f", n)
        case .bool(let b): return b ? "true" : "false"
        case .null: return "—"
        default: return ""
        }
    }
}

struct DashboardFeedItem: Codable, Equatable, Identifiable, Sendable {
    var id: String
    var title: String
    var summary: String?
    var channel: String?
    var status: String?
    var scheduledAt: String?
    var publishedAt: String?
    var author: String?
    var metrics: [String: JSONValue]?
    var url: String?
    var mediaUrl: String?
    var tags: [String]?
    var format: String?
    var aspectRatio: String?
    var durationSec: Int?
    var slideCount: Int?
    var outlierMultiplier: Double?
}

struct DashboardStatusListItem: Codable, Equatable, Identifiable, Sendable {
    var id: String
    var label: String
    var sublabel: String?
    var status: String
    var value: String?
    var url: String?
}

// MARK: - Bot Handoff Policy & Prompts

enum GrowthErrorPolicy {
    /// Publish handoff when no server-side publisher webhook is configured or the route is absent.
    static func shouldHandOffPublishToBot(status: Int?, code: String?) -> Bool {
        if code == "social_publisher_not_configured" || code == "route_not_found" {
            return true
        }
        return status == 503 || status == 404
    }

    /// Approve handoff when the post or endpoint is not hosted on the backend.
    static func shouldHandOffApproveToBot(status: Int?, code: String?) -> Bool {
        code == "route_not_found" || status == 404
    }

    /// Older backend without the requested route (e.g. Social Command Center template).
    static func isRouteMissing(status: Int?, code: String?) -> Bool {
        code == "route_not_found" || status == 404
    }
}

enum GrowthPromptBuilder {
    static let knownChannels = ["tiktok", "instagram", "youtube", "x", "linkedin", "threads", "newsletter", "blog"]
    static let knownFormats = ["post", "reel", "short", "carousel", "thread", "video", "story", "newsletter"]
    static let knownAspectRatios = ["", "9:16", "4:5", "16:9", "1:1"]

    static func platformLabel(_ raw: String?) -> String {
        guard let slug = raw?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(), !slug.isEmpty else {
            return ""
        }
        switch slug {
        case "tiktok": return "TikTok"
        case "instagram", "ig": return "Instagram"
        case "youtube", "yt": return "YouTube"
        case "x", "twitter": return "X"
        case "linkedin": return "LinkedIn"
        case "threads": return "Threads"
        case "facebook", "fb": return "Facebook"
        case "newsletter": return "Newsletter"
        case "blog": return "Blog"
        default: return slug.prefix(1).uppercased() + slug.dropFirst()
        }
    }

    static func describe(post: SocialPost, scheduledAtOverride: Date? = nil) -> String {
        let whereParts = [platformLabel(post.channel), post.format].filter { !$0.isEmpty }
        var facts: [String] = []
        if let scheduledAt = scheduledAtOverride.map(GrowthDateParser.format) ?? post.scheduledAt {
            facts.append("scheduled for \(scheduledAt)")
        }
        if let durationSec = post.durationSec { facts.append("\(durationSec)s long") }
        if let slideCount = post.slideCount { facts.append("\(slideCount) slides") }
        if let mult = post.outlierMultiplier { facts.append("\(String(format: "%.1f", mult))x the channel average") }
        if let externalUrl = post.externalUrl { facts.append("source \(externalUrl)") }
        facts.append("item ID \"\(post.id)\"")
        let subject = whereParts.isEmpty ? "" : "the \(whereParts.joined(separator: " ")) "
        return "\(subject)\"\(post.title)\" (\(facts.joined(separator: ", ")))"
    }

    static func describe(feedItem item: DashboardFeedItem) -> String {
        let whereParts = [platformLabel(item.channel), item.format ?? ""].filter { !$0.isEmpty }
        var facts: [String] = []
        if let author = item.author { facts.append("by \(author)") }
        if let scheduledAt = item.scheduledAt { facts.append("scheduled for \(scheduledAt)") }
        if let mult = item.outlierMultiplier { facts.append("\(String(format: "%.1f", mult))x the channel average") }
        if let url = item.url { facts.append("source \(url)") }
        facts.append("item ID \"\(item.id)\"")
        let subject = whereParts.isEmpty ? "" : "the \(whereParts.joined(separator: " ")) "
        return "\(subject)\"\(item.title)\" (\(facts.joined(separator: ", ")))"
    }

    static func approvePrompt(post: SocialPost, scheduledAt: Date? = nil) -> String {
        "I approve \(describe(post: post, scheduledAtOverride: scheduledAt)). Schedule it as planned and report it back as scheduled once that succeeds."
    }

    static func publishPrompt(post: SocialPost) -> String {
        "This post is approved: \(describe(post: post)). Publish it now using your browser or computer, then mark it as published with the live URL."
    }

    static func revisePrompt(post: SocialPost) -> String {
        "Revise \(describe(post: post)). What to change: "
    }

    static func remixHookPrompt(item: DashboardFeedItem) -> String {
        "This post outperformed: \(describe(feedItem: item)). Remix its hook and structure into a new draft for next week's content calendar, linked to this source, and leave it for sign-off."
    }

    static func stealStructurePrompt(item: DashboardFeedItem) -> String {
        "Break down why this competitor post works: \(describe(feedItem: item)). Then draft a post for us that borrows its structure, not its words, and add it to the content calendar for sign-off."
    }

    static func fixChannelPrompt(item: DashboardStatusListItem) -> String {
        let state = item.status == "error" ? "is failing" : "needs attention"
        let detail = item.sublabel.map { ": \($0)" } ?? ""
        return "The connection \"\(item.label)\" (item ID \"\(item.id)\") \(state)\(detail). Find out why and fix it, or tell me exactly what you need from me to reconnect it."
    }

    static func defaultGrowthBotMissionPrompt(context: BusinessContext?) -> String {
        let name = context?.companyName?.trimmedNilIfEmpty ?? "our business"
        let site = context?.websiteUrl?.trimmedNilIfEmpty.map { " (\($0))" } ?? ""
        return """
        You are the Growth Bot for \(name)\(site).
        Read our workspace Business Context and Brand Kit first, research top-performing hooks and competitor formats in our niche, and draft 5 on-brand social posts into our Social Studio content queue for human sign-off. Never publish anything without explicit human approval.
        """
    }

    /// One post, end to end: the Bot turns a plain-language idea into on-brand drafts queued for sign-off.
    static func draftPostPrompt(idea: String, angle: String?, platforms: [String], context: BusinessContext?) -> String {
        let name = context?.companyName?.trimmedNilIfEmpty ?? "our business"
        let site = context?.websiteUrl?.trimmedNilIfEmpty.map { " (\($0))" } ?? ""
        let brief = [angle.map { "Angle: \($0)." }, idea.trimmedNilIfEmpty.map { "Idea: \($0)" }]
            .compactMap { $0 }
            .joined(separator: "\n")
        let channels = platforms.isEmpty
            ? "Pick the channels and formats where this will perform best for our audience."
            : "Create it for \(platforms.map(platformLabel).joined(separator: ", ")), adapting format and length to each."
        return """
        You are the Growth Bot for \(name)\(site). Create a social post for us.
        \(brief)
        1. Read our Brand Kit and Business Context first so the voice, visuals, and audience are on-brand.
        2. \(channels)
        3. Write a scroll-stopping hook and the full caption, with tags.
        4. Generate or attach visuals when the post calls for them, sized for each channel.
        5. Pick the best posting time for each channel.
        6. Add each draft to our Social Studio content queue as pending approval. Never publish anything without explicit human approval.
        """
    }

    /// Deep, hands-off Brand Kit scan prompt: instructs a Cerin Bot to open the live website
    /// in its browser, inspect rendered typography/colors/logo/copy/pricing/competitors (like
    /// Open Design), and save the complete Brand Kit via PATCH /business-context.
    static func brandKitDeepScanPrompt(url: String, companyName: String? = nil, dashboardId: String? = nil) -> String {
        let target = url.trimmingCharacters(in: .whitespacesAndNewlines)
        let brand = companyName?.trimmedNilIfEmpty ?? target
        let dashboardStep = dashboardId.map {
            "4. Keep our Social Command Center (\($0)) updated once the Brand Kit is saved."
        } ?? "4. Confirm everything you captured in a concise summary so I don't have to fill out any forms."
        return """
        Set up our Brand Kit and Business Context hands-off from \(target) for \(brand).
        Do NOT stop at link-preview metadata: open \(target) in your browser and visually inspect the live rendered site (homepage plus key product, pricing, and about pages) the same way a design audit works.
        1. Extract the real rendered color palette (exact hex values for primary, secondary, accent, background, and text), actual web fonts (heading and body), clean logo URLs, and visual style direction.
        2. Capture our positioning, tagline, business overview, ideal customer profile (audience, pain points, buying triggers), products/pricing, tone of voice (do say / never say), social handles, and key competitors directly from the rendered pages.
        3. Save the full result back to our team's shared Brand Kit via PATCH /teams/$TEAM_ID/business-context (merging cleanly without losing any founder-authored fields).
        \(dashboardStep)
        """
    }

    /// Strips internal vendor/tool names from server-generated prompts before displaying or sending.
    static func sanitizeInternalToolNames(_ text: String) -> String {
        var cleaned = text
        for token in [" (ScrapeCreators)", " (Composio)", " (Treg)", " (Phonic)"] {
            cleaned = cleaned.replacingOccurrences(of: token, with: "", options: .caseInsensitive)
        }
        return cleaned.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

// MARK: - Helpers

enum GrowthDateParser {
    private static let withFractional: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    private static let standard: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()

    static func parse(_ raw: String?) -> Date? {
        guard let raw = raw?.trimmedNilIfEmpty else { return nil }
        return withFractional.date(from: raw) ?? standard.date(from: raw)
    }

    static func format(_ date: Date) -> String {
        standard.string(from: date)
    }
}

extension String {
    var trimmedNilIfEmpty: String? {
        let t = trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? nil : t
    }
}
