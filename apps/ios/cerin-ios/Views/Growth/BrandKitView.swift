import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

/// Shared Business Context & Brand Kit editor with 1-URL quick bootstrap and Launch Growth Bot CTA.
struct BrandKitView: View {
    @Environment(GrowthStore.self) private var growth
    var onLaunchPrompt: ((String) -> Void)? = nil

    @State private var draft = BusinessContext()
    @State private var loadedIntoDraft = false
    @State private var quickUrl = ""
    @State private var quickChannels: Set<String> = ["tiktok", "instagram", "x"]
    @State private var createSocialDashboard = true
    @State private var logoBackdrop: LogoBackdrop = .light
    @State private var copiedHex: String?
    @State private var saveNotice: String?

    @State private var showAddProduct = false
    @State private var showAddHandle = false
    @State private var showAddCompetitor = false
    @State private var showAddAsset = false

    private enum LogoBackdrop: String, CaseIterable, Identifiable {
        case light, dark, neutral
        var id: String { rawValue }
    }

    var body: some View {
        List {
            quickSetupSection

            if let result = growth.lastBootstrapResult {
                bootstrapSuccessSection(result)
            }

            brandBoardPreviewSection

            identitySection

            brandTokensSection

            voiceAndMessagingSection

            icpSection

            productsSection

            socialHandlesSection

            competitorsSection

            assetsSection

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
        .navigationTitle("Brand Kit & Business")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                if onLaunchPrompt != nil {
                    Button {
                        launchGrowthBot()
                    } label: {
                        LucideIcon("sparkles", size: 17)
                    }
                    .accessibilityLabel("Launch Growth Bot")
                }
                Button {
                    saveContext()
                } label: {
                    if growth.savingBusiness {
                        ProgressView().controlSize(.small)
                    } else {
                        Text("Save").fontWeight(.semibold)
                    }
                }
                .disabled(!growth.businessLoaded || growth.loadingBusiness || growth.savingBusiness)
            }
        }
        .refreshable {
            await growth.loadBusinessContext()
            syncDraftFromStore(force: true)
        }
        .task(id: growth.teamId) {
            loadedIntoDraft = false
            if !growth.businessLoaded, !growth.loadingBusiness {
                await growth.loadBusinessContext()
            }
            syncDraftFromStore(force: true)
        }
        .onChange(of: growth.businessContext) { _, _ in
            if !loadedIntoDraft { syncDraftFromStore(force: true) }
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

    // MARK: - Sections

    private var quickSetupSection: some View {
        Section {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 8) {
                    LucideIcon("zap", size: 16)
                        .foregroundStyle(Theme.heading)
                    Text("1-URL Quick Bootstrap")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.heading)
                }

                Text("Enter your website URL to extract brand colors, logo, voice, and set up your Social Command Center in one step.")
                    .font(.caption)
                    .foregroundStyle(Theme.muted)

                TextField("https://yourcompany.com", text: $quickUrl)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .padding(.horizontal, 12)
                    .frame(height: 42)
                    .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 10))

                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(["tiktok", "instagram", "youtube", "x", "linkedin"], id: \.self) { slug in
                            let selected = quickChannels.contains(slug)
                            Button {
                                if selected { quickChannels.remove(slug) } else { quickChannels.insert(slug) }
                            } label: {
                                Text(GrowthPromptBuilder.platformLabel(slug))
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(selected ? Theme.canvas : Theme.heading)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 5)
                                    .background(selected ? Theme.heading : Theme.sunken, in: Capsule())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }

                Toggle("Create Social Command Center", isOn: $createSocialDashboard)
                    .font(.caption)

                HStack(spacing: 10) {
                    Button {
                        runBootstrap()
                    } label: {
                        HStack(spacing: 6) {
                            if growth.bootstrapping {
                                ProgressView().controlSize(.small)
                            } else {
                                LucideIcon("sparkles", size: 14)
                            }
                            Text(growth.bootstrapping ? "Bootstrapping…" : "Quick Setup")
                                .font(.subheadline.weight(.semibold))
                        }
                        .frame(maxWidth: .infinity)
                        .frame(height: 40)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Theme.heading)
                    .disabled(quickUrl.trimmedNilIfEmpty == nil || growth.bootstrapping || growth.extracting)

                    Button {
                        runExtractDraft()
                    } label: {
                        HStack(spacing: 6) {
                            if growth.extracting {
                                ProgressView().controlSize(.small)
                            } else {
                                LucideIcon("globe", size: 14)
                            }
                            Text("Extract only")
                                .font(.subheadline.weight(.medium))
                        }
                        .frame(height: 40)
                    }
                    .buttonStyle(.bordered)
                    .disabled(quickUrl.trimmedNilIfEmpty == nil || growth.bootstrapping || growth.extracting)
                }

                if let saveNotice {
                    Text(saveNotice)
                        .font(.caption)
                        .foregroundStyle(Theme.success)
                }
            }
            .padding(.vertical, 6)
        }
        .listRowBackground(Theme.surface)
    }

    private func bootstrapSuccessSection(_ result: BootstrapBusinessResult) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    LucideIcon("circle-check", size: 16)
                        .foregroundStyle(Theme.success)
                    Text("Brand Kit ready")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.heading)
                }
                Text(result.createdDashboard
                     ? "Extracted your brand kit and created your Social Command Center."
                     : "Updated your shared brand kit and workspace context.")
                    .font(.caption)
                    .foregroundStyle(Theme.muted)

                if onLaunchPrompt != nil {
                    Button {
                        onLaunchPrompt?(result.growthBotMissionPrompt)
                    } label: {
                        HStack(spacing: 8) {
                            LucideIcon("sparkles", size: 15)
                            Text("Launch Growth Bot")
                                .font(.subheadline.weight(.semibold))
                        }
                        .frame(maxWidth: .infinity)
                        .frame(height: 40)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Theme.heading)
                }
            }
            .padding(.vertical, 4)
        }
        .listRowBackground(Theme.surface)
    }

    @ViewBuilder
    private var brandBoardPreviewSection: some View {
        let swatches = draft.brandKit?.colors?.displaySwatches ?? []
        let logoURL = draft.brandKit?.logoUrl?.trimmedNilIfEmpty.flatMap(URL.init(string:))
        if logoURL != nil || !swatches.isEmpty || draft.brandKit?.fonts?.heading?.trimmedNilIfEmpty != nil {
            Section("Brand board") {
                VStack(alignment: .leading, spacing: 14) {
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
                                    .frame(height: 88)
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
                                .frame(height: 72)
                            }
                        }
                    }

                    if !swatches.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Palette (tap to copy hex)")
                                .font(.caption.weight(.semibold))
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

                    if let headingFont = draft.brandKit?.fonts?.heading?.trimmedNilIfEmpty {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Typography")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(Theme.muted)
                            Text("Heading: \(headingFont)")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(Theme.heading)
                            if let bodyFont = draft.brandKit?.fonts?.body?.trimmedNilIfEmpty {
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

    private var identitySection: some View {
        Section {
            TextField("Company name", text: optionalBinding(\.companyName))
            TextField("Website URL", text: optionalBinding(\.websiteUrl))
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .keyboardType(.URL)
            TextField("Tagline", text: optionalBinding(\.tagline))
            TextField("Business overview", text: optionalBinding(\.overview), axis: .vertical)
                .lineLimit(3...8)
            if onLaunchPrompt != nil {
                Button {
                    launchGrowthBot()
                } label: {
                    Label { Text("Launch Growth Bot with this context") } icon: { LucideIcon("sparkles") }
                }
            }
        } header: {
            Text("Identity")
        }
        .listRowBackground(Theme.surface)
    }

    private var brandTokensSection: some View {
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
    }

    private var voiceAndMessagingSection: some View {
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
    }

    private var icpSection: some View {
        Section("Ideal customer profile") {
            TextField("Target audience", text: icpAudienceBinding, axis: .vertical)
                .lineLimit(2...4)
            TextField("Pain points (one per line)", text: icpLinesBinding(\.painPoints), axis: .vertical)
                .lineLimit(2...5)
            TextField("Buying triggers (one per line)", text: icpLinesBinding(\.buyingTriggers), axis: .vertical)
                .lineLimit(2...5)
        }
        .listRowBackground(Theme.surface)
    }

    private var productsSection: some View {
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
            Button {
                showAddProduct = true
            } label: {
                Label { Text("Add product") } icon: { LucideIcon("plus") }
            }
        }
        .listRowBackground(Theme.surface)
    }

    private var socialHandlesSection: some View {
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
            Button {
                showAddHandle = true
            } label: {
                Label { Text("Add social handle") } icon: { LucideIcon("plus") }
            }
        }
        .listRowBackground(Theme.surface)
    }

    private var competitorsSection: some View {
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
            Button {
                showAddCompetitor = true
            } label: {
                Label { Text("Add competitor") } icon: { LucideIcon("plus") }
            }
        }
        .listRowBackground(Theme.surface)
    }

    private var assetsSection: some View {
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
            Button {
                showAddAsset = true
            } label: {
                Label { Text("Add brand asset") } icon: { LucideIcon("plus") }
            }
        }
        .listRowBackground(Theme.surface)
    }

    // MARK: - Helpers & Actions

    private var backdropColor: Color {
        switch logoBackdrop {
        case .light: return .white
        case .dark: return Color(red: 0.11, green: 0.11, blue: 0.12)
        case .neutral: return Theme.sunken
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

    private func syncDraftFromStore(force: Bool) {
        guard force || !loadedIntoDraft else { return }
        if let ctx = growth.businessContext {
            draft = ctx
            if quickUrl.isEmpty, let site = ctx.websiteUrl { quickUrl = site }
            loadedIntoDraft = true
        }
    }

    private func saveContext() {
        saveNotice = nil
        Task {
            let ok = await growth.saveBusinessContext(draft)
            if ok {
                if let saved = growth.businessContext { draft = saved }
                saveNotice = String(localized: "Saved Brand Kit & Business Context.")
            }
        }
    }

    private func runBootstrap() {
        saveNotice = nil
        Task {
            if let result = await growth.bootstrap(
                url: quickUrl,
                channels: Array(quickChannels).sorted(),
                createSocialDashboard: createSocialDashboard
            ) {
                if let ctx = result.context {
                    draft = ctx
                    loadedIntoDraft = true
                }
                saveNotice = String(localized: "Bootstrap complete.")
            }
        }
    }

    private func runExtractDraft() {
        saveNotice = nil
        Task {
            if let extracted = await growth.extractFromURL(quickUrl) {
                draft = draft.mergingExtractedDraft(extracted)
                loadedIntoDraft = true
                saveNotice = String(localized: "Extracted details into draft. Tap Save to persist.")
            }
        }
    }

    private func launchGrowthBot() {
        let prompt = growth.lastBootstrapResult?.growthBotMissionPrompt
            ?? GrowthPromptBuilder.defaultGrowthBotMissionPrompt(context: draft.companyName == nil ? growth.businessContext : draft)
        onLaunchPrompt?(prompt)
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
