import SwiftUI

/// Compact Growth Credits & Workspace overview row shown inside Account / Plans & Billing.
struct GrowthCreditsSummaryRow: View {
    @Environment(GrowthStore.self) private var growth

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                LucideIcon("circle-dollar-sign", size: 18)
                    .foregroundStyle(Theme.heading)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Growth credits & billing")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.heading)
                    Text(subtitle)
                        .font(.caption)
                        .foregroundStyle(Theme.muted)
                        .lineLimit(2)
                }
                Spacer()
                if growth.loadingOverview && growth.overview == nil {
                    ProgressView().controlSize(.small)
                }
            }

            if let credits = growth.overview?.modelRouter, credits.enabled {
                if credits.grantedUsd > 0 {
                    VStack(alignment: .leading, spacing: 4) {
                        ProgressView(value: credits.remainingFraction)
                            .tint(credits.remainingFraction > 0.15 ? Theme.success : Theme.attention)
                        HStack {
                            Text("\(ModelRouterCredits.formatUSD(credits.remainingUsd)) left")
                                .font(.caption.weight(.medium).monospacedDigit())
                                .foregroundStyle(Theme.heading)
                            Spacer()
                            Text("\(ModelRouterCredits.formatUSD(credits.usedUsd)) of \(ModelRouterCredits.formatUSD(credits.grantedUsd)) used")
                                .font(.caption2.monospacedDigit())
                                .foregroundStyle(Theme.muted)
                        }
                    }
                } else {
                    Text("\(ModelRouterCredits.formatUSD(0)) balance")
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(Theme.muted)
                }
            }
        }
        .padding(.vertical, 4)
        .task {
            if growth.overview == nil, !growth.loadingOverview {
                await growth.loadOverview()
            }
        }
    }

    private var subtitle: String {
        guard let overview = growth.overview else {
            return String(localized: "Model Router credits, Cerin Boxes, and growth tools")
        }
        let credits = overview.modelRouter
        if credits.enabled {
            return String(localized: "\(overview.rails.enabledCount) of 4 growth tools active")
        }
        return String(localized: "Included with workspace · \(overview.rails.enabledCount) of 4 growth tools active")
    }
}

/// Detailed Growth Credits, Stripe Billing / Cerin Boxes Plan, and Workspace Tools screen.
struct GrowthOverviewView: View {
    @Environment(GrowthStore.self) private var growth
    @Environment(AgentStore.self) private var store: AgentStore?
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase
    var onLaunchPrompt: ((String) -> Void)? = nil
    var onAutoStartPrompt: ((String) -> Void)? = nil
    @State private var awaitingBillingReturn = false

    private var hasBilling: Bool {
        growth.boxUsage?.billingUrl?.trimmedNilIfEmpty != nil
    }

    private var isAdmin: Bool {
        store?.selectedTeam?.isAdministrator == true
    }

    private var canManageBilling: Bool {
        hasBilling && isAdmin
    }

    var body: some View {
        List {
            Section {
                if let overview = growth.overview {
                    creditsCard(overview.modelRouter)
                } else if growth.loadingOverview {
                    HStack(spacing: 12) {
                        ProgressView()
                        Text("Loading credits & workspace status…")
                            .font(.callout)
                            .foregroundStyle(Theme.muted)
                    }
                    .padding(.vertical, 8)
                } else {
                    Text(growth.overviewError ?? String(localized: "Growth overview is unavailable right now."))
                        .font(.callout)
                        .foregroundStyle(Theme.muted)
                }
            } header: {
                Text("Cerin AI Credits")
            } footer: {
                Text("Credits cover Cerin Model Router requests across your workspace Bots and growth tasks.")
            }
            .listRowBackground(Theme.surface)

            if let usage = growth.boxUsage {
                cerinBoxesPlanSection(usage)
            } else if growth.loadingBilling {
                Section("Cerin Boxes plan") {
                    HStack(spacing: 12) {
                        ProgressView()
                        Text("Loading plan & billing…")
                            .font(.callout)
                            .foregroundStyle(Theme.muted)
                    }
                }
                .listRowBackground(Theme.surface)
            }

            if let billingError = growth.billingError {
                Section {
                    Text(billingError)
                        .font(.caption)
                        .foregroundStyle(.red)
                }
                .listRowBackground(Theme.surface)
            }

            if let overview = growth.overview {
                Section("Growth tools") {
                    railRow(title: "Social Intel", detail: "Competitor & outlier discovery", active: overview.rails.socialIntel)
                    railRow(title: "Social Publishing", detail: "Scheduled channel delivery", active: overview.rails.treg)
                    railRow(title: "Voice Outreach", detail: "AI voice calls & qualification", active: overview.rails.phonicVoice)
                    railRow(title: "Commerce", detail: "Storefront & catalog tools", active: overview.rails.openCommerce)
                }
                .listRowBackground(Theme.surface)

                Section("Workspace setup") {
                    HStack {
                        Label { Text("Computers provider") } icon: { LucideIcon("monitor") }
                        Spacer()
                        Text(providerLabel(overview.cloudComputerProvider))
                            .font(.subheadline)
                            .foregroundStyle(Theme.muted)
                    }
                    HStack {
                        Label { Text("Brand Kit") } icon: { LucideIcon("sparkles") }
                        Spacer()
                        Text(overview.businessContext.configured
                             ? (overview.businessContext.companyName ?? String(localized: "Configured"))
                             : String(localized: "Not set up"))
                            .font(.subheadline)
                            .foregroundStyle(overview.businessContext.configured ? Theme.success : Theme.muted)
                    }
                }
                .listRowBackground(Theme.surface)
            }

            if let onLaunchPrompt {
                Section("Shortcuts") {
                    NavigationLink {
                        BrandKitView(onLaunchPrompt: onLaunchPrompt, onAutoStartPrompt: onAutoStartPrompt)
                    } label: {
                        Label { Text("Brand Kit & Business Context") } icon: { LucideIcon("sparkles") }
                    }
                    NavigationLink {
                        SocialStudioView(onLaunchPrompt: onLaunchPrompt, onAutoStartPrompt: onAutoStartPrompt)
                    } label: {
                        HStack {
                            Label { Text("Social Studio") } icon: { LucideIcon("panels-top-left") }
                            Spacer()
                            if growth.pendingApprovalCount > 0 {
                                Text("\(growth.pendingApprovalCount)")
                                    .font(.caption.weight(.semibold).monospacedDigit())
                                    .foregroundStyle(.white)
                                    .padding(.horizontal, 7)
                                    .padding(.vertical, 2)
                                    .background(Theme.badge, in: Capsule())
                            }
                        }
                    }
                }
                .listRowBackground(Theme.surface)
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle("Growth & Billing")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable {
            await growth.loadOverview()
            await growth.loadBilling()
        }
        .task(id: growth.teamId) {
            if growth.overview == nil {
                await growth.loadOverview()
            }
            await growth.loadBilling()
        }
        .onChange(of: scenePhase) { _, phase in
            guard phase == .active, awaitingBillingReturn else { return }
            awaitingBillingReturn = false
            Task {
                await growth.loadOverview()
                await growth.loadBilling()
            }
        }
    }

    @ViewBuilder
    private func creditsCard(_ credits: ModelRouterCredits) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .center) {
                if credits.enabled && credits.grantedUsd > 0 {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text(ModelRouterCredits.formatUSD(credits.remainingUsd))
                            .font(.title.weight(.bold).monospacedDigit())
                            .foregroundStyle(Theme.heading)
                        Text("remaining")
                            .font(.subheadline)
                            .foregroundStyle(Theme.muted)
                    }
                } else if credits.enabled {
                    Text("\(ModelRouterCredits.formatUSD(0)) balance")
                        .font(.headline.monospacedDigit())
                        .foregroundStyle(Theme.heading)
                } else {
                    Text("Not configured")
                        .font(.headline)
                        .foregroundStyle(Theme.muted)
                }
                Spacer()
                if credits.enabled && canManageBilling {
                    Menu {
                        ForEach(CreditPackPlan.allCases) { pack in
                            Button("\(pack.formattedAmount) credits") {
                                Task {
                                    if let url = await growth.buyCredits(pack) {
                                        awaitingBillingReturn = true
                                        openURL(url)
                                    }
                                }
                            }
                        }
                    } label: {
                        HStack(spacing: 4) {
                            if growth.openingBilling {
                                ProgressView().controlSize(.mini)
                            }
                            Text("Buy credits")
                                .font(.caption.weight(.semibold))
                            LucideIcon("chevron-down", size: 12)
                        }
                        .foregroundStyle(Theme.canvas)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(Theme.heading, in: Capsule())
                    }
                    .disabled(growth.openingBilling)
                } else {
                    Text(credits.enabled ? "Active" : "Standard")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(credits.enabled ? Theme.success : Theme.muted)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background((credits.enabled ? Theme.success : Theme.muted).opacity(0.14), in: Capsule())
                }
            }

            if credits.enabled && credits.grantedUsd > 0 {
                ProgressView(value: credits.remainingFraction)
                    .tint(credits.remainingFraction > 0.15 ? Theme.success : Theme.attention)

                HStack(spacing: 16) {
                    creditStat(label: "Granted", value: ModelRouterCredits.formatUSD(credits.grantedUsd))
                    creditStat(label: "Used", value: ModelRouterCredits.formatUSD(credits.usedUsd))
                    creditStat(label: "Remaining", value: ModelRouterCredits.formatUSD(credits.remainingUsd))
                }
            } else if !credits.enabled {
                Text("Cerin Model Router billing caps are not enabled for this workspace.")
                    .font(.caption)
                    .foregroundStyle(Theme.muted)
            }
        }
        .padding(.vertical, 6)
    }

    @ViewBuilder
    private func cerinBoxesPlanSection(_ usage: BoxUsageSummary) -> some View {
        let activeTier = BoxPlanTier.matching(vcpus: usage.limitVcpus)
        let billedPlan = growth.billingSummary?.plan
        Section {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(activeTier?.name ?? (usage.limitVcpus.map { "\($0) vCPU" } ?? String(localized: "Unlimited")))
                            .font(.headline)
                            .foregroundStyle(Theme.heading)
                        if let limit = usage.limitVcpus {
                            Text("\(usage.usedVcpus ?? 0) of \(limit) vCPU in use")
                                .font(.caption.monospacedDigit())
                                .foregroundStyle(Theme.muted)
                        }
                    }
                    Spacer()
                    if let status = billedPlan?.status {
                        Text(status.replacingOccurrences(of: "_", with: " ").capitalized)
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(status == "active" ? Theme.success : Theme.attention)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background((status == "active" ? Theme.success : Theme.attention).opacity(0.14), in: Capsule())
                    }
                }

                if let card = billedPlan?.card {
                    Text("\(card.brand.capitalized) ending in \(card.last4)")
                        .font(.caption)
                        .foregroundStyle(Theme.muted)
                }

                if canManageBilling && (usage.subscribed || billedPlan != nil) {
                    Button {
                        Task {
                            if let url = await growth.openBillingPortal() {
                                awaitingBillingReturn = true
                                openURL(url)
                            }
                        }
                    } label: {
                        HStack(spacing: 6) {
                            if growth.openingBilling { ProgressView().controlSize(.small) }
                            Text("Manage billing")
                                .font(.subheadline.weight(.semibold))
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                    .disabled(growth.openingBilling)
                }
            }
            .padding(.vertical, 4)

            if canManageBilling && !usage.subscribed {
                ForEach(BoxPlanTier.catalog) { tier in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            HStack(spacing: 6) {
                                Text(tier.name)
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(Theme.heading)
                                if tier.recommended {
                                    Text("Popular")
                                        .font(.caption2.weight(.semibold))
                                        .foregroundStyle(Theme.success)
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background(Theme.success.opacity(0.14), in: Capsule())
                                }
                            }
                            Text("\(tier.vcpus) vCPU · $\(tier.usdPerMonth)/mo")
                                .font(.caption.monospacedDigit())
                                .foregroundStyle(Theme.muted)
                        }
                        Spacer()
                        Button("Choose") {
                            Task {
                                if let url = await growth.openBoxPlanCheckout(vcpus: tier.vcpus) {
                                    awaitingBillingReturn = true
                                    openURL(url)
                                }
                            }
                        }
                        .font(.caption.weight(.semibold))
                        .buttonStyle(DesignPrimaryButtonStyle(minimumHeight: 32))
                        .disabled(growth.openingBilling)
                    }
                }
            }
        } header: {
            Text("Cerin Boxes plan")
        } footer: {
            Text("Running Cerin Boxes count toward your vCPU limit and auto-suspend after 20 minutes idle. Paused Boxes use 0 vCPU.")
        }
        .listRowBackground(Theme.surface)
    }

    private func creditStat(label: LocalizedStringKey, value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .font(.caption2)
                .foregroundStyle(Theme.muted)
            Text(value)
                .font(.subheadline.weight(.semibold).monospacedDigit())
                .foregroundStyle(Theme.heading)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func railRow(title: LocalizedStringKey, detail: LocalizedStringKey, active: Bool) -> some View {
        HStack(spacing: 12) {
            Circle()
                .fill(active ? Theme.success : Theme.muted.opacity(0.35))
                .frame(width: 8, height: 8)
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Theme.heading)
                Text(detail)
                    .font(.caption)
                    .foregroundStyle(Theme.muted)
            }
            Spacer()
            Text(active ? "Ready" : "Off")
                .font(.caption.weight(.medium))
                .foregroundStyle(active ? Theme.success : Theme.muted)
        }
    }

    private func providerLabel(_ raw: String) -> String {
        switch raw.lowercased() {
        case "fly": return String(localized: "Cerin Boxes")
        case "instabox": return String(localized: "Cloud Box")
        default: return String(localized: "Local only")
        }
    }
}

// MARK: - Shared Growth UI Helpers

extension Color {
    /// Parses `#RRGGBB`, `#RGB`, or `#RRGGBBAA` hex strings used in Brand Kits.
    init?(growthHex: String) {
        let cleaned = growthHex
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "#", with: "")
        guard let value = UInt64(cleaned, radix: 16) else { return nil }
        switch cleaned.count {
        case 3:
            let r = Double((value >> 8) & 0xF) / 15.0
            let g = Double((value >> 4) & 0xF) / 15.0
            let b = Double(value & 0xF) / 15.0
            self.init(red: r, green: g, blue: b)
        case 6:
            let r = Double((value >> 16) & 0xFF) / 255.0
            let g = Double((value >> 8) & 0xFF) / 255.0
            let b = Double(value & 0xFF) / 255.0
            self.init(red: r, green: g, blue: b)
        case 8:
            let r = Double((value >> 24) & 0xFF) / 255.0
            let g = Double((value >> 16) & 0xFF) / 255.0
            let b = Double((value >> 8) & 0xFF) / 255.0
            let a = Double(value & 0xFF) / 255.0
            self.init(red: r, green: g, blue: b, opacity: a)
        default:
            return nil
        }
    }
}
