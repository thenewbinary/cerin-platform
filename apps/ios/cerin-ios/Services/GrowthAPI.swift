import Foundation

/// Authenticated HTTP calls for Cerin Growth features:
/// Brand Kit & Business Context, Social Studio & human-only approvals,
/// Growth Credits / Overview, and Custom Pages (Dashboards).
enum GrowthAPI {
    private static func encoded(_ segment: String) -> String {
        segment.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? segment
    }

    private static let decoder = JSONDecoder()

    // MARK: - Error Classification

    /// Whether a `POST .../publish` failure should hand off to a Bot chat.
    static func shouldHandOffPublishToBot(_ error: Error) -> Bool {
        if case let AgentChatAPI.Conflict.other(code, _, status) = error {
            return GrowthErrorPolicy.shouldHandOffPublishToBot(status: status, code: code)
        }
        if case let CerinAPI.Failure.http(status, _) = error {
            return GrowthErrorPolicy.shouldHandOffPublishToBot(status: status, code: nil)
        }
        return false
    }

    /// Whether a `POST .../approve` failure should hand off to a Bot chat.
    static func shouldHandOffApproveToBot(_ error: Error) -> Bool {
        if case let AgentChatAPI.Conflict.other(code, _, status) = error {
            return GrowthErrorPolicy.shouldHandOffApproveToBot(status: status, code: code)
        }
        if case let CerinAPI.Failure.http(status, _) = error {
            return GrowthErrorPolicy.shouldHandOffApproveToBot(status: status, code: nil)
        }
        return false
    }

    // MARK: - Business Context & Brand Kit

    static func getBusinessContext(token: String, teamId: String) async throws -> BusinessContextResponse {
        let data = try await AgentChatAPI.send(
            "GET",
            "teams/\(encoded(teamId))/business-context",
            token: token,
            body: Optional<Int>.none
        )
        return try decoder.decode(BusinessContextResponse.self, from: data)
    }

    static func patchBusinessContext(
        token: String,
        teamId: String,
        patch: BusinessContextInput
    ) async throws -> BusinessContextResponse {
        let data = try await AgentChatAPI.send(
            "PATCH",
            "teams/\(encoded(teamId))/business-context",
            token: token,
            body: patch
        )
        return try decoder.decode(BusinessContextResponse.self, from: data)
    }

    static func extractBusinessContext(
        token: String,
        teamId: String,
        url: String
    ) async throws -> ExtractBusinessContextResult {
        struct Body: Encodable {
            var url: String
            var apply: Bool
        }
        let data = try await AgentChatAPI.send(
            "POST",
            "teams/\(encoded(teamId))/business-context/extract",
            token: token,
            body: Body(url: url, apply: false),
            timeout: 60
        )
        return try decoder.decode(ExtractBusinessContextResult.self, from: data)
    }

    static func bootstrapBusiness(
        token: String,
        teamId: String,
        url: String,
        channels: [String]? = nil,
        createSocialDashboard: Bool = true
    ) async throws -> BootstrapBusinessResult {
        struct Body: Encodable {
            var url: String
            var channels: [String]?
            var createSocialDashboard: Bool
        }
        let cleanChannels = channels?.filter { !$0.isEmpty }
        let data = try await AgentChatAPI.send(
            "POST",
            "teams/\(encoded(teamId))/business-context/bootstrap",
            token: token,
            body: Body(
                url: url,
                channels: (cleanChannels?.isEmpty == false) ? cleanChannels : nil,
                createSocialDashboard: createSocialDashboard
            ),
            timeout: 60
        )
        return try decoder.decode(BootstrapBusinessResult.self, from: data)
    }

    // MARK: - Social Studio & Human-Only Approvals

    static func listSocialPosts(
        token: String,
        teamId: String,
        status: SocialPostStatus? = nil,
        channel: String? = nil,
        limit: Int = 100
    ) async throws -> SocialPostsResponse {
        var query = [URLQueryItem(name: "limit", value: String(limit))]
        if let status { query.append(URLQueryItem(name: "status", value: status.rawValue)) }
        if let channel = channel?.trimmedNilIfEmpty {
            query.append(URLQueryItem(name: "channel", value: channel.lowercased()))
        }
        let data = try await AgentChatAPI.send(
            "GET",
            "teams/\(encoded(teamId))/social/posts",
            query: query,
            token: token,
            body: Optional<Int>.none
        )
        return try decoder.decode(SocialPostsResponse.self, from: data)
    }

    static func createSocialPost(
        token: String,
        teamId: String,
        payload: SocialPostDraft.CreatePayload
    ) async throws -> SocialPost {
        let data = try await AgentChatAPI.send(
            "POST",
            "teams/\(encoded(teamId))/social/posts",
            token: token,
            body: payload
        )
        return try decoder.decode(SocialPostActionResult.self, from: data).post
    }

    static func updateSocialPost(
        token: String,
        teamId: String,
        postId: String,
        payload: SocialPostDraft.PatchPayload
    ) async throws -> SocialPost {
        let data = try await AgentChatAPI.send(
            "PATCH",
            "teams/\(encoded(teamId))/social/posts/\(encoded(postId))",
            token: token,
            body: payload
        )
        return try decoder.decode(SocialPostActionResult.self, from: data).post
    }

    static func deleteSocialPost(token: String, teamId: String, postId: String) async throws {
        _ = try await AgentChatAPI.send(
            "DELETE",
            "teams/\(encoded(teamId))/social/posts/\(encoded(postId))",
            token: token,
            body: Optional<Int>.none
        )
    }

    static func approveSocialPost(
        token: String,
        teamId: String,
        postId: String,
        scheduledAt: Date? = nil,
        publishNow: Bool = false
    ) async throws -> SocialPostActionResult {
        struct Body: Encodable {
            var scheduledAt: String?
            var publishNow: Bool?
        }
        let body = Body(
            scheduledAt: scheduledAt.map(GrowthDateParser.format),
            publishNow: publishNow ? true : nil
        )
        let data = try await AgentChatAPI.send(
            "POST",
            "teams/\(encoded(teamId))/social/posts/\(encoded(postId))/approve",
            token: token,
            body: body
        )
        return try decoder.decode(SocialPostActionResult.self, from: data)
    }

    static func rejectSocialPost(
        token: String,
        teamId: String,
        postId: String,
        reviewNote: String? = nil
    ) async throws -> SocialPostActionResult {
        struct Body: Encodable {
            var reviewNote: String?
        }
        let data = try await AgentChatAPI.send(
            "POST",
            "teams/\(encoded(teamId))/social/posts/\(encoded(postId))/reject",
            token: token,
            body: Body(reviewNote: reviewNote?.trimmedNilIfEmpty)
        )
        return try decoder.decode(SocialPostActionResult.self, from: data)
    }

    static func publishSocialPost(
        token: String,
        teamId: String,
        postId: String
    ) async throws -> SocialPostActionResult {
        let data = try await AgentChatAPI.send(
            "POST",
            "teams/\(encoded(teamId))/social/posts/\(encoded(postId))/publish",
            token: token,
            body: Optional<Int>.none,
            timeout: 45
        )
        return try decoder.decode(SocialPostActionResult.self, from: data)
    }

    // MARK: - Growth Overview & Credits

    static func getGrowthOverview(token: String, teamId: String) async throws -> GrowthOverview {
        let data = try await AgentChatAPI.send(
            "GET",
            "teams/\(encoded(teamId))/growth-tools/overview",
            token: token,
            body: Optional<Int>.none
        )
        return try decoder.decode(GrowthOverview.self, from: data)
    }

    static func getModelRouterBalance(token: String, teamId: String) async throws -> ModelRouterCredits {
        let data = try await AgentChatAPI.send(
            "GET",
            "teams/\(encoded(teamId))/model-router/balance",
            token: token,
            body: Optional<Int>.none
        )
        return try decoder.decode(ModelRouterCredits.self, from: data)
    }

    // MARK: - Custom Pages / Analytics Dashboards

    static func listDashboards(token: String, teamId: String) async throws -> [CerinDashboard] {
        struct Envelope: Decodable {
            var dashboards: [CerinDashboard]
        }
        let data = try await AgentChatAPI.send(
            "GET",
            "teams/\(encoded(teamId))/dashboards",
            token: token,
            body: Optional<Int>.none
        )
        return try decoder.decode(Envelope.self, from: data).dashboards
    }

    static func getDashboard(token: String, teamId: String, dashboardId: String) async throws -> CerinDashboardDetail {
        let data = try await AgentChatAPI.send(
            "GET",
            "teams/\(encoded(teamId))/dashboards/\(encoded(dashboardId))",
            token: token,
            body: Optional<Int>.none
        )
        return try decoder.decode(CerinDashboardDetail.self, from: data)
    }

    static func createSocialCommandCenter(token: String, teamId: String) async throws -> CerinDashboard {
        struct Envelope: Decodable {
            var dashboard: CerinDashboard
        }
        struct Body: Encodable {}
        let data = try await AgentChatAPI.send(
            "POST",
            "teams/\(encoded(teamId))/dashboards/templates/social-command-center",
            token: token,
            body: Body()
        )
        return try decoder.decode(Envelope.self, from: data).dashboard
    }
}
