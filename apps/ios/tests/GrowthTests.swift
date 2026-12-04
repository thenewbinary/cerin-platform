import Foundation

private func check(_ condition: @autoclosure () -> Bool, _ message: String, line: Int = #line) {
    if !condition() {
        fputs("FAIL (line \(line)): \(message)\n", stderr)
        exit(1)
    }
}

private let decoder = JSONDecoder()
private let encoder = JSONEncoder()

@main
enum GrowthTestsMain {
    static func main() throws {
// 1. BusinessContext decoding, sanitization, and extract-draft merge
do {
    let json = """
    {
      "configured": true,
      "context": {
        "teamId": "team-1",
        "companyName": "Cerin Labs",
        "websiteUrl": "https://cerin.ai",
        "tagline": "Growth on autopilot",
        "icp": {
          "audience": "Founders",
          "painPoints": ["Manual posting"],
          "buyingTriggers": ["Product launch"]
        },
        "brandKit": {
          "colors": {
            "primary": "#111111",
            "accent": "#FF5500",
            "palette": ["#111111", "#00AA88"]
          },
          "fonts": { "heading": "Inter", "body": "System" },
          "logoUrl": "https://cerin.ai/logo.png",
          "toneOfVoice": ["Direct", "Helpful"],
          "doSay": ["Ship fast"],
          "neverSay": ["Synergy"]
        },
        "products": [{ "id": "p1", "name": "Cerin Pro", "price": "$49/mo" }],
        "socialHandles": [{ "platform": "tiktok", "handle": "@cerin" }],
        "competitors": [{ "name": "Rival", "handle": "@rival" }],
        "assets": [{ "id": "a1", "name": "Main Logo", "kind": "logo", "url": "https://cerin.ai/logo.png" }]
      }
    }
    """
    let response = try decoder.decode(BusinessContextResponse.self, from: Data(json.utf8))
    check(response.configured == true, "configured decoded")
    let ctx = response.context!
    check(ctx.companyName == "Cerin Labs", "companyName decoded")
    let swatches = ctx.brandKit?.colors?.displaySwatches ?? []
    check(swatches.count == 3, "swatches deduplicated (#111111 once + #FF5500 + #00AA88), got \(swatches.count)")
    check(swatches.map(\.hex) == ["#111111", "#FF5500", "#00AA88"], "swatch order preserved")

    var dirty = ctx
    dirty.companyName = "  Cerin Labs  "
    dirty.tagline = "   "
    dirty.brandKit?.toneOfVoice = [" Direct ", "", "   "]
    dirty.products = [BusinessProduct(id: "", name: "  "), BusinessProduct(id: "p2", name: "  Starter  ", price: "  ")]
    let clean = dirty.sanitizedInput()
    check(clean.companyName == "Cerin Labs", "trimmed companyName")
    check(clean.tagline == "", "cleared tagline sent as empty string for PATCH clearing")
    check(clean.brandKit?.toneOfVoice == ["Direct"], "empty voice items removed")
    check(clean.products?.count == 1 && clean.products?[0].name == "Starter" && clean.products?[0].price == nil, "products sanitized")

    // Merge extracted draft preserves existing non-empty fields and fills missing ones
    var existing = BusinessContext(companyName: "Human Name")
    let extracted = BusinessContext(
        companyName: "Scraped Name",
        websiteUrl: "https://cerin.ai",
        tagline: "Scraped Tagline",
        brandKit: BrandKit(colors: BrandColors(primary: "#223344"))
    )
    existing = existing.mergingExtractedDraft(extracted)
    check(existing.companyName == "Human Name", "existing companyName kept")
    check(existing.websiteUrl == "https://cerin.ai", "missing websiteUrl filled")
    check(existing.tagline == "Scraped Tagline", "missing tagline filled")
    check(existing.brandKit?.colors?.primary == "#223344", "missing primary color filled")
}

// 2. BootstrapBusinessResult & GrowthOverview / ModelRouterCredits decoding
do {
    let bootstrapJSON = """
    {
      "context": { "companyName": "Cerin", "websiteUrl": "https://cerin.ai" },
      "dashboard": { "id": "dash-1", "name": "Social Command Center" },
      "createdDashboard": true,
      "growthBotMissionPrompt": "Draft 5 posts for Cerin.",
      "credits": { "enabled": true, "grantedUsd": 25.0, "usedUsd": 5.0, "remainingUsd": 20.0 },
      "growthRails": { "socialIntel": true, "treg": false, "phonicVoice": true, "openCommerce": false }
    }
    """
    let result = try decoder.decode(BootstrapBusinessResult.self, from: Data(bootstrapJSON.utf8))
    check(result.createdDashboard == true, "createdDashboard decoded")
    check(result.dashboard?.id == "dash-1", "dashboard id decoded")
    check(result.growthBotMissionPrompt == "Draft 5 posts for Cerin.", "mission prompt decoded")
    check(result.credits.enabled == true, "credits enabled")
    check(abs(result.credits.usedFraction - 0.2) < 0.0001, "usedFraction 0.2")
    check(abs(result.credits.remainingFraction - 0.8) < 0.0001, "remainingFraction 0.8")
    check(result.growthRails.enabledCount == 2, "enabledCount == 2")
    check(ModelRouterCredits.formatUSD(20.0) == "$20.00", "USD format")

    let overviewJSON = """
    {
      "rails": { "socialIntel": true, "treg": true, "phonicVoice": false, "openCommerce": false },
      "cloudComputerProvider": "fly",
      "modelRouter": { "enabled": true, "grantedUsd": 50, "usedUsd": 12.5, "remainingUsd": 37.5 },
      "businessContext": { "configured": true, "companyName": "Cerin", "websiteUrl": "https://cerin.ai" }
    }
    """
    let overview = try decoder.decode(GrowthOverview.self, from: Data(overviewJSON.utf8))
    check(overview.cloudComputerProvider == "fly", "provider decoded")
    check(overview.modelRouter.remainingUsd == 37.5, "remainingUsd decoded")
    check(overview.businessContext.configured == true, "business configured")
}

// 3. SocialPost decoding, status capabilities, draft payloads, and Bot handoff rules
do {
    let postsJSON = """
    {
      "posts": [
        {
          "id": "507f1f77bcf86cd799439011",
          "teamId": "team-1",
          "channel": "tiktok",
          "format": "reel",
          "aspectRatio": "9:16",
          "title": "3 hooks that convert",
          "body": "Hook breakdown...",
          "tags": ["growth", "hooks"],
          "status": "pending_approval",
          "scheduledAt": "2026-12-05T15:00:00.000Z",
          "metrics": { "views": 12500, "likes": 940 },
          "outlierMultiplier": 4.2,
          "publishOutcomeUncertain": false,
          "createdAt": "2026-12-03T10:00:00.000Z",
          "updatedAt": "2026-12-03T10:00:00.000Z"
        }
      ],
      "summary": { "totalPosts": 1, "draft": 0, "pendingApproval": 1, "scheduled": 0, "published": 0, "failed": 0 }
    }
    """
    let response = try decoder.decode(SocialPostsResponse.self, from: Data(postsJSON.utf8))
    check(response.posts.count == 1, "decoded 1 post")
    check(response.summary?.totalPosts == 1 && response.summary?.pendingApproval == 1, "totalPosts & pendingApproval decoded")
    let post = response.posts[0]
    check(post.status == .pendingApproval, "status pendingApproval")
    check(post.status.canApprove && post.status.canReject && !post.status.canPublishNow, "pendingApproval transitions")
    check(SocialPostStatus.scheduled.canPublishNow && SocialPostStatus.failed.canPublishNow, "scheduled/failed can publish")
    check(!SocialPostStatus.published.canApprove && !SocialPostStatus.publishing.canEdit, "published/publishing guards")
    check(post.scheduledDate != nil, "ISO8601 fractional date parsed")

    // Bot handoff policy for Publish Now & Approve
    check(GrowthErrorPolicy.shouldHandOffPublishToBot(status: 503, code: "social_publisher_not_configured"), "503 webhook unconfigured hands off")
    check(GrowthErrorPolicy.shouldHandOffPublishToBot(status: 503, code: nil), "503 hands off")
    check(GrowthErrorPolicy.shouldHandOffPublishToBot(status: 404, code: nil), "404 hands off")
    check(GrowthErrorPolicy.shouldHandOffPublishToBot(status: 400, code: "route_not_found"), "route_not_found hands off")
    check(!GrowthErrorPolicy.shouldHandOffPublishToBot(status: 409, code: "already_published"), "409 does not hand off")
    check(!GrowthErrorPolicy.shouldHandOffPublishToBot(status: 403, code: "human_approval_required"), "403 does not hand off")

    check(GrowthErrorPolicy.shouldHandOffApproveToBot(status: 404, code: nil), "approve 404 hands off")
    check(GrowthErrorPolicy.shouldHandOffApproveToBot(status: 400, code: "route_not_found"), "approve route_not_found hands off")
    check(!GrowthErrorPolicy.shouldHandOffApproveToBot(status: 503, code: "social_publisher_not_configured"), "approve 503 does not hand off")

    // Prompt builders include item ID, override schedule, and expected guidance
    let pubPrompt = GrowthPromptBuilder.publishPrompt(post: post)
    check(pubPrompt.contains(post.id) && pubPrompt.contains("TikTok reel"), "publish prompt describes post")
    let customSlot = Date(timeIntervalSince1970: 1_800_000_000)
    let appPrompt = GrowthPromptBuilder.approvePrompt(post: post, scheduledAt: customSlot)
    check(appPrompt.contains("I approve") && appPrompt.contains(post.title) && appPrompt.contains(GrowthDateParser.format(customSlot)), "approve prompt uses picked schedule")

    // Draft sanitization omits an invalid mediaUrl on edit, and encodes explicit null on patch clear
    var draft = SocialPostDraft(post: post)
    draft.channel = "Instagram"
    draft.mediaUrl = "not-a-url"
    draft.tagsText = "launch, demo,  "
    let payload = draft.patchPayload(preservingStatus: .pendingApproval, hadMediaUrl: false)
    check(payload.channel == "instagram", "channel lowercased")
    check(payload.mediaUrl == nil && !payload.clearMediaUrl, "invalid media URL omitted")
    check(payload.tags == ["launch", "demo"], "tags parsed")
    check(payload.status == "pending_approval", "pending_approval kept")

    // New posts come from a Growth Bot mission, never a blank form
    let autoPrompt = GrowthPromptBuilder.draftPostPrompt(idea: "  ", angle: "Hot take", platforms: [], context: nil)
    check(autoPrompt.contains("Angle: Hot take.") && !autoPrompt.contains("Idea:") && autoPrompt.contains("Pick the channels"), "draft prompt from an angle alone lets the Bot pick channels")
    let scopedPrompt = GrowthPromptBuilder.draftPostPrompt(idea: "Announce Pro", angle: nil, platforms: ["x", "linkedin"], context: nil)
    check(scopedPrompt.contains("Idea: Announce Pro") && scopedPrompt.contains("for X, LinkedIn"), "draft prompt names picked channels")
    check(scopedPrompt.contains("Brand Kit") && scopedPrompt.contains("pending approval") && scopedPrompt.contains("Never publish"), "draft prompt queues for human sign-off")

    var clearDraft = SocialPostDraft(post: post)
    clearDraft.mediaUrl = ""
    clearDraft.hasSchedule = false
    let patchData = try encoder.encode(clearDraft.patchPayload(preservingStatus: .pendingApproval, hadMediaUrl: true, hadScheduledAt: true))
    let patchObj = try JSONSerialization.jsonObject(with: patchData) as! [String: Any]
    check(patchObj["mediaUrl"] is NSNull, "cleared mediaUrl encodes explicit JSON null")
    check(patchObj["scheduledAt"] is NSNull, "cleared scheduledAt encodes explicit JSON null")
}

// 4. DashboardPanelOutput decoding (currentSnapshot, lastSuccessfulSnapshot, structured error)
do {
    let detailJSON = """
    {
      "dashboard": { "id": "d1", "name": "Social Command Center" },
      "panels": [
        {
          "id": "p-brief",
          "title": "Weekly KPI Brief",
          "currentSnapshot": {
            "id": "s1",
            "status": "complete",
            "output": {
              "kind": "brief",
              "title": "Weekly KPI Brief",
              "headline": "Views up 42%",
              "bodyMarkdown": "Strong week on TikTok.",
              "highlights": [{ "label": "Views", "value": "84K", "tone": "positive" }]
            }
          }
        },
        {
          "id": "p-feed",
          "title": "Outlier Radar",
          "currentSnapshot": {
            "id": "s2-fail",
            "status": "failed",
            "error": { "message": "Upstream timeout", "kind": "timeout" }
          },
          "lastSuccessfulSnapshot": {
            "id": "s2",
            "status": "complete",
            "output": {
              "kind": "feed",
              "title": "Outlier Radar",
              "view": "cards",
              "items": [{ "id": "f1", "title": "Why 90% fail", "channel": "tiktok", "outlierMultiplier": 6.5 }]
            }
          }
        },
        {
          "id": "p-status",
          "title": "Connected Channels",
          "currentSnapshot": {
            "id": "s3",
            "status": "complete",
            "output": {
              "kind": "status_list",
              "title": "Connected Channels",
              "items": [{ "id": "c1", "label": "TikTok", "status": "error", "sublabel": "Token expired" }]
            }
          }
        },
        {
          "id": "p-scalar",
          "title": "Monthly Reach",
          "currentSnapshot": {
            "id": "s4",
            "status": "complete",
            "output": { "kind": "scalar", "title": "Monthly Reach", "value": 42000, "unit": "count", "deltaPct": 12.5 }
          }
        },
        {
          "id": "p-chart",
          "title": "Daily Views",
          "currentSnapshot": {
            "id": "s5",
            "status": "complete",
            "output": {
              "kind": "chart",
              "type": "bar",
              "title": "Daily Views",
              "xKey": "day",
              "series": [{ "key": "views", "label": "Views" }],
              "data": [{ "day": "Mon", "views": 120 }, { "day": "Tue", "views": 240 }]
            }
          }
        }
      ]
    }
    """
    let detail = try decoder.decode(CerinDashboardDetail.self, from: Data(detailJSON.utf8))
    check(detail.panels.count == 5, "decoded 5 panels")
    if case .brief(let b) = detail.panels[0].displaySnapshot?.output {
        check(b.highlights?.first?.value == "84K", "brief highlight decoded")
    } else { check(false, "expected brief") }
    check(detail.panels[1].currentSnapshot?.error?.message == "Upstream timeout", "structured error decoded")
    if case .feed(let f) = detail.panels[1].displaySnapshot?.output {
        check(f.items.first?.outlierMultiplier == 6.5, "fallback to lastSuccessfulSnapshot works")
        check(GrowthPromptBuilder.remixHookPrompt(item: f.items[0]).contains("Remix its hook"), "remix prompt")
        check(GrowthPromptBuilder.stealStructurePrompt(item: f.items[0]).contains("borrows its structure"), "steal structure prompt")
    } else { check(false, "expected feed") }
    if case .statusList(let sl) = detail.panels[2].displaySnapshot?.output {
        check(GrowthPromptBuilder.fixChannelPrompt(item: sl.items[0]).contains("Token expired"), "fix channel prompt")
    } else { check(false, "expected status_list") }
    if case .scalar(let sc) = detail.panels[3].displaySnapshot?.output {
        check(sc.value == 42000 && sc.deltaPct == 12.5, "scalar decoded")
    } else { check(false, "expected scalar") }
    if case .chart(let ch) = detail.panels[4].displaySnapshot?.output {
        check(ch.points.count == 2 && ch.points[1].primaryValue == 240, "chart decoded")
    } else { check(false, "expected chart") }
}

// 5. Stripe Billing, Box Usage, Credit Packs, and Missing-Route Policy
do {
    let usageJSON = """
    { "limitVcpus": 4, "subscribed": true, "usedVcpus": 2, "boxVcpus": 2, "billingUrl": "https://platform.cerin.ai/billing" }
    """
    let usage = try decoder.decode(BoxUsageSummary.self, from: Data(usageJSON.utf8))
    check(usage.limitVcpus == 4 && usage.subscribed && usage.usedVcpus == 2, "box usage decoded")
    check(BoxPlanTier.matching(vcpus: usage.limitVcpus)?.name == "Pro", "4 vCPU maps to Pro ($50/mo)")
    check(BoxPlanTier.catalog.map(\.vcpus) == [2, 4, 8], "2/4/8 vCPU catalog")
    check(BoxPlanTier.catalog.map(\.usdPerMonth) == [20, 50, 100], "$20/$50/$100 pricing")
    check(BoxPlanTier.catalog[1].stripePlanId == "cerin_box_4vcpu_monthly", "Stripe plan ID format")
    check(CreditPackPlan.allCases.map(\.rawValue) == ["cerin_credits_25", "cerin_credits_100", "cerin_credits_500"], "credit pack IDs")

    let subJSON = """
    {
      "plan": {
        "vcpus": 4,
        "status": "active",
        "currentPeriodEnd": "2027-01-03T00:00:00Z",
        "card": { "brand": "visa", "last4": "4242" }
      }
    }
    """
    let sub = try decoder.decode(BillingSubscriptionSummary.self, from: Data(subJSON.utf8))
    check(sub.plan?.vcpus == 4 && sub.plan?.card?.last4 == "4242", "subscription decoded")

    check(GrowthErrorPolicy.isRouteMissing(status: 404, code: nil), "404 route missing")
    check(GrowthErrorPolicy.isRouteMissing(status: 400, code: "route_not_found"), "route_not_found missing")
    check(!GrowthErrorPolicy.isRouteMissing(status: 500, code: "internal_error"), "500 not missing route")
}

// 6. Cerin Managed Models & Cerin AI Runtime Branding (decodes real backend local.box object)
do {
    let autoChoice = SessionConfigState.Option.Choice(value: "cerin/auto", name: "Auto", description: nil)
    let coderChoice = SessionConfigState.Option.Choice(value: "cerin/coder", name: "Coder", description: nil)
    let customChoice = SessionConfigState.Option.Choice(value: "cerin/reasoning-xl", name: "XL", description: nil)
    let otherChoice = SessionConfigState.Option.Choice(value: "claude-opus-4-6", name: "Opus", description: "Opus")
    check(autoChoice.isCerinManaged && autoChoice.displayName == "Cerin Auto", "cerin/auto branded")
    check(coderChoice.isCerinManaged && coderChoice.displayName == "Cerin Coder", "cerin/coder branded")
    check(customChoice.isCerinManaged && customChoice.displayName == "Cerin Reasoning Xl", "future cerin tier branded")
    check(!otherChoice.isCerinManaged && otherChoice.displayName == "Opus", "non-cerin model unchanged")

    let runtimeJSON = """
    {
      "id": "local_u1_box1_opencode",
      "provider": "opencode",
      "label": "OpenCode",
      "status": "active",
      "kind": "local",
      "local": {
        "ownerUserId": "u1",
        "deviceId": "box1",
        "deviceLabel": "Computer 1",
        "signedIn": true,
        "box": { "provider": "fly" }
      }
    }
    """
    let cerinBoxOpenCode = try decoder.decode(RuntimeInstance.self, from: Data(runtimeJSON.utf8))
    check(cerinBoxOpenCode.local?.box?.provider == "fly", "local.box object decoded")
    check(cerinBoxOpenCode.isCerinAI && cerinBoxOpenCode.providerName == "Cerin AI", "Cerin Box OpenCode branded Cerin AI")
    check(SelectorBox.agentName(cerinBoxOpenCode) == "Cerin AI", "SelectorBox names Cerin Box OpenCode Cerin AI")

    let deepScan = GrowthPromptBuilder.brandKitDeepScanPrompt(url: "https://cerin.ai", companyName: "Cerin", dashboardId: "dash_1")
    check(deepScan.contains("https://cerin.ai") && deepScan.contains("PATCH /teams/$TEAM_ID/business-context") && deepScan.contains("dash_1"), "deep scan prompt instructs live browser audit")
    let sanitized = GrowthPromptBuilder.sanitizeInternalToolNames("1. Run research (ScrapeCreators) and sync (Composio).")
    check(!sanitized.lowercased().contains("scrapecreators") && !sanitized.lowercased().contains("composio"), "internal tool names stripped from prompts")
}

print("GrowthTests passed")
    }
}
