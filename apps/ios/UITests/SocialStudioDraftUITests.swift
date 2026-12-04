import XCTest

/// A new social post starts with a Growth Bot, never a blank post form: Studio asks what to
/// create and hands the Bot a mission that queues the draft for sign-off.
final class SocialStudioDraftUITests: XCTestCase {
    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"

    func testNewPostIsDraftedByBot() throws {
        let app = try launch()
        let draft = app.buttons["Draft a post"].firstMatch
        XCTAssertTrue(draft.waitForExistence(timeout: 15))
        XCTAssertTrue(app.staticTexts["Tell your Growth Bot what to create. It writes, designs, and queues drafts here for your sign-off."].exists)
        keep(app, "studio-empty")

        draft.tap()
        XCTAssertTrue(app.staticTexts["What should your Growth Bot create?"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.textFields["Hook or title"].exists, "New posts never open the blank post form")
        let start = app.buttons["Draft with Bot"]
        XCTAssertFalse(start.isEnabled, "Nothing to draft yet")
        app.buttons["Hot take"].tap()
        app.buttons["X"].tap()
        XCTAssertTrue(start.isEnabled, "A starter angle alone is enough")
        let caption = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Your Growth Bot uses your Brand Kit'")).firstMatch
        XCTAssertLessThanOrEqual(caption.frame.maxY, start.frame.minY, "The caption clears the Draft with Bot button at the sheet's first height")
        XCTAssertTrue(app.buttons["Hot take"].isSelected, "VoiceOver hears which angle is picked")
        keep(app, "draft-with-bot")

        start.tap()
        XCTAssertTrue(app.staticTexts["What should your Growth Bot create?"].waitForNonExistence(timeout: 5))
        let mission = app.textViews.matching(NSPredicate(format: "value CONTAINS 'Angle: Hot take.'")).firstMatch
        XCTAssertTrue(mission.waitForExistence(timeout: 10), "The Bot gets the drafting mission")
        keep(app, "bot-mission")
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    private func launch() throws -> XCUIApplication {
        let here = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: here.appending(path: "tests/fixtures/channel-responses.json"))) as? [String: Any])
        responses["GET /teams/\(team)/social/posts"] = ["status": 200, "body": ["posts": []]]
        let live = URL.temporaryDirectory.appending(path: "social-draft-\(UUID().uuidString).json")
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        addTeardownBlock { try? FileManager.default.removeItem(at: live) }
        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-page", "studio"]
        app.launchEnvironment = ["CERIN_PREVIEW_RESPONSES": live.path]
        app.launch()
        return app
    }
}
