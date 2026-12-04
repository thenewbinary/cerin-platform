#if os(iOS)
import SwiftUI
import UIKit

/// The Home Screen icon. Icon A (the original mark) is the primary AppIcon; every other
/// selectable icon is the alternate icon set `AppIcon-<id>`.
struct AppIconPicker: View {
    static let icons: [(id: String, name: String)] = [
        ("A", "Cerin Slate"), ("Light", "Cerin Light"), ("Obsidian", "Cerin Obsidian"),
    ]
    private static let alternates = Set(icons.filter { $0.id != "A" }.map { "AppIcon-\($0.id)" })

    static var current: String {
        #if CERIN_SHARE_EXTENSION
        return "A"
        #else
        guard let alternate = UIApplication.shared.alternateIconName, alternates.contains(alternate) else { return "A" }
        return String(alternate.dropFirst("AppIcon-".count))
        #endif
    }

    @MainActor private static var isResettingRemovedAlternateIcon = false

    /// Icons from earlier releases (`AppIcon-B*` … `AppIcon-F*`) are gone from the bundle,
    /// so a phone still set to one goes back to the primary icon.
    @MainActor
    static func resetRemovedAlternateIconIfNeeded() {
        #if !CERIN_SHARE_EXTENSION
        guard !isResettingRemovedAlternateIcon else { return }
        guard let alternate = UIApplication.shared.alternateIconName, !alternates.contains(alternate) else { return }
        isResettingRemovedAlternateIcon = true
        UIApplication.shared.setAlternateIconName(nil) { _ in
            Task { @MainActor in
                isResettingRemovedAlternateIcon = false
            }
        }
        #endif
    }

    @State private var selected = Self.current

    var body: some View {
        ScrollView {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(maximum: 104), spacing: 20), count: 3), spacing: 20) {
                ForEach(Self.icons, id: \.id) { icon in
                    Button {
                        selected = icon.id
                        #if !CERIN_SHARE_EXTENSION
                        UIApplication.shared.setAlternateIconName(icon.id == "A" ? nil : "AppIcon-\(icon.id)") { error in
                            if error != nil { selected = Self.current }
                        }
                        #endif
                    } label: {
                        VStack(spacing: 8) {
                            Image("AppIconPreview-\(icon.id)")
                                .resizable()
                                .scaledToFit()
                                .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                                .overlay {
                                    // Keeps the light icon's edge visible on a light canvas.
                                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                                        .strokeBorder(Theme.outline, lineWidth: 1)
                                }
                                .padding(4)
                                .overlay {
                                    RoundedRectangle(cornerRadius: 22, style: .continuous)
                                        .stroke(selected == icon.id ? Color.accentColor : .clear, lineWidth: 2.5)
                                }
                            Text(verbatim: icon.name)
                                .font(.footnote)
                                .foregroundStyle(selected == icon.id ? Theme.heading : Theme.muted)
                                .lineLimit(1)
                                .minimumScaleFactor(0.8)
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(icon.name)
                    .accessibilityAddTraits(selected == icon.id ? .isSelected : [])
                }
            }
            .padding(24)
            .frame(maxWidth: .infinity)
        }
        .background(Theme.canvas)
        .navigationTitle("App icon")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear(perform: Self.resetRemovedAlternateIconIfNeeded)
    }
}
#endif
