package com.daily.reactlibrary

import org.json.JSONObject

data class TrackPublishing(val camera: Boolean, val microphone: Boolean)

data class HoldLatch(
  val holding: Boolean = false,
  val paused: TrackPublishing? = null,
)

data class HoldStep(val latch: HoldLatch, val publish: TrackPublishing?)

fun pauseForHold(latch: HoldLatch, current: TrackPublishing): HoldStep {
  val saved = if (latch.holding) latch else HoldLatch(holding = true, paused = current)
  return HoldStep(saved, TrackPublishing(camera = false, microphone = false))
}

fun resumeFromHold(latch: HoldLatch, current: TrackPublishing): HoldStep {
  if (!latch.holding) {
    return HoldStep(latch, null)
  }
  return HoldStep(HoldLatch(), latch.paused ?: current)
}

data class SystemMuteDecision(
  val desiredMicEnabled: Boolean?,
  val applyDailyMicEnabled: Boolean?,
)

fun shouldRecordDesiredMic(active: Boolean, applyingMute: Boolean): Boolean {
  return active && !applyingMute
}

data class MutePush(
  val desiredMicEnabled: Boolean,
  val requestSystemMuted: Boolean?,
)

fun mutePush(micEnabled: Boolean, canRequestSystemMute: Boolean): MutePush {
  return MutePush(
    micEnabled,
    if (canRequestSystemMute) !micEnabled else null,
  )
}

/** TelecomManager.addCall only accepts LOCAL, REMOTE, MISSED, and REJECTED. */
fun transactionalDisconnectCode(requested: Int): Int {
  return when (requested) {
    2, 3, 5, 6 -> requested
    else -> 2
  }
}

fun decideSystemMute(desired: Boolean?, systemMuted: Boolean): SystemMuteDecision {
  val cleared = if (desired != null && desired == !systemMuted) null else desired
  if (cleared != null && cleared != !systemMuted) {
    return SystemMuteDecision(cleared, null)
  }
  return SystemMuteDecision(cleared, !systemMuted)
}

fun shouldReportTelecomFailure(
  hasControl: Boolean,
  active: Boolean,
  setupInProgress: Boolean,
  alreadyReported: Boolean,
): Boolean {
  if (!hasControl && !active && !setupInProgress) {
    return false
  }
  return !alreadyReported
}

data class AudioRoute(val daily: String, val telecom: String)

/**
 * Playback route for DailyAudioManager and Telecom.
 * CallClient.setAudioDevice treats the id as a microphone, and the SDK aborts
 * the process when that capture stream cannot be opened.
 */
fun audioRoute(deviceId: String): AudioRoute? {
  return when (deviceId.lowercase()) {
    "speakerphone", "speaker" -> AudioRoute("SPEAKERPHONE", "speakerphone")
    "earpiece" -> AudioRoute("EARPIECE", "earpiece")
    "wired", "headset" -> AudioRoute("WIRED", "wired")
    "bluetooth" -> AudioRoute("BLUETOOTH", "bluetooth")
    else -> null
  }
}

fun joinFailureReason(url: String?): String? {
  if (url == null) {
    return "A room URL is required"
  }
  return null
}

fun systemJoinPayload(url: String, token: String?): JSONObject {
  val payload = JSONObject().put("url", url)
  if (token != null) {
    payload.put("token", token)
  }
  return payload
}

fun connectionStatusText(connection: String, event: String): String {
  return "$connection:$event"
}

fun withCommandSnapshotFields(
  body: JSONObject,
  subscriptions: JSONObject,
  subscriptionProfiles: JSONObject,
): JSONObject {
  body.put("subscriptions", subscriptions)
  body.put("subscriptionProfiles", subscriptionProfiles)
  body.remove("localAudioLevel")
  body.remove("remoteParticipantsAudioLevel")
  return body
}

data class ServiceFailure(val code: String, val message: String)

fun backgroundServiceFailure(message: String?): ServiceFailure {
  return ServiceFailure(
    "backgroundServiceFailed",
    message ?: "Foreground service failed to start",
  )
}

fun screenShareCancelApplies(pendingClientId: Int, requestClientId: Int?): Boolean {
  return requestClientId == null || pendingClientId == requestClientId
}

enum class ScreenShareStartDecision {
  Absent,
  Failed,
  MissingCapture,
  Start,
}

data class Letterbox(val width: Int, val height: Int)

/** Screen share is the whole display. Cover would crop it to the view. */
fun showsEntireFrame(videoSource: String, objectFit: String?): Boolean {
  return videoSource == "screenVideo" || objectFit == "contain"
}

/** Largest size that keeps the whole frame inside the view. */
fun letterbox(frameWidth: Int, frameHeight: Int, viewWidth: Int, viewHeight: Int): Letterbox? {
  if (frameWidth <= 0 || frameHeight <= 0 || viewWidth <= 0 || viewHeight <= 0) {
    return null
  }
  val frameAspect = frameWidth.toFloat() / frameHeight.toFloat()
  val viewAspect = viewWidth.toFloat() / viewHeight.toFloat()
  return if (frameAspect > viewAspect) {
    Letterbox(viewWidth, (viewWidth / frameAspect).toInt().coerceAtLeast(1))
  } else {
    Letterbox((viewHeight * frameAspect).toInt().coerceAtLeast(1), viewHeight)
  }
}

fun decideScreenShareStart(ok: Boolean, hasPending: Boolean, hasCapture: Boolean): ScreenShareStartDecision {
  if (!hasPending) {
    return ScreenShareStartDecision.Absent
  }
  if (!ok || !hasCapture) {
    return if (!ok) ScreenShareStartDecision.Failed else ScreenShareStartDecision.MissingCapture
  }
  return ScreenShareStartDecision.Start
}
