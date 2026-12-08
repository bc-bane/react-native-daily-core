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
  fun foregroundTypesFollowTheInputs() {
    val audioOnly = meetingForegroundTypeMask(camera = false, microphone = true)
    val camera = android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
    val microphone = android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
    assertEquals(microphone, audioOnly)
    assertEquals(0, audioOnly and camera)
    val system = systemCallForegroundTypeMask(camera = true, microphone = false)
    assertEquals(
      android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL or camera,
      system,
    )
  }
}
