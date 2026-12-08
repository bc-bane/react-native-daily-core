import XCTest
@testable import DailyCoreContract

final class NativePolicyTests: XCTestCase {
  func testPresentArmsTheHardTimeout() {
    let step = stepScreenShare(ScreenShareWatch(), .present)
    XCTAssertEqual(step.watch.awaiting, true)
    XCTAssertEqual(step.watch.pickerDidResign, false)
    XCTAssertEqual(step.command, .schedule(delaySeconds: screenShareHardTimeoutSeconds, token: 0))
    XCTAssertEqual(screenShareHardTimeoutSeconds, 90)
  }

  func testReturningFromThePickerArmsTheGraceTimeout() {
    let presented = stepScreenShare(ScreenShareWatch(), .present)
    let resigned = stepScreenShare(presented.watch, .willResignActive)
    XCTAssertEqual(resigned.watch.pickerDidResign, true)
    XCTAssertNil(resigned.command)
    let returned = stepScreenShare(resigned.watch, .didBecomeActive)
    XCTAssertEqual(returned.command, .schedule(delaySeconds: screenShareReturnGraceSeconds, token: 0))
    XCTAssertEqual(screenShareReturnGraceSeconds, 8)
  }

  func testBecomingActiveWithoutResigningDoesNotShortenTheWait() {
    let presented = stepScreenShare(ScreenShareWatch(), .present)
    let returned = stepScreenShare(presented.watch, .didBecomeActive)
    XCTAssertNil(returned.command)
    XCTAssertEqual(returned.watch, presented.watch)
  }

  func testAFiredWatchCancelsOnlyWhileStillWaiting() {
    let presented = stepScreenShare(ScreenShareWatch(), .present)
    let fired = stepScreenShare(presented.watch, .watchFired(token: 0))
    XCTAssertEqual(
      fired.command,
      .failCanceled(code: "screenShareCanceled", message: "Screen share was canceled")
    )
    let settled = stepScreenShare(fired.watch, .settled)
    XCTAssertEqual(settled.watch.token, 1)
    XCTAssertFalse(settled.watch.awaiting)
    XCTAssertFalse(settled.watch.pickerDidResign)
    let late = stepScreenShare(settled.watch, .watchFired(token: 0))
    XCTAssertNil(late.command)
  }

  func testBroadcastStartWinsOverAPendingWatch() {
    let presented = stepScreenShare(ScreenShareWatch(), .present)
    let started = stepScreenShare(presented.watch, .broadcastStarted)
    XCTAssertTrue(started.watch.broadcastLive)
    XCTAssertFalse(started.watch.awaiting)
    XCTAssertNil(stepScreenShare(started.watch, .watchFired(token: 0)).command)
    let settled = stepScreenShare(started.watch, .settled)
    XCTAssertTrue(settled.watch.broadcastLive)
    let ended = stepScreenShare(settled.watch, .broadcastEnded)
    XCTAssertFalse(ended.watch.broadcastLive)
  }

  func testResigningBeforeThePickerIsUpDoesNothing() {
    let step = stepScreenShare(ScreenShareWatch(), .willResignActive)
    XCTAssertFalse(step.watch.pickerDidResign)
    XCTAssertNil(step.command)
  }

  func testHoldSavesTheFirstPublishingSnapshot() {
    let current = TrackPublishing(camera: true, microphone: false)
    let paused = pauseForHold(HoldLatch(), current: current)
    XCTAssertEqual(paused.publish, TrackPublishing(camera: false, microphone: false))
    XCTAssertEqual(paused.latch.paused, current)
    let again = pauseForHold(paused.latch, current: TrackPublishing(camera: false, microphone: false))
    XCTAssertEqual(again.latch.paused, current)
    let resumed = resumeFromHold(again.latch, current: TrackPublishing(camera: false, microphone: false))
    XCTAssertEqual(resumed.publish, current)
    XCTAssertFalse(resumed.latch.holding)
    XCTAssertNil(resumed.latch.paused)
  }

  func testResumeWithoutAHoldPublishesNothing() {
    let step = resumeFromHold(HoldLatch(), current: TrackPublishing(camera: true, microphone: true))
    XCTAssertNil(step.publish)
  }

  func testCallKitMuteIsRequestedOnlyForAnActiveCallThatIsNotAlreadyApplying() {
    XCTAssertTrue(shouldPushCallKitMute(hasActiveCall: true, applyingMute: false))
    XCTAssertFalse(shouldPushCallKitMute(hasActiveCall: false, applyingMute: false))
    XCTAssertFalse(shouldPushCallKitMute(hasActiveCall: true, applyingMute: true))
  }

  func testDestroyLeavesOnlyWhileTheCallIsInProgress() {
    XCTAssertTrue(shouldLeaveOnDestroy(callState: "joining"))
    XCTAssertTrue(shouldLeaveOnDestroy(callState: "joined"))
    XCTAssertTrue(shouldLeaveOnDestroy(callState: "leaving"))
    XCTAssertFalse(shouldLeaveOnDestroy(callState: "initialized"))
    XCTAssertFalse(shouldLeaveOnDestroy(callState: "left"))
  }

  func testRoomURLMustParse() {
    XCTAssertEqual(parsableRoomURL("https://example.daily.co/room"), "https://example.daily.co/room")
    XCTAssertNil(parsableRoomURL(nil))
    XCTAssertNil(parsableRoomURL(""))
  }

  func testSystemJoinPayloadEscapesQuotes() throws {
    let text = systemJoinPayload(url: "https://example.daily.co/a\"b", token: "a\"b\\c")
    let data = Data(text.utf8)
    let object = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: String])
    XCTAssertEqual(object["url"], "https://example.daily.co/a\"b")
    XCTAssertEqual(object["token"], "a\"b\\c")
  }

  func testSystemJoinPayloadOmitsAMissingToken() throws {
    let text = systemJoinPayload(url: "https://example.daily.co/room", token: nil)
    let data = Data(text.utf8)
    let object = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    XCTAssertEqual(object["url"] as? String, "https://example.daily.co/room")
    XCTAssertNil(object["token"])
  }

  func testConnectionStatusUsesTheEnumCaseName() {
    XCTAssertEqual(enumCaseName("NetworkConnection.signalling"), "signalling")
    XCTAssertEqual(enumCaseName("connected"), "connected")
    XCTAssertEqual(connectionStatusText(connection: "signalling", event: "interrupted"), "signalling:interrupted")
  }

  func testCommandSnapshotsKeepSubscriptionsAndDropAudioLevels() {
    let body = withCommandSnapshotFields(
      [
        "rev": 4,
        "callState": "joined",
        "localAudioLevel": 0,
        "remoteParticipantsAudioLevel": ["remote": 0],
      ],
      subscriptions: ["remote": ["profile": "base"]],
      subscriptionProfiles: ["base": ["camera": "subscribed"]]
    )
    XCTAssertNil(body["localAudioLevel"])
    XCTAssertNil(body["remoteParticipantsAudioLevel"])
    XCTAssertEqual(body["rev"] as? Int, 4)
    XCTAssertNotNil(body["subscriptions"])
    XCTAssertNotNil(body["subscriptionProfiles"])
  }
}
