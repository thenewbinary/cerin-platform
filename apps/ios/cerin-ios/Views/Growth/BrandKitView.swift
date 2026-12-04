import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

/// Hands-off Brand Kit & Business Context screen: 1-URL Bot Quick Setup + visual Brand Board.
/// Manual form editing lives behind the toolbar `Edit` sheet so setup stays hands-off.
struct BrandKitView: View {
    @Environment(GrowthStore.self) private var growth
    var onLaunchPrompt: ((String) -> Void)? = nil
    /// Starts the Bot conversation immediately without stopping at an unsent draft.
    var onAutoStartPrompt: ((String) -> Void)? = nil

    @State private var quickUrl = ""
    @State private var showQuickSetup = false
    @State private var showEditor = false
    @State private var logoBackdrop: LogoBackdrop = .light
    @State private var copiedHex: String?
    @State private var statusNotice: String?

    private enum LogoBackdrop: String, CaseIterable, Identifiable {
        case light, dark, neutral
        var id: String { rawValue }
    }

    private var context: BusinessContext? { growth.businessContext }

    private var hasConfiguredBrand: Bool {
        guard let ctx = context else { return false }
        if ctx.companyName?.trimmedNilIfEmpty != nil { return true }
        if ctx.tagline?.trimmedNilIfEmpty != nil { return true }
        if ctx.overview?.trimmedNilIfEmpty != nil { return true }
        if ctx.brandKit?.logoUrl?.trimmedNilIfEmpty != nil { return true }
        if !(ctx.brandKit?.colors?.displaySwatches.isEmpty ?? true) { return true }
        return false
    }

    private var quickSetupVisible: Bool {
        showQuickSetup || !hasConfiguredBrand
    }

    var body: some View {
        List {
            if quickSetupVisible {
                quickSetupSection
            }

            if let result = growth.lastBootstrapResult {
                bootstrapReadySection(result)
            }

            if let ctx = context, hasConfiguredBrand {
                brandIdentitySection(ctx)
                brandVisualsSection(ctx)
                voiceAndAudienceSection(ctx)
                businessDetailsSection(ctx)
                botActionsSection(ctx)
            } else if !growth.loadingBusiness {
                emptyGuidanceSection
            }

            if let error = growth.businessError {
                Section {
                    Text(error)
                        .font(.callout)
                        .foregroundStyle(.red)
                }
                .listRowBackground(Theme.surface)
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle("Brand Kit")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                if hasConfiguredBrand {
                    Button {
                        withAnimation { showQuickSetup.toggle() }
                    } label: {
                        LucideIcon("globe", size: 17)
                    }
                    .accessibilityLabel("Scan website URL")
                }
                Button("Edit") {
                    showEditor = true
                }
                .disabled(!growth.businessLoaded || growth.loadingBusiness)
            }
        }
        .refreshable {
            await growth.loadBusinessContext()
            seedQuickURL()
        }
        .task(id: growth.teamId) {
            if !growth.loadingBusiness {
                await growth.loadBusinessContext()
            }
            seedQuickURL()
        }
        .onChange(of: growth.businessContext?.websiteUrl) { _, _ in
            seedQuickURL()
        }
        .sheet(isPresented: $showEditor) {
            BrandKitEditorSheet(
                initial: growth.businessContext ?? BusinessContext(),
                onSaved: {
                    statusNotice = String(localized: "Saved Brand Kit.")
                }
            )
            .environment(growth)
        }
    }

    // MARK: - 1-URL Hands-Off Quick Setup

    private var quickSetupSection: some View {
        Section {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 8) {
                    LucideIcon("sparkles", size: 16)
                        .foregroundStyle(Theme.heading)
                    Text("Hands-Off Brand Setup")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.heading)
                }

                Text("Paste your website URL. Cerin Bot visits the live site, inspects your design, colors, fonts, voice, and offer, and builds your Brand Kit for you.")
                    .font(.caption)
                    .foregroundStyle(Theme.muted)

                TextField("https://yourcompany.com", text: $quickUrl)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .submitLabel(.go)
                    .onSubmit {
                        if quickUrl.trimmedNilIfEmpty != nil, !growth.bootstrapping {
                            runBotQuickSetup()
                        }
                    }
                    .padding(.horizontal, 12)
                    .frame(height: 44)
                    .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 10))

                Button {
                    runBotQuickSetup()
                } label: {
                    HStack(spacing: 8) {
                        if growth.bootstrapping {
                            ProgressView()
                                .controlSize(.small)
                                .tint(Theme.muted)
                        } else {
                            LucideIcon("sparkles", size: 15)
                        }
                        Text(growth.bootstrapping
                             ? "Setting up…"
                             : ((onAutoStartPrompt != nil || onLaunchPrompt != nil) ? "Set up with Cerin Bot" : "Quick Setup"))
                            .font(.subheadline.weight(.semibold))
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(DesignPrimaryButtonStyle(minimumHeight: 44))
                .disabled(quickUrl.trimmedNilIfEmpty == nil || growth.bootstrapping)

                if onAutoStartPrompt != nil || onLaunchPrompt != nil {
                    Button {
                        runMetadataOnlyBootstrap()
                    } label: {
                        Text("Import link preview only")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(Theme.muted)
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.plain)
                    .padding(.top, 2)
                    .disabled(quickUrl.trimmedNilIfEmpty == nil || growth.bootstrapping)
                }

                if let statusNotice {
                    Text(statusNotice)
                        .font(.caption)
                        .foregroundStyle(Theme.success)
                }
            }
            .padding(.vertical, 6)
        }
        .listRowBackground(Theme.surface)
    }

    private func bootstrapReadySection(_ result: BootstrapBusinessResult) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    LucideIcon("circle-check", size: 16)
                        .foregroundStyle(Theme.success)
                    Text("Brand Kit seeded")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.heading)
                }
                Text(result.createdDashboard
                     ? "Created your Social Command Center and saved initial website metadata."
                     : "Updated your workspace Brand Kit from website metadata.")
                    .font(.caption)
                    .foregroundStyle(Theme.muted)

                if onLaunchPrompt != nil {
                    Button {
                        let prompt = GrowthPromptBuilder.sanitizeInternalToolNames(result.growthBotMissionPrompt)
                        onLaunchPrompt?(prompt.isEmpty
                            ? GrowthPromptBuilder.defaultGrowthBotMissionPrompt(context: result.context ?? context)
                            : prompt)
                    } label: {
                        HStack(spacing: 8) {
                            LucideIcon("sparkles", size: 15)
                            Text("Launch Growth Bot")
                                .font(.subheadline.weight(.semibold))
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(DesignPrimaryButtonStyle(minimumHeight: 42))
                }
            }
            .padding(.vertical, 4)
        }
        .listRowBackground(Theme.surface)
    }

    // MARK: - Visual Brand Board

    private func brandIdentitySection(_ ctx: BusinessContext) -> some View {
        let logoURL = ctx.brandKit?.logoUrl?.trimmedNilIfEmpty.flatMap(URL.init(string:))
        return Section {
            VStack(alignment: .leading, spacing: 12) {
                if let logoURL {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text("Logo")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(Theme.muted)
                            Spacer()
                            Picker("Backdrop", selection: $logoBackdrop) {
                                Text("Light").tag(LogoBackdrop.light)
                                Text("Dark").tag(LogoBackdrop.dark)
                                Text("Neutral").tag(LogoBackdrop.neutral)
                            }
                            .pickerStyle(.segmented)
                            .frame(width: 190)
                        }
                        ZStack {
                            RoundedRectangle(cornerRadius: 12)
                                .fill(backdropColor)
                                .frame(height: 84)
                            AsyncImage(url: logoURL) { phase in
                                switch phase {
                                case .success(let image):
                                    image.resizable().scaledToFit().padding(14)
                                case .failure:
                                    LucideIcon("image", size: 24).foregroundStyle(Theme.muted)
                                default:
                                    ProgressView()
                                }
                            }
                            .frame(height: 68)
                        }
                    }
                }

                VStack(alignment: .leading, spacing: 4) {
                    if let name = ctx.companyName?.trimmedNilIfEmpty {
                        Text(name)
                            .font(.title3.weight(.semibold))
                            .foregroundStyle(Theme.heading)
                    }
                    if let site = ctx.websiteUrl?.trimmedNilIfEmpty {
                        Text(site)
                            .font(.caption)
                            .foregroundStyle(Theme.link)
                            .lineLimit(1)
                    }
                    if let tagline = ctx.tagline?.trimmedNilIfEmpty {
                        Text(tagline)
                            .font(.subheadline)
                            .foregroundStyle(Theme.heading)
                            .padding(.top, 2)
                    }
                    if let overview = ctx.overview?.trimmedNilIfEmpty {
                        Text(overview)
                            .font(.caption)
                            .foregroundStyle(Theme.body)
                            .padding(.top, 2)
                    }
                }
            }
            .padding(.vertical, 6)
        } header: {
            Text("Brand Board")
        }
        .listRowBackground(Theme.surface)
    }

    @ViewBuilder
    private func brandVisualsSection(_ ctx: BusinessContext) -> some View {
        let swatches = ctx.brandKit?.colors?.displaySwatches ?? []
        let headingFont = ctx.brandKit?.fonts?.heading?.trimmedNilIfEmpty
        let bodyFont = ctx.brandKit?.fonts?.body?.trimmedNilIfEmpty
        if !swatches.isEmpty || headingFont != nil || bodyFont != nil {
            Section("Palette & typography") {
                VStack(alignment: .leading, spacing: 14) {
                    if !swatches.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Tap a swatch to copy hex")
                                .font(.caption)
                                .foregroundStyle(Theme.muted)
                            LazyVGrid(columns: [GridItem(.adaptive(minimum: 84), spacing: 8)], spacing: 8) {
                                ForEach(swatches) { swatch in
                                    Button {
                                        copyHex(swatch.hex)
                                    } label: {
                                        VStack(alignment: .leading, spacing: 4) {
                                            RoundedRectangle(cornerRadius: 8)
                                                .fill(Color(growthHex: swatch.hex) ?? Theme.sunken)
                                                .frame(height: 44)
                                                .overlay(
                                                    RoundedRectangle(cornerRadius: 8)
                                                        .stroke(Theme.muted.opacity(0.2), lineWidth: 1)
                                                )
                                            Text(swatch.role)
                                                .font(.caption2.weight(.semibold))
                                                .foregroundStyle(Theme.heading)
                                                .lineLimit(1)
                                            Text(copiedHex == swatch.hex ? "Copied" : swatch.hex)
                                                .font(.caption2.monospaced())
                                                .foregroundStyle(copiedHex == swatch.hex ? Theme.success : Theme.muted)
                                                .lineLimit(1)
                                        }
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                    }

                    if headingFont != nil || bodyFont != nil {
                        VStack(alignment: .leading, spacing: 4) {
                            if let headingFont {
                                Text("Heading: \(headingFont)")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(Theme.heading)
                            }
                            if let bodyFont {
                                Text("Body: \(bodyFont)")
                                    .font(.caption)
                                    .foregroundStyle(Theme.body)
                            }
                        }
                    }
                }
                .padding(.vertical, 6)
            }
            .listRowBackground(Theme.surface)
        }
    }

    @ViewBuilder
    private func voiceAndAudienceSection(_ ctx: BusinessContext) -> some View {
        let tone = (ctx.brandKit?.toneOfVoice ?? []).filter { !$0.isEmpty }
        let style = (ctx.brandKit?.visualStyle ?? []).filter { !$0.isEmpty }
        let doSay = (ctx.brandKit?.doSay ?? []).filter { !$0.isEmpty }
        let neverSay = (ctx.brandKit?.neverSay ?? []).filter { !$0.isEmpty }
        let audience = ctx.icp?.audience?.trimmedNilIfEmpty
        if !tone.isEmpty || !style.isEmpty || !doSay.isEmpty || !neverSay.isEmpty || audience != nil {
            Section("Voice & audience") {
                VStack(alignment: .leading, spacing: 10) {
                    if !tone.isEmpty {
                        labeledSummary("Tone", value: tone.joined(separator: " · "))
                    }
                    if !style.isEmpty {
                        labeledSummary("Visual style", value: style.joined(separator: " · "))
                    }
                    if let audience {
                        labeledSummary("Target audience", value: audience)
                    }
                    if !doSay.isEmpty {
                        labeledSummary("Do say", value: doSay.prefix(3).joined(separator: "; "))
                    }
                    if !neverSay.isEmpty {
                        labeledSummary("Never say", value: neverSay.prefix(3).joined(separator: "; "))
                    }
                }
                .padding(.vertical, 4)
            }
            .listRowBackground(Theme.surface)
        }
    }

    @ViewBuilder
    private func businessDetailsSection(_ ctx: BusinessContext) -> some View {
        let products = ctx.products ?? []
        let handles = ctx.socialHandles ?? []
        let competitors = ctx.competitors ?? []
        let assets = ctx.assets ?? []
        if !products.isEmpty || !handles.isEmpty || !competitors.isEmpty || !assets.isEmpty {
            Section("Business context") {
                if !products.isEmpty {
                    summaryCountRow(title: "Products & offers", detail: products.map(\.name).prefix(3).joined(separator: ", "), count: products.count)
                }
                if !handles.isEmpty {
                    summaryCountRow(title: "Social handles", detail: handles.map(\.handle).prefix(3).joined(separator: ", "), count: handles.count)
                }
                if !competitors.isEmpty {
                    summaryCountRow(title: "Competitors", detail: competitors.map(\.name).prefix(3).joined(separator: ", "), count: competitors.count)
                }
                if !assets.isEmpty {
                    summaryCountRow(title: "Brand assets", detail: assets.map(\.name).prefix(3).joined(separator: ", "), count: assets.count)
                }
            }
            .listRowBackground(Theme.surface)
        }
    }

    @ViewBuilder
    private func botActionsSection(_ ctx: BusinessContext) -> some View {
        if onLaunchPrompt != nil {
            Section {
                VStack(spacing: 10) {
                    Button {
                        launchGrowthBot()
                    } label: {
                        HStack(spacing: 8) {
                            LucideIcon("sparkles", size: 15)
                            Text("Launch Growth Bot")
                                .font(.subheadline.weight(.semibold))
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(DesignPrimaryButtonStyle(minimumHeight: 42))

                    if let site = ctx.websiteUrl?.trimmedNilIfEmpty {
                        Button {
                            let prompt = GrowthPromptBuilder.brandKitDeepScanPrompt(
                                url: site,
                                companyName: ctx.companyName,
                                dashboardId: growth.lastBootstrapResult?.dashboard?.id
                            )
                            if let onAutoStartPrompt {
                                onAutoStartPrompt(prompt)
                            } else {
                                onLaunchPrompt?(prompt)
                            }
                        } label: {
                            HStack(spacing: 8) {
                                LucideIcon("globe", size: 14)
                                Text("Deep-scan site with Cerin Bot")
                                    .font(.subheadline.weight(.medium))
                            }
                            .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.bordered)
                    }
                }
                .padding(.vertical, 4)
            }
            .listRowBackground(Theme.surface)
        }
    }

    private var emptyGuidanceSection: some View {
        Section {
            HStack(alignment: .top, spacing: 10) {
                LucideIcon("globe", size: 16)
                    .foregroundStyle(Theme.muted)
                    .padding(.top, 2)
                VStack(alignment: .leading, spacing: 4) {
                    Text("No forms required")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.heading)
                    Text("Enter your website URL above and let Cerin Bot read your live pages and fill in your brand tokens automatically. You can fine-tune any field later from Edit.")
                        .font(.caption)
                        .foregroundStyle(Theme.muted)
                }
            }
            .padding(.vertical, 4)
        }
        .listRowBackground(Theme.surface)
    }

    // MARK: - Helpers & Actions

    private func labeledSummary(_ title: LocalizedStringKey, value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(Theme.muted)
            Text(value)
                .font(.subheadline)
                .foregroundStyle(Theme.heading)
        }
    }

    private func summaryCountRow(title: LocalizedStringKey, detail: String, count: Int) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Theme.heading)
                Text(detail)
                    .font(.caption)
                    .foregroundStyle(Theme.muted)
                    .lineLimit(1)
            }
            Spacer()
            Text("\(count)")
                .font(.caption.weight(.semibold).monospacedDigit())
                .foregroundStyle(Theme.muted)
                .padding(.horizontal, 8)
                .padding(.vertical, 3)
                .background(Theme.sunken, in: Capsule())
        }
    }

    private var backdropColor: Color {
        switch logoBackdrop {
        case .light: return .white
        case .dark: return Color(red: 0.11, green: 0.11, blue: 0.12)
        case .neutral: return Theme.sunken
        }
    }

    private func seedQuickURL() {
        if quickUrl.isEmpty, let site = growth.businessContext?.websiteUrl?.trimmedNilIfEmpty {
            quickUrl = site
        }
    }

    /// Hands-off 1-URL setup: seeds baseline metadata + Social Command Center, then launches
    /// Cerin Bot to actually browse and inspect the live rendered page like Open Design.
    private func runBotQuickSetup() {
        guard let url = quickUrl.trimmedNilIfEmpty else { return }
        statusNotice = nil
        Task {
            let result = await growth.bootstrap(
                url: url,
                channels: ["tiktok", "instagram", "x"],
                createSocialDashboard: true
            )
            if let start = onAutoStartPrompt ?? onLaunchPrompt {
                showQuickSetup = false
                let prompt = GrowthPromptBuilder.brandKitDeepScanPrompt(
                    url: result?.context?.websiteUrl ?? url,
                    companyName: result?.context?.companyName ?? context?.companyName,
                    dashboardId: result?.dashboard?.id
                )
                start(prompt)
            } else if result != nil {
                showQuickSetup = false
                statusNotice = String(localized: "Brand Kit ready.")
            }
        }
    }

    private func runMetadataOnlyBootstrap() {
        guard let url = quickUrl.trimmedNilIfEmpty else { return }
        statusNotice = nil
        Task {
            if await growth.bootstrap(
                url: url,
                channels: ["tiktok", "instagram", "x"],
                createSocialDashboard: true
            ) != nil {
                showQuickSetup = false
                statusNotice = String(localized: "Imported website metadata.")
            }
        }
    }

    private func launchGrowthBot() {
        if let raw = growth.lastBootstrapResult?.growthBotMissionPrompt {
            let sanitized = GrowthPromptBuilder.sanitizeInternalToolNames(raw)
            if !sanitized.isEmpty {
                onLaunchPrompt?(sanitized)
                return
            }
        }
        onLaunchPrompt?(GrowthPromptBuilder.defaultGrowthBotMissionPrompt(context: context))
    }

    private func copyHex(_ hex: String) {
        #if canImport(UIKit)
        UIPasteboard.general.string = hex
        #endif
        copiedHex = hex
        Task {
            try? await Task.sleep(for: .seconds(1.5))
            if copiedHex == hex { copiedHex = nil }
        }
    }
}

// MARK: - Progressive Disclosure Editor Sheet

private struct BrandKitEditorSheet: View {
    @Environment(GrowthStore.self) private var growth
    @Environment(\.dismiss) private var dismiss

    @State private var draft: BusinessContext
    let onSaved: () -> Void

    @State private var showAddProduct = false
    @State private var showAddHandle = false
    @State private var showAddCompetitor = false
    @State private var showAddAsset = false

    init(initial: BusinessContext, onSaved: @escaping () -> Void) {
        _draft = State(initialValue: initial)
        self.onSaved = onSaved
    }

    var body: some View {
        NavigationStack {
            List {
                if let error = growth.businessError {
                    Section {
                        Text(error)
                            .font(.callout)
                            .foregroundStyle(.red)
                    }
                    .listRowBackground(Theme.surface)
                }

                Section("Identity") {
                    TextField("Company name", text: optionalBinding(\.companyName))
                    TextField("Website URL", text: optionalBinding(\.websiteUrl))
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                    TextField("Tagline", text: optionalBinding(\.tagline))
                    TextField("Business overview", text: optionalBinding(\.overview), axis: .vertical)
                        .lineLimit(3...8)
                }
                .listRowBackground(Theme.surface)

                Section("Colors, logo & fonts") {
                    TextField("Logo URL", text: brandKitBinding(\.logoUrl))
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                    colorInputRow("Primary", text: colorBinding(\.primary))
                    colorInputRow("Secondary", text: colorBinding(\.secondary))
                    colorInputRow("Accent", text: colorBinding(\.accent))
                    colorInputRow("Background", text: colorBinding(\.background))
                    colorInputRow("Text", text: colorBinding(\.text))
                    TextField("Extra palette (#hex, comma-separated)", text: colorPaletteBinding)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    TextField("Heading font", text: fontBinding(\.heading))
                    TextField("Body font", text: fontBinding(\.body))
                }
                .listRowBackground(Theme.surface)

                Section("Voice & visual style") {
                    TextField("Tone of voice (comma-separated)", text: brandListBinding(\.toneOfVoice), axis: .vertical)
                        .lineLimit(2...4)
                    TextField("Visual style (comma-separated)", text: brandListBinding(\.visualStyle), axis: .vertical)
                        .lineLimit(2...4)
                    TextField("Do say (one per line)", text: brandLinesBinding(\.doSay), axis: .vertical)
                        .lineLimit(2...5)
                    TextField("Never say (one per line)", text: brandLinesBinding(\.neverSay), axis: .vertical)
                        .lineLimit(2...5)
                }
                .listRowBackground(Theme.surface)

                Section("Ideal customer profile") {
                    TextField("Target audience", text: icpAudienceBinding, axis: .vertical)
                        .lineLimit(2...4)
                    TextField("Pain points (one per line)", text: icpLinesBinding(\.painPoints), axis: .vertical)
                        .lineLimit(2...5)
                    TextField("Buying triggers (one per line)", text: icpLinesBinding(\.buyingTriggers), axis: .vertical)
                        .lineLimit(2...5)
                }
                .listRowBackground(Theme.surface)

                Section("Products & offers") {
                    let items = draft.products ?? []
                    ForEach(items) { item in
                        VStack(alignment: .leading, spacing: 2) {
                            HStack {
                                Text(item.name).font(.subheadline.weight(.medium))
                                Spacer()
                                if let price = item.price?.trimmedNilIfEmpty {
                                    Text(price).font(.caption).foregroundStyle(Theme.muted)
                                }
                            }
                            if let summary = item.summary?.trimmedNilIfEmpty {
                                Text(summary).font(.caption).foregroundStyle(Theme.muted).lineLimit(2)
                            }
                        }
                    }
                    .onDelete { offsets in
                        var list = draft.products ?? []
                        list.remove(atOffsets: offsets)
                        draft.products = list
                    }
                    Button { showAddProduct = true } label: {
                        Label { Text("Add product") } icon: { LucideIcon("plus") }
                    }
                }
                .listRowBackground(Theme.surface)

                Section("Social handles") {
                    let items = draft.socialHandles ?? []
                    ForEach(items) { item in
                        HStack {
                            Text(GrowthPromptBuilder.platformLabel(item.platform))
                                .font(.subheadline.weight(.medium))
                            Spacer()
                            Text(item.handle)
                                .font(.subheadline)
                                .foregroundStyle(Theme.muted)
                        }
                    }
                    .onDelete { offsets in
                        var list = draft.socialHandles ?? []
                        list.remove(atOffsets: offsets)
                        draft.socialHandles = list
                    }
                    Button { showAddHandle = true } label: {
                        Label { Text("Add social handle") } icon: { LucideIcon("plus") }
                    }
                }
                .listRowBackground(Theme.surface)

                Section("Competitors") {
                    let items = draft.competitors ?? []
                    ForEach(items) { item in
                        VStack(alignment: .leading, spacing: 2) {
                            HStack {
                                Text(item.name).font(.subheadline.weight(.medium))
                                Spacer()
                                if let handle = item.handle?.trimmedNilIfEmpty {
                                    Text(handle).font(.caption).foregroundStyle(Theme.muted)
                                }
                            }
                            if let notes = item.notes?.trimmedNilIfEmpty {
                                Text(notes).font(.caption).foregroundStyle(Theme.muted).lineLimit(2)
                            }
                        }
                    }
                    .onDelete { offsets in
                        var list = draft.competitors ?? []
                        list.remove(atOffsets: offsets)
                        draft.competitors = list
                    }
                    Button { showAddCompetitor = true } label: {
                        Label { Text("Add competitor") } icon: { LucideIcon("plus") }
                    }
                }
                .listRowBackground(Theme.surface)

                Section("Brand assets") {
                    let items = draft.assets ?? []
                    ForEach(items) { item in
                        VStack(alignment: .leading, spacing: 2) {
                            HStack {
                                Text(item.name).font(.subheadline.weight(.medium))
                                Spacer()
                                Text(item.kind.rawValue.capitalized)
                                    .font(.caption2.weight(.semibold))
                                    .foregroundStyle(Theme.muted)
                                    .padding(.horizontal, 7)
                                    .padding(.vertical, 2)
                                    .background(Theme.sunken, in: Capsule())
                            }
                            Text(item.url)
                                .font(.caption)
                                .foregroundStyle(Theme.muted)
                                .lineLimit(1)
                        }
                    }
                    .onDelete { offsets in
                        var list = draft.assets ?? []
                        list.remove(atOffsets: offsets)
                        draft.assets = list
                    }
                    Button { showAddAsset = true } label: {
                        Label { Text("Add brand asset") } icon: { LucideIcon("plus") }
                    }
                }
                .listRowBackground(Theme.surface)
            }
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .navigationTitle("Edit Brand Kit")
            .navigationBarTitleDisplayMode(.inline)
            .onAppear { growth.businessError = nil }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button {
                        Task {
                            if await growth.saveBusinessContext(draft) {
                                onSaved()
                                dismiss()
                            }
                        }
                    } label: {
                        if growth.savingBusiness {
                            ProgressView().controlSize(.small)
                        } else {
                            Text("Save").fontWeight(.semibold)
                        }
                    }
                    .disabled(growth.savingBusiness)
                }
            }
        }
        .sheet(isPresented: $showAddProduct) {
            AddBusinessProductSheet { product in
                var list = draft.products ?? []
                list.append(product)
                draft.products = list
            }
        }
        .sheet(isPresented: $showAddHandle) {
            AddSocialHandleSheet { handle in
                var list = draft.socialHandles ?? []
                list.append(handle)
                draft.socialHandles = list
            }
        }
        .sheet(isPresented: $showAddCompetitor) {
            AddCompetitorSheet { competitor in
                var list = draft.competitors ?? []
                list.append(competitor)
                draft.competitors = list
            }
        }
        .sheet(isPresented: $showAddAsset) {
            AddBusinessAssetSheet { asset in
                var list = draft.assets ?? []
                list.append(asset)
                draft.assets = list
            }
        }
    }

    private func colorInputRow(_ label: LocalizedStringKey, text: Binding<String>) -> some View {
        HStack(spacing: 10) {
            RoundedRectangle(cornerRadius: 6)
                .fill(Color(growthHex: text.wrappedValue) ?? Theme.sunken)
                .frame(width: 24, height: 24)
                .overlay(RoundedRectangle(cornerRadius: 6).stroke(Theme.muted.opacity(0.25), lineWidth: 1))
            Text(label)
                .font(.subheadline)
                .foregroundStyle(Theme.heading)
                .frame(width: 92, alignment: .leading)
            TextField("#000000", text: text)
                .font(.subheadline.monospaced())
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .multilineTextAlignment(.trailing)
        }
    }

    // MARK: - Bindings

    private func optionalBinding(_ keyPath: WritableKeyPath<BusinessContext, String?>) -> Binding<String> {
        Binding(
            get: { draft[keyPath: keyPath] ?? "" },
            set: { draft[keyPath: keyPath] = $0 }
        )
    }

    private func brandKitBinding(_ keyPath: WritableKeyPath<BrandKit, String?>) -> Binding<String> {
        Binding(
            get: { draft.brandKit?[keyPath: keyPath] ?? "" },
            set: {
                var kit = draft.brandKit ?? BrandKit()
                kit[keyPath: keyPath] = $0
                draft.brandKit = kit
            }
        )
    }

    private func colorBinding(_ keyPath: WritableKeyPath<BrandColors, String?>) -> Binding<String> {
        Binding(
            get: { draft.brandKit?.colors?[keyPath: keyPath] ?? "" },
            set: {
                var kit = draft.brandKit ?? BrandKit()
                var colors = kit.colors ?? BrandColors()
                colors[keyPath: keyPath] = $0
                kit.colors = colors
                draft.brandKit = kit
            }
        )
    }

    private var colorPaletteBinding: Binding<String> {
        Binding(
            get: { (draft.brandKit?.colors?.palette ?? []).joined(separator: ", ") },
            set: {
                var kit = draft.brandKit ?? BrandKit()
                var colors = kit.colors ?? BrandColors()
                colors.palette = $0.split(separator: ",").map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                kit.colors = colors
                draft.brandKit = kit
            }
        )
    }

    private func fontBinding(_ keyPath: WritableKeyPath<BrandFonts, String?>) -> Binding<String> {
        Binding(
            get: { draft.brandKit?.fonts?[keyPath: keyPath] ?? "" },
            set: {
                var kit = draft.brandKit ?? BrandKit()
                var fonts = kit.fonts ?? BrandFonts()
                fonts[keyPath: keyPath] = $0
                kit.fonts = fonts
                draft.brandKit = kit
            }
        )
    }

    private func brandListBinding(_ keyPath: WritableKeyPath<BrandKit, [String]?>) -> Binding<String> {
        Binding(
            get: { (draft.brandKit?[keyPath: keyPath] ?? []).joined(separator: ", ") },
            set: {
                var kit = draft.brandKit ?? BrandKit()
                kit[keyPath: keyPath] = $0.split(separator: ",").map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                draft.brandKit = kit
            }
        )
    }

    private func brandLinesBinding(_ keyPath: WritableKeyPath<BrandKit, [String]?>) -> Binding<String> {
        Binding(
            get: { (draft.brandKit?[keyPath: keyPath] ?? []).joined(separator: "\n") },
            set: {
                var kit = draft.brandKit ?? BrandKit()
                kit[keyPath: keyPath] = $0.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                draft.brandKit = kit
            }
        )
    }

    private var icpAudienceBinding: Binding<String> {
        Binding(
            get: { draft.icp?.audience ?? "" },
            set: {
                var icp = draft.icp ?? BusinessICP()
                icp.audience = $0
                draft.icp = icp
            }
        )
    }

    private func icpLinesBinding(_ keyPath: WritableKeyPath<BusinessICP, [String]?>) -> Binding<String> {
        Binding(
            get: { (draft.icp?[keyPath: keyPath] ?? []).joined(separator: "\n") },
            set: {
                var icp = draft.icp ?? BusinessICP()
                icp[keyPath: keyPath] = $0.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                draft.icp = icp
            }
        )
    }
}

// MARK: - Item Creation Sheets

private struct AddBusinessProductSheet: View {
    let onAdd: (BusinessProduct) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var price = ""
    @State private var url = ""
    @State private var summary = ""

    var body: some View {
        NavigationStack {
            Form {
                TextField("Product name", text: $name)
                TextField("Price (optional)", text: $price)
                TextField("URL (optional)", text: $url)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                TextField("Summary (optional)", text: $summary, axis: .vertical)
                    .lineLimit(2...5)
            }
            .navigationTitle("Add product")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") {
                        onAdd(BusinessProduct(
                            name: name.trimmingCharacters(in: .whitespacesAndNewlines),
                            summary: summary.trimmedNilIfEmpty,
                            price: price.trimmedNilIfEmpty,
                            url: url.trimmedNilIfEmpty
                        ))
                        dismiss()
                    }
                    .disabled(name.trimmedNilIfEmpty == nil)
                }
            }
        }
        .presentationDetents([.medium])
    }
}

private struct AddSocialHandleSheet: View {
    let onAdd: (BusinessSocialHandle) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var platform = "instagram"
    @State private var handle = ""
    @State private var url = ""

    var body: some View {
        NavigationStack {
            Form {
                Picker("Platform", selection: $platform) {
                    ForEach(GrowthPromptBuilder.knownChannels, id: \.self) { slug in
                        Text(GrowthPromptBuilder.platformLabel(slug)).tag(slug)
                    }
                }
                TextField("Handle (e.g. @cerin)", text: $handle)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                TextField("Profile URL (optional)", text: $url)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
            }
            .navigationTitle("Add social handle")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") {
                        onAdd(BusinessSocialHandle(
                            platform: platform,
                            handle: handle.trimmingCharacters(in: .whitespacesAndNewlines),
                            url: url.trimmedNilIfEmpty
                        ))
                        dismiss()
                    }
                    .disabled(handle.trimmedNilIfEmpty == nil)
                }
            }
        }
        .presentationDetents([.medium])
    }
}

private struct AddCompetitorSheet: View {
    let onAdd: (BusinessCompetitor) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var handle = ""
    @State private var url = ""
    @State private var notes = ""

    var body: some View {
        NavigationStack {
            Form {
                TextField("Competitor name", text: $name)
                TextField("Handle (optional)", text: $handle)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                TextField("Website URL (optional)", text: $url)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                TextField("Notes (optional)", text: $notes, axis: .vertical)
                    .lineLimit(2...4)
            }
            .navigationTitle("Add competitor")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") {
                        onAdd(BusinessCompetitor(
                            name: name.trimmingCharacters(in: .whitespacesAndNewlines),
                            url: url.trimmedNilIfEmpty,
                            handle: handle.trimmedNilIfEmpty,
                            notes: notes.trimmedNilIfEmpty
                        ))
                        dismiss()
                    }
                    .disabled(name.trimmedNilIfEmpty == nil)
                }
            }
        }
        .presentationDetents([.medium])
    }
}

private struct AddBusinessAssetSheet: View {
    let onAdd: (BusinessAsset) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var kind: BusinessAssetKind = .reference
    @State private var url = ""
    @State private var notes = ""

    var body: some View {
        NavigationStack {
            Form {
                TextField("Asset name", text: $name)
                Picker("Kind", selection: $kind) {
                    Text("Logo").tag(BusinessAssetKind.logo)
                    Text("Product").tag(BusinessAssetKind.product)
                    Text("Reference").tag(BusinessAssetKind.reference)
                    Text("Document").tag(BusinessAssetKind.doc)
                }
                TextField("Asset URL", text: $url)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                TextField("Notes (optional)", text: $notes, axis: .vertical)
                    .lineLimit(2...4)
            }
            .navigationTitle("Add brand asset")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") {
                        onAdd(BusinessAsset(
                            name: name.trimmingCharacters(in: .whitespacesAndNewlines),
                            kind: kind,
                            url: url.trimmingCharacters(in: .whitespacesAndNewlines),
                            notes: notes.trimmedNilIfEmpty
                        ))
                        dismiss()
                    }
                    .disabled(name.trimmedNilIfEmpty == nil || url.trimmedNilIfEmpty == nil)
                }
            }
        }
        .presentationDetents([.medium])
    }
}
