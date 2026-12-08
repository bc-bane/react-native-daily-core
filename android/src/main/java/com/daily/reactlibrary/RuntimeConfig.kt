package com.daily.reactlibrary

import org.json.JSONObject

data class NotificationCopy(
  val title: String,
  val text: String,
  val iconName: String?,
)

object RuntimeConfig {
  @JvmField var screenShareTitle: String = "Screen sharing"

  @JvmField var screenShareText: String = "Your screen is being shared."

  @JvmField var notification = NotificationCopy(
    "In a call",
    "You're in a call. Tap to open it.",
    null,
  )

  @JvmField var displayName: String = "Call"

  @JvmField var supportsVideo: Boolean = true

  @JvmField var includesCallsInRecents: Boolean = true

  fun apply(payload: JSONObject) {
    payload.optJSONObject("notification")?.let { notice ->
      notification = NotificationCopy(
        notice.optString("title", notification.title),
        notice.optString("text", notification.text),
        notice.optString("iconName").ifEmpty { notification.iconName },
      )
    }
    payload.optJSONObject("systemCall")?.let { system ->
      displayName = system.optString("displayName", displayName)
      if (system.has("supportsVideo")) {
        supportsVideo = system.getBoolean("supportsVideo")
      }
      if (system.has("includesCallsInRecents")) {
        includesCallsInRecents = system.getBoolean("includesCallsInRecents")
      }
    }
  }
}
