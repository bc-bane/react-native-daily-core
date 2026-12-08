import XCTest
@testable import DailyCoreContract

final class WireContractTests: XCTestCase {
  func testParticipantIdsAreLowercase() {
    XCTAssertEqual(normalizeParticipantId("ABC-DEF"), "abc-def")
  }

  func testLeaveReasonsShareOneSet() {
    XCTAssertEqual(normalizeLeaveReason("leftCall"), "left")
    XCTAssertEqual(normalizeLeaveReason("hidden"), "hidden")
    XCTAssertEqual(normalizeLeaveReason("kicked"), "ejected")
    XCTAssertEqual(normalizeLeaveReason("other"), "unknown")
  }

  func testSubscriptionMapIncludesScreenTracks() {
    let media = subscriptionMediaMap(
      camera: "subscribed",
      microphone: "unsubscribed",
      screenVideo: "staged",
      screenAudio: "subscribed"
    )
    XCTAssertEqual(media["screenVideo"], "staged")
    XCTAssertEqual(media["screenAudio"], "subscribed")
  }

  func testMeetingTypesFollowTheInputs() {
    XCTAssertEqual(meetingServiceTypeNames(camera: false, microphone: true), ["microphone"])
    XCTAssertEqual(meetingServiceTypeNames(camera: true, microphone: true), ["camera", "microphone"])
  }
}
