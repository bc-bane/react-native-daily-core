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
import java.util.concurrent.atomic.AtomicBoolean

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
  private var platformAttempted = false
  private val failureReported = AtomicBoolean(false)
  private var desiredMicEnabled: Boolean? = null
  private var hold = HoldLatch()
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
    val tracked = control != null || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM && PlatformTelecomSession.hasControl())
    if (!shouldReportTelecomFailure(tracked, active, setupInProgress, failureReported.get())) {
      return
    }
    if (!failureReported.compareAndSet(false, true)) {
      return
    }
    hold = HoldLatch()
    disconnect(DisconnectCause.ERROR)
  }

  fun decline() {
    disconnect(DisconnectCause.REJECTED)
  }

  fun answer() {
    if (answered) {
      return
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM && PlatformTelecomSession.hasControl()) {
      PlatformTelecomSession.answer(pendingVideo)
      return
    }
    val current = control ?: return
    val callType = if (pendingVideo) {
      CallAttributesCompat.CALL_TYPE_VIDEO_CALL
    } else {
      CallAttributesCompat.CALL_TYPE_AUDIO_CALL
    }
    scope.launch {
      current.answer(callType)
    }
  }

  fun wasAnswered(): Boolean = answered

  fun requestLocalEnd() {
    val tracked = control != null || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM && PlatformTelecomSession.hasControl())
    if (!tracked || endingLocally) {
      return
    }
    endingLocally = true
    disconnect(DisconnectCause.LOCAL)
  }

  fun pushAudioDevice(deviceId: String) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM && PlatformTelecomSession.hasControl()) {
      if (applyingEndpoint || deviceId == lastDevice) {
        return
      }
      lastDevice = deviceId
      applyingEndpoint = true
      PlatformTelecomSession.requestEndpoint(deviceId) {
        applyingEndpoint = false
      }
      return
    }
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

  fun pushMicrophone(enabled: Boolean) {
    if (!shouldRecordDesiredMic(isActive(), applyingMute)) {
      return
    }
    val push = mutePush(
      enabled,
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM && platformAttempted,
    )
    desiredMicEnabled = push.desiredMicEnabled
    val muted = push.requestSystemMuted ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
      PlatformTelecomSession.requestMuted(muted)
    }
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
    failureReported.set(false)
    platformAttempted = false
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
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
      platformAttempted = true
      try {
        PlatformTelecomSession.start(
          context,
          pendingIncoming,
          pendingVideo,
          pendingHandle,
          callAddress(pendingHandle),
          platformCallbacks(context),
        )
        return
      } catch (error: Exception) {
        platformAttempted = false
      }
    }
    startJetpackCall(context)
  }

  private fun platformCallbacks(context: android.content.Context): PlatformTelecomSession.Callbacks {
    return object : PlatformTelecomSession.Callbacks {
      override fun onAdded(incoming: Boolean) {
        PlatformTelecomSession.syncDesiredMute(desiredMicEnabled)
        if (incoming) {
          val waiting = ready
          ready = null
          waiting?.invoke(true, null)
          if (!pendingValid) {
            disconnect(DisconnectCause.ERROR)
          }
        } else {
          // Outgoing calls become active through CallControl.setActive inside the session
          // only after Telecom accepts the add. The Jetpack path does that in the scope;
          // the platform session reports it here by asking Telecom directly.
          activateOutgoing()
        }
      }

      override fun onAddFailed(message: String) {
        platformAttempted = false
        startJetpackCall(context)
      }

      override fun onAnswered() {
        joinAnsweredCall()
      }

      override fun onDisconnected() {
        onDisconnected(DisconnectCause(DisconnectCause.REMOTE))
      }

      override fun onSetActive() {
        onActive()
      }

      override fun onSetInactive() {
        onInactive()
      }

      override fun onMuteChanged(muted: Boolean) {
        val decision = decideSystemMute(desiredMicEnabled, muted)
        desiredMicEnabled = decision.desiredMicEnabled
        val enabled = decision.applyDailyMicEnabled ?: return
        applyingMute = true
        DailyClientRegistry.applySystemMute(enabled)
        applyingMute = false
      }

      override fun onEndpointChanged(deviceId: String) {
        if (deviceId == lastDevice) {
          return
        }
        lastDevice = deviceId
        applyingEndpoint = true
        DailyClientRegistry.applySystemAudioDevice(deviceId)
        applyingEndpoint = false
      }

      override fun onEnded() {
        releaseCall(context)
      }
    }
  }

  private fun activateOutgoing() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
      return
    }
    val exec = DailyRuntime.applicationContextOrNull()?.mainExecutor ?: return
    // setActive is invoked through the stored control inside the session.
    PlatformTelecomSession.activate(exec) { error ->
      if (error != null) {
        fail(wireError("systemCallEnded", error))
        return@activate
      }
      active = true
      val waiting = ready
      ready = null
      waiting?.invoke(true, null)
    }
  }

  private fun startJetpackCall(context: android.content.Context) {
    ensureRegistered()
    val manager = callsManager ?: return
    val attributes = CallAttributesCompat(
      pendingHandle,
      callAddress(pendingHandle),
      if (pendingIncoming) CallAttributesCompat.DIRECTION_INCOMING else CallAttributesCompat.DIRECTION_OUTGOING,
      if (pendingVideo) CallAttributesCompat.CALL_TYPE_VIDEO_CALL else CallAttributesCompat.CALL_TYPE_AUDIO_CALL,
      CallAttributesCompat.SUPPORTS_SET_INACTIVE,
    )
    scope.launch {
      try {
        manager.addCall(
          attributes,
          onAnswer = { joinAnsweredCall() },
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
              val decision = decideSystemMute(desiredMicEnabled, muted)
              desiredMicEnabled = decision.desiredMicEnabled
              val enabled = decision.applyDailyMicEnabled ?: return@collect
              applyingMute = true
              DailyClientRegistry.applySystemMute(enabled)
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
            launch {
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
        }
      } catch (error: Exception) {
        fail(wireError("callNotPermitted", error.message ?: "Could not add the system call"))
      } finally {
        releaseCall(context)
      }
    }
  }

  private fun callAddress(handle: String): Uri {
    return if (handle.all { it.isDigit() || it == '+' }) {
      Uri.fromParts("tel", handle, null)
    } else {
      Uri.parse("sip:$handle")
    }
  }

  private fun releaseCall(context: android.content.Context) {
    control = null
    active = false
    setupInProgress = false
    endingLocally = false
    answered = false
    callLaunched = false
    platformAttempted = false
    failureReported.set(false)
    desiredMicEnabled = null
    hold = HoldLatch()
    TelecomCallService.stop(context)
  }

  private fun joinAnsweredCall() {
    answered = true
    val url = pendingJoinUrl
    val token = pendingJoinToken
    pendingJoinUrl = null
    pendingJoinToken = null
    DailyClientRegistry.emitSystemEvent("systemCallAnswered", JSONObject().put("handle", pendingHandle))
    if (url != null) {
      val payload = systemJoinPayload(url, token)
      val clientId = DailyClientRegistry.clientForSystemJoin()
      DailyClientRegistry.perform(clientId, "join", payload) { _, error ->
        if (error != null) {
          reportFailed()
        }
      }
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
    val current = DailyClientRegistry.localPublishing()
    val step = resumeFromHold(hold, TrackPublishing(current.first, current.second))
    hold = step.latch
    val publish = step.publish ?: return
    DailyClientRegistry.applyPublishing(publish.camera, publish.microphone)
  }

  private fun onInactive() {
    val publishing = DailyClientRegistry.localPublishing()
    val step = pauseForHold(hold, TrackPublishing(publishing.first, publishing.second))
    hold = step.latch
    val publish = step.publish ?: return
    DailyClientRegistry.applyPublishing(publish.camera, publish.microphone)
  }

  private fun disconnect(code: Int) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM && PlatformTelecomSession.hasControl()) {
      PlatformTelecomSession.disconnect(code)
      return
    }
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
