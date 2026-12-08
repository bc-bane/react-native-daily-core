package com.daily.reactlibrary

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NativePolicyTest {
  @Test
  fun holdSavesTheFirstPublishingSnapshot() {
    val current = TrackPublishing(camera = true, microphone = false)
    val paused = pauseForHold(HoldLatch(), current)
    assertEquals(TrackPublishing(false, false), paused.publish)
    assertEquals(current, paused.latch.paused)
    val again = pauseForHold(paused.latch, TrackPublishing(false, false))
    assertEquals(current, again.latch.paused)
    val resumed = resumeFromHold(again.latch, TrackPublishing(false, false))
    assertEquals(current, resumed.publish)
    assertFalse(resumed.latch.holding)
    assertNull(resumed.latch.paused)
  }

  @Test
  fun resumeWithoutAHoldPublishesNothing() {
    val step = resumeFromHold(HoldLatch(), TrackPublishing(true, true))
    assertNull(step.publish)
  }

  @Test
  fun inAppMuteRequestsTheSystemButtonWhenThePlatformAllowsIt() {
    val modern = mutePush(micEnabled = false, canRequestSystemMute = true)
    assertEquals(false, modern.desiredMicEnabled)
    assertEquals(true, modern.requestSystemMuted)
    val unmute = mutePush(micEnabled = true, canRequestSystemMute = true)
    assertEquals(false, unmute.requestSystemMuted)
    val older = mutePush(micEnabled = false, canRequestSystemMute = false)
    assertNull(older.requestSystemMuted)
  }

  @Test
  fun audioRouteUsesPlaybackNamesNotMicrophoneIds() {
    assertEquals(AudioRoute("SPEAKERPHONE", "speakerphone"), audioRoute("speakerphone"))
    assertEquals(AudioRoute("SPEAKERPHONE", "speakerphone"), audioRoute("speaker"))
    assertEquals(AudioRoute("SPEAKERPHONE", "speakerphone"), audioRoute("SPEAKERPHONE"))
    assertEquals(AudioRoute("EARPIECE", "earpiece"), audioRoute("earpiece"))
    assertEquals(AudioRoute("WIRED", "wired"), audioRoute("wired"))
    assertEquals(AudioRoute("WIRED", "wired"), audioRoute("headset"))
    assertEquals(AudioRoute("BLUETOOTH", "bluetooth"), audioRoute("BLUETOOTH"))
    assertNull(audioRoute("Built-in Microphone"))
  }

  @Test
  fun transactionalDisconnectKeepsTheCodesTelecomAccepts() {
    assertEquals(2, transactionalDisconnectCode(2))
    assertEquals(3, transactionalDisconnectCode(3))
    assertEquals(5, transactionalDisconnectCode(5))
    assertEquals(6, transactionalDisconnectCode(6))
    assertEquals(2, transactionalDisconnectCode(1))
  }

  @Test
  fun desiredMicIgnoresAStaleSystemEmission() {
    assertFalse(shouldRecordDesiredMic(active = false, applyingMute = false))
    assertFalse(shouldRecordDesiredMic(active = true, applyingMute = true))
    assertTrue(shouldRecordDesiredMic(active = true, applyingMute = false))

    val undo = decideSystemMute(desired = false, systemMuted = false)
    assertEquals(false, undo.desiredMicEnabled)
    assertNull(undo.applyDailyMicEnabled)

    val matched = decideSystemMute(desired = true, systemMuted = false)
    assertNull(matched.desiredMicEnabled)
    assertEquals(true, matched.applyDailyMicEnabled)

    val system = decideSystemMute(desired = null, systemMuted = true)
    assertNull(system.desiredMicEnabled)
    assertEquals(false, system.applyDailyMicEnabled)
  }

  @Test
  fun telecomFailureIsReportedOnceWhileACallExists() {
    assertFalse(shouldReportTelecomFailure(false, false, false, false))
    assertTrue(shouldReportTelecomFailure(false, false, true, false))
    assertTrue(shouldReportTelecomFailure(false, true, false, false))
    assertFalse(shouldReportTelecomFailure(true, true, true, true))
  }

  @Test
  fun missingRoomUrlFailsTheJoin() {
    assertEquals("A room URL is required", joinFailureReason(null))
    assertNull(joinFailureReason("https://example.daily.co/room"))
  }

  @Test
  fun systemJoinPayloadEscapesQuotes() {
    val payload = systemJoinPayload("https://example.daily.co/a\"b", "a\"b\\c")
    val parsed = JSONObject(payload.toString())
    assertEquals("https://example.daily.co/a\"b", parsed.getString("url"))
    assertEquals("a\"b\\c", parsed.getString("token"))
  }

  @Test
  fun systemJoinPayloadOmitsAMissingToken() {
    val payload = systemJoinPayload("https://example.daily.co/room", null)
    assertFalse(payload.has("token"))
    assertEquals("https://example.daily.co/room", payload.getString("url"))
  }

  @Test
  fun connectionStatusUsesAndroidEnumNames() {
    assertEquals("signalling:interrupted", connectionStatusText("signalling", "interrupted"))
  }

  @Test
  fun commandSnapshotsKeepSubscriptionsAndDropAudioLevels() {
    val body = JSONObject()
      .put("rev", 4)
      .put("localAudioLevel", 0)
      .put("remoteParticipantsAudioLevel", JSONObject())
    val next = withCommandSnapshotFields(body, JSONObject().put("remote", "base"), JSONObject().put("base", "camera"))
    assertFalse(next.has("localAudioLevel"))
    assertFalse(next.has("remoteParticipantsAudioLevel"))
    assertEquals(4, next.getInt("rev"))
    assertEquals("base", next.getJSONObject("subscriptions").getString("remote"))
    assertEquals("camera", next.getJSONObject("subscriptionProfiles").getString("base"))
  }

  @Test
  fun foregroundStartFailureKeepsTheCallerMessage() {
    assertEquals("backgroundServiceFailed", backgroundServiceFailure(null).code)
    assertEquals("Foreground service failed to start", backgroundServiceFailure(null).message)
    assertEquals("not allowed", backgroundServiceFailure("not allowed").message)
  }

  @Test
  fun screenShareCancelMatchesThePendingClient() {
    assertTrue(screenShareCancelApplies(7, null))
    assertTrue(screenShareCancelApplies(7, 7))
    assertFalse(screenShareCancelApplies(7, 8))
  }

  @Test
  fun screenShareIsShownInFullEvenWhenTheTileAsksToCover() {
    assertTrue(showsEntireFrame("screenVideo", "cover"))
    assertTrue(showsEntireFrame("screenVideo", null))
    assertTrue(showsEntireFrame("camera", "contain"))
    assertFalse(showsEntireFrame("camera", "cover"))
    assertFalse(showsEntireFrame("camera", null))
  }

  @Test
  fun letterboxKeepsALandscapeShareInsideAPortraitTile() {
    val wide = letterbox(2732, 2048, 1080, 2400)
    assertEquals(1080, wide?.width)
    assertTrue((wide?.height ?: 0) < 2400)
    assertTrue((wide?.height ?: 0) > 700)
    val tall = letterbox(1000, 3000, 1080, 2400)
    assertEquals(2400, tall?.height)
    assertTrue((tall?.width ?: 0) < 1080)
    assertNull(letterbox(0, 2048, 1080, 2400))
  }

  @Test
  fun screenShareServiceStartNeedsAPendingCapture() {
    assertEquals(ScreenShareStartDecision.Absent, decideScreenShareStart(true, false, true))
    assertEquals(ScreenShareStartDecision.Failed, decideScreenShareStart(false, true, true))
    assertEquals(ScreenShareStartDecision.MissingCapture, decideScreenShareStart(true, true, false))
    assertEquals(ScreenShareStartDecision.Start, decideScreenShareStart(true, true, true))
  }
}
