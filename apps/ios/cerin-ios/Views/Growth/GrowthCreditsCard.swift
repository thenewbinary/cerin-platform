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
                VStack(alignment: .leading, spacing: 4) {
                    ProgressView(value: credits.remainingFraction)
                        .tint(credits.remainingFraction > 0.2 ? Theme.success : Theme.attention)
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
            return String(localized: "Model Router credits, growth rails, and workspace tools")
        }
        let credits = overview.modelRouter
        if credits.enabled {
            return String(localized: "\(overview.rails.enabledCount) of 4 growth rails active")
        }
        return String(localized: "Included with workspace · \(overview.rails.enabledCount) of 4 growth rails active")
    }
}

/// Detailed Growth Credits, Model Router usage, and Workspace Rails screen.
struct GrowthOverviewView: View {
    @Environment(GrowthStore.self) private var growth
    var onLaunchPrompt: ((String) -> Void)? = nil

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

            if let overview = growth.overview {
                Section("Growth rails") {
                    railRow(title: "Social intelligence", detail: "Competitor & outlier discovery", active: overview.rails.socialIntel)
                    railRow(title: "Treg campaigns", detail: "Lifecycle & outbound workflows", active: overview.rails.treg)
                    railRow(title: "Phonic voice", detail: "AI voice calls & qualification", active: overview.rails.phonicVoice)
                    railRow(title: "Open Commerce", detail: "Storefront & catalog tools", active: overview.rails.openCommerce)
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
                        BrandKitView(onLaunchPrompt: onLaunchPrompt)
                    } label: {
                        Label { Text("Brand Kit & Business Context") } icon: { LucideIcon("sparkles") }
                    }
                    NavigationLink {
                        SocialStudioView(onLaunchPrompt: onLaunchPrompt)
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
        }
        .task {
            if growth.overview == nil {
                await growth.loadOverview()
            }
        }
    }

    @ViewBuilder
    private func creditsCard(_ credits: ModelRouterCredits) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                if credits.enabled {
                    Text(ModelRouterCredits.formatUSD(credits.remainingUsd))
                        .font(.title.weight(.bold).monospacedDigit())
                        .foregroundStyle(Theme.heading)
                    Text("remaining")
                        .font(.subheadline)
                        .foregroundStyle(Theme.muted)
                } else {
                    Text("Included with workspace")
                        .font(.headline)
                        .foregroundStyle(Theme.heading)
                }
                Spacer()
                Text(credits.enabled ? "Active" : "Standard")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(credits.enabled ? Theme.success : Theme.muted)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background((credits.enabled ? Theme.success : Theme.muted).opacity(0.14), in: Capsule())
            }

            if credits.enabled {
                ProgressView(value: credits.remainingFraction)
                    .tint(credits.remainingFraction > 0.2 ? Theme.success : Theme.attention)

                HStack(spacing: 16) {
                    creditStat(label: "Granted", value: ModelRouterCredits.formatUSD(credits.grantedUsd))
                    creditStat(label: "Used", value: ModelRouterCredits.formatUSD(credits.usedUsd))
                    creditStat(label: "Remaining", value: ModelRouterCredits.formatUSD(credits.remainingUsd))
                }
            } else {
                Text("Cerin Model Router billing caps are not enabled for this workspace.")
                    .font(.caption)
                    .foregroundStyle(Theme.muted)
            }
        }
        .padding(.vertical, 6)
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
        case "fly": return String(localized: "Fly Machines")
        case "instabox": return String(localized: "Managed Box")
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
