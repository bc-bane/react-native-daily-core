package com.daily.reactlibrary

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WireContractTest {
  @Test
  fun participantIdsAreLowercase() {
    assertEquals("abc-def", normalizeParticipantId("ABC-DEF"))
  }

  @Test
  fun leaveReasonsShareOneSet() {
    assertEquals("left", normalizeLeaveReason("leftCall"))
    assertEquals("hidden", normalizeLeaveReason("hidden"))
    assertEquals("ejected", normalizeLeaveReason("kicked"))
    assertEquals("unknown", normalizeLeaveReason("other"))
  }

  @Test
  fun denialIsAFailure() {
    assertEquals("denied", classifyScreenShareError("Screen share permission was not granted"))
    assertEquals("screenShareDenied", screenShareErrorCode("denied"))
    assertEquals("canceled", classifyScreenShareError("Screen share was cancelled"))
    assertNull(screenShareErrorCode("started"))
  }

  @Test
  fun foregroundTypesFollowTheAndroidServiceConstants() {
    assertEquals(128, meetingForegroundTypeMask(camera = false, microphone = true))
    assertEquals(64, meetingForegroundTypeMask(camera = true, microphone = false))
    assertEquals(0, meetingForegroundTypeMask(camera = false, microphone = false))
    assertEquals(4 or 64, systemCallForegroundTypeMask(camera = true, microphone = false))
    assertEquals(4 or 128, systemCallForegroundTypeMask(camera = false, microphone = true))
  }
}
