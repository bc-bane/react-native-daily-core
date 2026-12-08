package com.daily.reactlibrary

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.telecom.DisconnectCause
import androidx.core.telecom.CallAttributesCompat
import androidx.core.telecom.CallControlScope
import androidx.core.telecom.CallEndpointCompat
import androidx.core.telecom.CallsManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject

object SystemCallCenter {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
  private var callsManager: CallsManager? = null
  private var control: CallControlScope? = null
  private var setupInProgress = false
  private var active = false
  private var endingLocally = false
  private var applyingEndpoint = false
  private var applyingMute = false
  private var lastDevice: String? = null
  private var available: List<CallEndpointCompat> = emptyList()
  private var ready: ((Boolean, String?) -> Unit)? = null
  private var pendingJoinUrl: String? = null
  private var pendingJoinToken: String? = null
  private var pendingValid = true
  private var answered = false
  private var callLaunched = false
  private var pausedCamera = false
  private var pausedMicrophone = false
  private var paused = false
  var pendingHandle: String = "Call"
  var pendingVideo: Boolean = true
  var pendingIncoming: Boolean = false

  fun isActive(): Boolean = active || setupInProgress

  fun perform(action: String, payload: JSONObject, callback: (String?, String?) -> Unit) {
    if (!isEnabled()) {
      callback(null, wireError("systemCallDisabled", "System call integration is not enabled"))
      return
    }
    when (action) {
      "configureRuntime" -> {
        RuntimeConfig.apply(payload)
        ensureRegistered()
        callback("{}", null)
      }
      "displayIncomingCall" -> displayIncoming(payload, callback)
      else -> callback(null, wireError("unsupported", "Unsupported runtime action $action"))
    }
  }

  fun beginOutgoing(system: JSONObject, ready: (Boolean, String?) -> Unit) {
    if (!isEnabled()) {
      ready(false, wireError("systemCallDisabled", "System call integration is not enabled"))
      return
    }
    if (setupInProgress || active) {
      ready(false, wireError("callNotPermitted", "A system call is already being set up"))
      return
    }
    pendingHandle = system.optString("handle", "Call")
    pendingVideo = system.optBoolean("hasVideo", true)
    pendingIncoming = false
    this.ready = ready
    startCall()
  }

  fun reportConnected() {
    active = true
    setupInProgress = false
  }

  fun reportFailed() {
    disconnect(DisconnectCause.ERROR)
  }

  fun decline() {
    disconnect(DisconnectCause.REJECTED)
  }

  fun wasAnswered(): Boolean = answered

  fun requestLocalEnd() {
    if (control == null || endingLocally) {
      return
    }
    endingLocally = true
    disconnect(DisconnectCause.LOCAL)
  }

  fun pushAudioDevice(deviceId: String) {
    val current = control ?: return
    if (applyingEndpoint || deviceId == lastDevice) {
      return
    }
    val wanted = endpointType(deviceId) ?: return
    val endpoint = available.firstOrNull { it.type == wanted } ?: return
    lastDevice = deviceId
    applyingEndpoint = true
    scope.launch {
      current.requestEndpointChange(endpoint)
      applyingEndpoint = false
    }
  }

  fun pushMicrophone(enabled: Boolean): Boolean {
    if (!isActive() || applyingMute) {
      return applyingMute
    }
    return false
  }

  private fun displayIncoming(payload: JSONObject, callback: (String?, String?) -> Unit) {
    if (setupInProgress || active) {
      callback(null, wireError("callNotPermitted", "A system call is already being set up"))
      return
    }
    pendingValid = payload.has("callId") && payload.optString("callId").isNotEmpty()
    pendingHandle = payload.optString("handle", "Call")
    pendingVideo = payload.optBoolean("hasVideo", true)
    pendingIncoming = true
    pendingJoinUrl = payload.optString("url").ifEmpty { null }
    pendingJoinToken = payload.optString("token").ifEmpty { null }
    ready = { _, error ->
      callback(if (error == null) "{}" else null, error)
    }
    startCall()
  }

  private fun startCall() {
    val context = DailyRuntime.applicationContextOrNull() ?: run {
      fail(wireError("systemCallDisabled", "Application context is not ready"))
      return
    }
    setupInProgress = true
    val intent = Intent(context, TelecomCallService::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      context.startForegroundService(intent)
    } else {
      context.startService(intent)
    }
  }

  fun onServiceForegrounded() {
    if (callLaunched) {
      return
    }
    callLaunched = true
    val context = DailyRuntime.applicationContextOrNull() ?: return
    ensureRegistered()
    val manager = callsManager ?: return
    val address = if (pendingHandle.all { it.isDigit() || it == '+' }) {
      Uri.fromParts("tel", pendingHandle, null)
    } else {
      Uri.parse("sip:${pendingHandle}")
    }
    val attributes = CallAttributesCompat(
      pendingHandle,
      address,
      if (pendingIncoming) CallAttributesCompat.DIRECTION_INCOMING else CallAttributesCompat.DIRECTION_OUTGOING,
      if (pendingVideo) CallAttributesCompat.CALL_TYPE_VIDEO_CALL else CallAttributesCompat.CALL_TYPE_AUDIO_CALL,
      CallAttributesCompat.SUPPORTS_SET_INACTIVE,
    )
    scope.launch {
      try {
        manager.addCall(
          attributes,
          onAnswer = { onAnswered() },
          onDisconnect = { cause -> onDisconnected(cause) },
          onSetActive = { onActive() },
          onSetInactive = { onInactive() },
        ) {
          control = this
          launch { availableEndpoints.collect { available = it } }
          launch {
            currentCallEndpoint.collect { endpoint ->
              val device = deviceId(endpoint.type) ?: return@collect
              if (device == lastDevice) {
                return@collect
              }
              lastDevice = device
              applyingEndpoint = true
              DailyClientRegistry.applySystemAudioDevice(device)
              applyingEndpoint = false
            }
          }
          launch {
            isMuted.collect { muted ->
              applyingMute = true
              DailyClientRegistry.applySystemMute(!muted)
              applyingMute = false
            }
          }
          if (pendingIncoming) {
            val waiting = ready
            ready = null
            waiting?.invoke(true, null)
            if (!pendingValid) {
              disconnect(DisconnectCause.ERROR)
            }
          } else {
            when (setActive()) {
              is androidx.core.telecom.CallControlResult.Success -> {
                active = true
                val waiting = ready
                ready = null
                waiting?.invoke(true, null)
              }
              else -> fail(wireError("systemCallEnded", "System call could not become active"))
            }
          }
        }
      } catch (error: Exception) {
        fail(wireError("callNotPermitted", error.message ?: "Could not add the system call"))
      } finally {
        control = null
        active = false
        setupInProgress = false
        endingLocally = false
        answered = false
        callLaunched = false
        TelecomCallService.stop(context)
      }
    }
  }

  private suspend fun onAnswered() {
    answered = true
    val url = pendingJoinUrl
    val token = pendingJoinToken
    pendingJoinUrl = null
    pendingJoinToken = null
    DailyClientRegistry.emitSystemEvent("systemCallAnswered", JSONObject().put("handle", pendingHandle))
    if (url != null) {
      val payload = JSONObject().put("url", url)
      if (token != null) {
        payload.put("token", token)
      }
      val clientId = DailyClientRegistry.clientForSystemJoin()
      DailyClientRegistry.perform(clientId, "join", payload) { _, _ -> }
    }
  }

  private fun onDisconnected(cause: DisconnectCause) {
    val waiting = ready
    ready = null
    waiting?.invoke(false, wireError("systemCallEnded", "Call ended"))
    if (!endingLocally) {
      val clientId = DailyClientRegistry.existingClientId() ?: return
      DailyClientRegistry.perform(clientId, "leave", JSONObject()) { _, _ -> }
    }
  }

  private fun onActive() {
    if (paused) {
      paused = false
      DailyClientRegistry.applyPublishing(pausedCamera, pausedMicrophone)
    }
  }

  private fun onInactive() {
    val publishing = DailyClientRegistry.localPublishing()
    pausedCamera = publishing.first
    pausedMicrophone = publishing.second
    paused = true
    DailyClientRegistry.applyPublishing(false, false)
  }

  private fun disconnect(code: Int) {
    val current = control ?: run {
      active = false
      setupInProgress = false
      return
    }
    scope.launch {
      current.disconnect(DisconnectCause(code))
    }
  }

  private fun fail(error: String) {
    setupInProgress = false
    active = false
    val waiting = ready
    ready = null
    waiting?.invoke(false, error)
    DailyRuntime.applicationContextOrNull()?.let { TelecomCallService.stop(it) }
  }

  private fun ensureRegistered() {
    if (callsManager != null) {
      return
    }
    val context = DailyRuntime.applicationContextOrNull() ?: return
    try {
      val manager = CallsManager(context)
      val capabilities = CallsManager.CAPABILITY_BASELINE or
        if (RuntimeConfig.supportsVideo) CallsManager.CAPABILITY_SUPPORTS_VIDEO_CALLING else 0
      manager.registerAppWithTelecom(capabilities)
      callsManager = manager
    } catch (error: Exception) {
      fail(wireError("systemCallDisabled", error.message ?: "Could not register with Telecom"))
    }
  }

  private fun isEnabled(): Boolean {
    val context = DailyRuntime.applicationContextOrNull() ?: return false
    val info = context.packageManager.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA)
    return info.metaData?.getBoolean("DailySystemCallEnabled") == true
  }

  private fun endpointType(deviceId: String): Int? {
    return when (deviceId) {
      "speakerphone", "speaker" -> CallEndpointCompat.TYPE_SPEAKER
      "earpiece" -> CallEndpointCompat.TYPE_EARPIECE
      "bluetooth" -> CallEndpointCompat.TYPE_BLUETOOTH
      "wired", "headset" -> CallEndpointCompat.TYPE_WIRED_HEADSET
      else -> null
    }
  }

  private fun deviceId(type: Int): String? {
    return when (type) {
      CallEndpointCompat.TYPE_SPEAKER -> "speakerphone"
      CallEndpointCompat.TYPE_EARPIECE -> "earpiece"
      CallEndpointCompat.TYPE_BLUETOOTH -> "bluetooth"
      CallEndpointCompat.TYPE_WIRED_HEADSET -> "wired"
      else -> null
    }
  }
}
