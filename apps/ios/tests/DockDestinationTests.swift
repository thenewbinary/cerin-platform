import Foundation

enum DockDestinationTests {
    static func run() {
        webPagesOpenOnThePhone()
        workspacePagesOpenTheirIPhoneScreenOrTheMac()
        macOnlyAddressesAreLocal()
        typedTextReadsAsTheMacDoes()
        decodesTheDockAndAnOlderBackend()
        browserTabsKeepTheirProfile()
        print("Dock destinations passed")
    }

    private static let team = "/teams/t1"

    private static func webPagesOpenOnThePhone() {
        let browser = DockDestination(href: "\(team)/browser?url=x", url: "https://example.com/a", kind: "team.browser")
        precondition(browser == .web(URL(string: "https://example.com/a")!))
        // A Browser tab with no page yet is the phone's own blank browser, not a Mac page.
        precondition(DockDestination(href: "\(team)/browser", url: nil, kind: "team.browser") == .newBrowser)
        // Only web addresses: anything else never loads in the phone's browser.
        precondition(DockDestination(href: "\(team)/browser", url: "file:///etc/hosts", kind: "team.browser") == .newBrowser)
    }

    private static func workspacePagesOpenTheirIPhoneScreenOrTheMac() {
        precondition(DockDestination(href: "\(team)/plans", url: nil, kind: nil) == .onMac(page: "team.plans", href: "\(team)/plans"))
        precondition(DockDestination(href: "\(team)/runtimes", url: nil, kind: nil) == .runtimes)
        precondition(DockDestination(href: "\(team)/integrations", url: nil, kind: nil) == .connectors)
        precondition(DockDestination(href: "\(team)/agent/ses_1", url: nil, kind: nil) == .chat(sessionId: "ses_1"))
        precondition(DockDestination(href: "", url: nil, kind: "team.desktop") == .desktop)
        precondition(DockDestination(href: "\(team)/terminal/runtime", url: nil, kind: "team.terminal") == .terminal)
        precondition(DockDestination(href: "\(team)/files", url: nil, kind: nil) == .onMac(page: "team.files", href: "\(team)/files"))
        precondition(DockDestination(href: "", url: nil, kind: "team.dashboards") == .onMac(page: "team.dashboards", href: nil))
        let items = DockWorkspaceItem.all(teamId: "t1", desktop: true)
        precondition(items.map(\.title) == [
            "Browser", "Files", "Local terminal", "Runtime terminal", "Architecture", "Designs", "Dashboards", "Monitoring", "Desktop",
        ])
        // The runtime terminal opens here; the local one is the Mac's own shell.
        precondition(items[3].destination == .terminal)
        precondition(items[2].destination == .onMac(page: "team.terminal", href: nil))
        precondition(!DockWorkspaceItem.all(teamId: "t1", desktop: false).contains { $0.page == "team.desktop" })
    }

    private static func macOnlyAddressesAreLocal() {
        for local in ["http://localhost:3000/", "http://127.0.0.1:5173", "http://192.168.1.20/", "http://10.0.0.2", "http://172.20.1.1", "http://mac.local:8080", "http://[::1]:3000"] {
            precondition(DockDestination.isLocal(URL(string: local)!), local)
        }
        for remote in ["https://example.com", "http://172.32.0.1", "https://8.8.8.8"] {
            precondition(!DockDestination.isLocal(URL(string: remote)!), remote)
        }
    }

    private static func typedTextReadsAsTheMacDoes() {
        precondition(DockDestination.address("localhost:3000")?.absoluteString == "http://localhost:3000")
        precondition(DockDestination.address("127.0.0.1:5173/app")?.absoluteString == "http://127.0.0.1:5173/app")
        precondition(DockDestination.address("example.com/docs")?.absoluteString == "https://example.com/docs")
        precondition(DockDestination.address("999.1.1.1") == nil)
        precondition(DockDestination.address("plans") == nil)
        precondition(DockDestination.addressOrSearch("open plans")?.absoluteString == "https://www.google.com/search?q=open%20plans")
        precondition(DockDestination.addressOrSearch("   ") == nil)
    }

    private static func decodesTheDockAndAnOlderBackend() {
        let json = #"{"tabs":[{"id":"t","kind":"team.terminal","title":"Local terminal","href":"/teams/t1/terminal"}],"activeTabId":"t","recent":[{"href":"/teams/t1/runtimes","title":"Runtimes"}]}"#
        let dock = try! JSONDecoder().decode(DockState.self, from: Data(json.utf8))
        precondition(dock.tabs.first?.destination == .onMac(page: "team.terminal", href: "/teams/t1/terminal"))
        precondition(dock.recent.first?.destination == .runtimes)
    }

    private static func browserTabsKeepTheirProfile() {
        let json = #"{"contract":"profile-v1","tabs":[{"id":"w","kind":"team.browser","title":"Work","href":"/teams/t1/browser","url":"http://localhost:3000/","profileId":"work"},{"id":"t","kind":"team.terminal","title":"Local terminal","href":"/teams/t1/terminal"}],"activeTabId":"w","recent":[]}"#
        let dock = try! JSONDecoder().decode(DockState.self, from: Data(json.utf8))
        precondition(dock.tabs.map(\.profileId) == ["work", nil])
        let request = DockFetchRequest(url: "http://localhost:3000/", method: "GET", headers: [:], body: nil, document: true, profileId: "work")
        let sent = try! JSONSerialization.jsonObject(with: JSONEncoder().encode(request)) as! [String: Any]
        precondition(sent["profileId"] as? String == "work")
        // A page from a Mac without profiles sends none, which that Mac reads as Default.
        let legacy = DockFetchRequest(url: "http://localhost:3000/", method: "GET", headers: [:], body: nil, document: true)
        precondition((try! JSONSerialization.jsonObject(with: JSONEncoder().encode(legacy)) as! [String: Any])["profileId"] == nil)
        multiDeviceNamesPreserveParentheses()
    }

    private static func multiDeviceNamesPreserveParentheses() {
        let raw = "Multiple devices are available; pass device=<deviceId>, one of: 111bc84e (opcl-01), 5ccad338 (MacBook Pro (Work)), 334bfd32 (New CPU)."
        precondition(DockDestination.parseMultiDeviceNames(from: raw) == ["opcl-01", "MacBook Pro (Work)", "New CPU"])
        precondition(DockDestination.parseMultiDeviceNames(from: "Device offline") == [])
    }
}

enum MacPageSchemeTests {
    static func run() {
        let page = URL(string: "http://localhost:3000/app?x=1#top")!
        let phone = MacPageScheme.phoneURL(page)
        precondition(phone?.absoluteString == "cerin-mac-http://localhost:3000/app?x=1#top")
        precondition(phone.flatMap(MacPageScheme.macURL) == page)
        precondition(MacPageScheme.phoneURL(URL(string: "https://192.168.1.5/")!)?.scheme == "cerin-mac-https")
        // A public page is never sent through the Mac, and the phone's own scheme isn't re-mapped.
        precondition(MacPageScheme.phoneURL(URL(string: "https://example.com/")!) == nil)
        precondition(MacPageScheme.phoneURL(phone!) == nil)
        precondition(MacPageScheme.macURL(URL(string: "https://example.com/")!) == nil)
        print("Mac page scheme passed")
    }
}
