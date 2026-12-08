package com.daily.reactlibrary

import org.json.JSONObject

const val FOREGROUND_SERVICE_TYPE_PHONE_CALL = 4
const val FOREGROUND_SERVICE_TYPE_CAMERA = 64
const val FOREGROUND_SERVICE_TYPE_MICROPHONE = 128

fun normalizeParticipantId(raw: String): String = raw.lowercase()

fun normalizeLeaveReason(raw: String): String {
  val compact = raw.lowercase().replace("_", "").replace("-", "")
  return when (compact) {
    "left", "leftcall" -> "left"
    "hidden" -> "hidden"
    "ejected", "kicked" -> "ejected"
    else -> "unknown"
  }
}

fun wireError(code: String, message: String): String {
  return JSONObject().put("code", code).put("message", message).toString()
}

fun classifyScreenShareError(error: String?): String {
  if (error.isNullOrEmpty()) {
    return "started"
  }
  val compact = error.lowercase()
  if (compact.contains("not granted")) {
    return "denied"
  }
  if (compact.contains("cancel") || compact.contains("dismiss")) {
    return "canceled"
  }
  return "failed"
}

fun screenShareErrorCode(outcome: String): String? {
  return when (outcome) {
    "started" -> null
    "denied" -> "screenShareDenied"
    "canceled" -> "screenShareCanceled"
    else -> "screenShareFailed"
  }
}

fun meetingForegroundTypeMask(camera: Boolean, microphone: Boolean): Int {
  var mask = 0
  if (camera) {
    mask = mask or FOREGROUND_SERVICE_TYPE_CAMERA
  }
  if (microphone) {
    mask = mask or FOREGROUND_SERVICE_TYPE_MICROPHONE
  }
  return mask
}

fun systemCallForegroundTypeMask(camera: Boolean, microphone: Boolean): Int {
  return FOREGROUND_SERVICE_TYPE_PHONE_CALL or meetingForegroundTypeMask(camera, microphone)
}
