package com.daily.reactlibrary

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Handler
import android.os.Looper
import co.daily.CallClient
import co.daily.CallClientListener
import co.daily.model.AvailableDevices
import co.daily.model.customtrack.CustomAudioSource
import co.daily.model.customtrack.CustomTrackName
import co.daily.model.customtrack.CustomVideoSource
import co.daily.model.CallConfiguration
import co.daily.model.CallState
import co.daily.model.RecordingMode
import co.daily.model.MediaDeviceInfo
import co.daily.model.MeetingToken
import co.daily.model.NetworkConnectionStatusUpdate
import co.daily.model.NetworkStats
import co.daily.model.Participant
import co.daily.model.ParticipantCounts
import co.daily.model.ParticipantId
import co.daily.model.ParticipantLeftReason
import co.daily.model.Recipient
import co.daily.model.RemoteInputsEnabledUpdate
import co.daily.model.RemoteParticipantUpdate
import co.daily.model.RequestListener
import co.daily.model.RequestListenerWithData
import co.daily.model.livestream.LiveStreamEndpoints
import co.daily.model.livestream.LiveStreamStatus
import co.daily.model.recording.RecordingStatus
import co.daily.model.streaming.StreamId
import co.daily.model.streaming.StreamingStartMode
import co.daily.model.transcription.StartTranscriptionProperties
import co.daily.model.transcription.TranscriptionMessageData
import co.daily.model.transcription.TranscriptionStatus
import co.daily.settings.AudioMediaTrackSettingsUpdate
import co.daily.settings.AudioSendSettingsUpdate
import co.daily.settings.BitRate
import co.daily.settings.CameraInputSettingsUpdate
import co.daily.settings.ChannelConfigUpdate
import co.daily.settings.Device
import co.daily.settings.FrameRate
import co.daily.settings.Height
import co.daily.settings.Scale
import co.daily.settings.Torch
import co.daily.settings.VideoEncodingSettingsUpdate
import co.daily.settings.VideoEncodingsSettingsUpdate
import co.daily.settings.VideoMaxQualityUpdate
import co.daily.settings.Width
import co.daily.settings.ZoomRatio
import co.daily.settings.CustomAudioTrackPublishingSettingsUpdate
import co.daily.settings.CustomVideoTrackPublishingSettingsUpdate
import co.daily.settings.CameraPublishingSettingsUpdate
import co.daily.settings.ClientSettingsUpdate
import co.daily.settings.CodecNameUpdate
import co.daily.settings.ConnectionSettings
import co.daily.settings.Disable
import co.daily.settings.Enable
import co.daily.settings.FacingModeUpdate
import co.daily.settings.FromDefaults
import co.daily.settings.InputSettings
import co.daily.settings.InputSettingsUpdate
import co.daily.settings.MicrophoneInputSettingsUpdate
import co.daily.settings.MicrophonePublishingSettingsUpdate
import co.daily.settings.PublishingSettings
import co.daily.settings.PublishingSettingsUpdate
import co.daily.settings.ScreenVideoInputSettingsUpdate
import co.daily.settings.ScreenVideoPublishingSettingsUpdate
import co.daily.settings.StateBoolean
import co.daily.settings.VideoMediaTrackSettingsUpdate
import co.daily.settings.VideoSendSettings
import co.daily.settings.VideoSendSettingsUpdate
import co.daily.settings.subscription.AudioSubscriptionSettingsUpdate
import co.daily.settings.subscription.MediaSubscriptionSettings
import co.daily.settings.subscription.MediaSubscriptionSettingsUpdate
import co.daily.settings.subscription.SubscriptionProfile
import co.daily.settings.subscription.SubscriptionProfileSettings
import co.daily.settings.subscription.SubscriptionSettings
import co.daily.settings.subscription.SubscriptionSettingsUpdate
import co.daily.settings.subscription.SubscriptionState
import co.daily.settings.subscription.SubscriptionStateUpdate
import co.daily.settings.subscription.VideoReceiveSettingsUpdate
import co.daily.settings.subscription.VideoSubscriptionSettingsUpdate
import co.daily.model.ice_config.IceConfig
import co.daily.model.ice_config.IceServers
import co.daily.model.CanAdminPermission
import co.daily.model.CanReceiveMediaPermissionFull
import co.daily.model.CanReceiveMediaPermissionPartial
import co.daily.model.CanReceivePermissionUpdate
import co.daily.model.CanSendPermission
import co.daily.model.DailyJsonElement
import co.daily.model.ParticipantPermissionsUpdate
import co.daily.model.streaming.CompositionParamValue
import co.daily.model.streaming.PortraitVariant
import co.daily.model.streaming.StreamingLayout
import co.daily.model.streaming.StreamingSettings
import co.daily.model.streaming.StreamingUpdateSettings
import co.daily.model.streaming.StreamingVideoSettings
import co.daily.model.transcription.TranscriptionEndpointingSetting
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger

internal fun interface EventSink {
  fun emit(clientId: Int, type: String, payloadJson: String)
}

internal fun interface AudioLevelSink {
  fun emit(clientId: Int, audioLevel: Double, participantId: String)
}

internal fun interface RemoteAudioLevelsSink {
  fun emit(clientId: Int, levelsJson: String)
}

internal class OnceCallback(
  callback: (String?, String?) -> Unit,
) {
  private val callback = java.util.concurrent.atomic.AtomicReference(callback)

  fun call(json: String?, error: String?) {
    val coded = error?.let { raw ->
      if (raw.trimStart().startsWith("{")) raw else wireError("daily", raw)
    }
    callback.getAndSet(null)?.invoke(json, coded)
  }
}

internal object DailyClientRegistry {
  private val main = Handler(Looper.getMainLooper())
  private val nextId = AtomicInteger(1)
  private val clients = HashMap<Int, ClientBox>()
  var eventSink: EventSink? = null
  private var eventListenerOwner: Any? = null
  var audioLevelSink: AudioLevelSink? = null
  private var audioLevelOwner: Any? = null
  var remoteAudioLevelsSink: RemoteAudioLevelsSink? = null
  private var remoteAudioLevelsOwner: Any? = null

  fun setEventListener(owner: Any, sink: EventSink) {
    postToMain {
      eventListenerOwner = owner
      eventSink = sink
    }
  }

  fun clearEventListener(owner: Any) {
    postToMain {
      if (eventListenerOwner === owner) {
        eventListenerOwner = null
        eventSink = null
      }
    }
  }

  fun clearEventListener() {
    postToMain {
      eventListenerOwner = null
      eventSink = null
      audioLevelOwner = null
      audioLevelSink = null
      remoteAudioLevelsOwner = null
      remoteAudioLevelsSink = null
    }
  }

  fun setAudioLevelListener(owner: Any, sink: AudioLevelSink) {
    postToMain {
      audioLevelOwner = owner
      audioLevelSink = sink
    }
  }

  fun clearAudioLevelListener(owner: Any) {
    postToMain {
      if (audioLevelOwner === owner) {
        audioLevelOwner = null
        audioLevelSink = null
      }
      if (remoteAudioLevelsOwner === owner) {
        remoteAudioLevelsOwner = null
        remoteAudioLevelsSink = null
      }
    }
  }

  fun setRemoteAudioLevelsListener(owner: Any, sink: RemoteAudioLevelsSink) {
    postToMain {
      remoteAudioLevelsOwner = owner
      remoteAudioLevelsSink = sink
    }
  }

  private var adoptableClientId: Int? = null

  fun existingClientId(): Int? = clients.keys.minOrNull()

  fun clientForSystemJoin(): Int {
    existingClientId()?.let { return it }
    val id = createOnMain()
    adoptableClientId = id
    return id
  }

  fun localPublishing(): Pair<Boolean, Boolean> {
    val client = clients[existingClientId()]?.client ?: return false to false
    val publishing = client.publishing()
    return publishing.camera.isPublishing to publishing.microphone.isPublishing
  }

  fun applyPublishing(camera: Boolean, microphone: Boolean) {
    val clientId = existingClientId() ?: return
    perform(clientId, "setIsPublishing", JSONObject().put("camera", camera).put("microphone", microphone)) { _, _ -> }
  }

  fun applySystemAudioDevice(deviceId: String) {
    val clientId = existingClientId() ?: return
    perform(clientId, "setAudioDevice", JSONObject().put("deviceId", deviceId)) { _, _ -> }
  }

  fun applySystemMute(microphoneEnabled: Boolean) {
    val clientId = existingClientId() ?: return
    perform(clientId, "setInputsEnabled", JSONObject().put("microphone", microphoneEnabled)) { _, _ -> }
  }

  fun emitSystemEvent(type: String, payload: JSONObject) {
    main.post {
      clients.values.firstOrNull()?.publishEvent(type, payload)
    }
  }

  fun createOnMain(): Int {
    adoptableClientId?.let { id ->
      if (clients.containsKey(id)) {
        adoptableClientId = null
        return id
      }
    }
    val id = nextId.getAndIncrement()
    val client = CallClient(appContext())
    val box = ClientBox(id, client)
    client.addListener(box)
    clients[id] = box
    return id
  }

  fun destroy(clientId: Int) {
    main.post {
      destroyOnMain(clientId)
    }
  }

  fun destroyAll() {
    main.post {
      val ids = clients.keys.toList()
      ids.forEach { destroyOnMain(it) }
      cancelPendingScreenShare(null)
    }
  }

  private fun destroyOnMain(clientId: Int) {
    cancelPendingScreenShare(clientId)
    DailyRuntime.applicationContextOrNull()?.let { DailyScreenShareForegroundService.stop(it) }
    clients.remove(clientId)?.client?.release()
    scheduleRefreshAll()
    syncOngoingCall()
  }

  fun cancelPendingScreenShare(clientId: Int?, reason: String = "CallClient was released") {
    val pending = DailyRuntime.pendingScreenShare ?: return
    if (!screenShareCancelApplies(pending.clientId, clientId)) {
      return
    }
    DailyRuntime.pendingScreenShare = null
    DailyRuntime.applicationContextOrNull()?.let { DailyScreenShareForegroundService.stop(it) }
    pending.callback(null, reason)
  }

  fun onScreenShareServiceStarted(ok: Boolean): Boolean {
    val pending = DailyRuntime.pendingScreenShare
    when (decideScreenShareStart(ok, pending != null, pending?.captureIntent != null)) {
      ScreenShareStartDecision.Absent -> return false
      ScreenShareStartDecision.Failed, ScreenShareStartDecision.MissingCapture -> {
        DailyRuntime.pendingScreenShare = null
        pending?.callback(null, "Screen share foreground service failed to start")
        return false
      }
      ScreenShareStartDecision.Start -> {
        val current = pending ?: return false
        val capture = current.captureIntent ?: return false
        DailyRuntime.pendingScreenShare = null
        startScreenShare(current.clientId, capture, current.callback)
        return true
      }
    }
  }

  fun scheduleRefreshAll() {
    main.post { DailyVideoHostView.refreshAll() }
  }

  fun postToMain(block: () -> Unit) {
    main.post(block)
  }

  fun client(clientId: Int): CallClient? = clients[clientId]?.client

  fun startScreenShare(clientId: Int, intent: Intent, callback: (String?, String?) -> Unit) {
    val once = OnceCallback(callback)
    val box = clients[clientId]
    if (box == null) {
      DailyRuntime.applicationContextOrNull()?.let { DailyScreenShareForegroundService.stop(it) }
      once.call(null, "CallClient was released")
      return
    }
    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q &&
      !DailyScreenShareForegroundService.isForegroundActive()
    ) {
      DailyRuntime.applicationContextOrNull()?.let { DailyScreenShareForegroundService.stop(it) }
      once.call(null, "Screen share foreground service failed to start")
      return
    }
    box.startScreenShare(intent) { json, error ->
      if (error != null) {
        DailyRuntime.applicationContextOrNull()?.let { DailyScreenShareForegroundService.stop(it) }
      }
      once.call(json, error)
    }
  }

  fun videoTrack(clientId: Int, participantId: String, source: String): co.daily.model.MediaStreamTrack? {
    return videoInfo(clientId, participantId, source)?.track
  }

  fun playableVideoTrack(clientId: Int, participantId: String, source: String): co.daily.model.MediaStreamTrack? {
    val info = videoInfo(clientId, participantId, source) ?: return null
    if (info.state != co.daily.model.MediaState.playable) return null
    return info.track
  }

  private fun videoInfo(clientId: Int, participantId: String, source: String): co.daily.model.ParticipantVideoInfo? {
    val client = client(clientId) ?: return null
    val participant = client.participants().all.values.firstOrNull { it.id.uuid.toString() == participantId }
    val media = participant?.media ?: return null
    return when (source) {
      "screenVideo" -> media.screenVideo
      "camera" -> media.camera
      else -> media.customVideo[CustomTrackName(source)]
    }
  }

  fun addCustomVideoTrack(clientId: Int, name: String, source: CustomVideoSource, callback: (String?, String?) -> Unit) {
    customVideo(clientId, name, source, update = false, callback)
  }

  fun updateCustomVideoTrack(clientId: Int, name: String, source: CustomVideoSource, callback: (String?, String?) -> Unit) {
    customVideo(clientId, name, source, update = true, callback)
  }

  fun removeCustomVideoTrack(clientId: Int, name: String, callback: (String?, String?) -> Unit) {
    val once = OnceCallback(callback)
    main.post {
      val client = clients[clientId]?.client
      if (client == null) {
        once.call(null, wireError("unknownClient", "Unknown CallClient $clientId"))
      } else {
        client.removeCustomVideoTrack(CustomTrackName(name)) { once.call(null, it.error?.msg) }
      }
    }
  }

  fun addCustomAudioTrack(clientId: Int, name: String, source: CustomAudioSource, callback: (String?, String?) -> Unit) {
    customAudio(clientId, name, source, update = false, callback)
  }

  fun updateCustomAudioTrack(clientId: Int, name: String, source: CustomAudioSource, callback: (String?, String?) -> Unit) {
    customAudio(clientId, name, source, update = true, callback)
  }

  fun removeCustomAudioTrack(clientId: Int, name: String, callback: (String?, String?) -> Unit) {
    val once = OnceCallback(callback)
    main.post {
      val client = clients[clientId]?.client
      if (client == null) {
        once.call(null, wireError("unknownClient", "Unknown CallClient $clientId"))
      } else {
        client.removeCustomAudioTrack(CustomTrackName(name)) { once.call(null, it.error?.msg) }
      }
    }
  }

  private fun customVideo(clientId: Int, name: String, source: CustomVideoSource, update: Boolean, callback: (String?, String?) -> Unit) {
    val once = OnceCallback(callback)
    main.post {
      val client = clients[clientId]?.client
      if (client == null) {
        once.call(null, wireError("unknownClient", "Unknown CallClient $clientId"))
        return@post
      }
      val trackName = CustomTrackName(name)
      if (update) {
        client.updateCustomVideoTrack(trackName, source) { once.call(null, it.error?.msg) }
      } else {
        client.addCustomVideoTrack(trackName, source) { once.call(null, it.error?.msg) }
      }
    }
  }

  private fun customAudio(clientId: Int, name: String, source: CustomAudioSource, update: Boolean, callback: (String?, String?) -> Unit) {
    val once = OnceCallback(callback)
    main.post {
      val client = clients[clientId]?.client
      if (client == null) {
        once.call(null, wireError("unknownClient", "Unknown CallClient $clientId"))
        return@post
      }
      val trackName = CustomTrackName(name)
      if (update) {
        client.updateCustomAudioTrack(trackName, source) { once.call(null, it.error?.msg) }
      } else {
        client.addCustomAudioTrack(trackName, source) { once.call(null, it.error?.msg) }
      }
    }
  }

  fun perform(clientId: Int, action: String, payload: JSONObject, callback: (String?, String?) -> Unit) {
    val once = OnceCallback(callback)
    if (clientId == 0) {
      main.post {
        SystemCallCenter.perform(action, payload, once::call)
      }
      return
    }
    main.post {
      val box = clients[clientId]
      if (box == null) {
        once.call(null, "Unknown CallClient $clientId")
        return@post
      }
      try {
        box.perform(action, payload, once::call)
      } catch (error: Exception) {
        once.call(null, error.message ?: error.toString())
      }
    }
  }

  fun onBackgroundServiceFailed(message: String?) {
    val failure = backgroundServiceFailure(message)
    main.post {
      clients.values.forEach {
        it.publishError(failure.code, failure.message)
      }
    }
  }

  fun captureEnabled(): Pair<Boolean, Boolean> {
    var camera = false
    var microphone = false
    clients.values.forEach { box ->
      try {
        val inputs = box.client.inputs()
        camera = camera || inputs.camera.isEnabled
        microphone = microphone || inputs.microphone.isEnabled
      } catch (error: Exception) {
        // A client released mid-update no longer has a capture to declare.
      }
    }
    return camera to microphone
  }

  fun syncOngoingCall() {
    val context = DailyRuntime.applicationContextOrNull() ?: return
    if (SystemCallCenter.isActive()) {
      DailyOngoingMeetingForegroundService.stop(context)
      TelecomCallService.updateForeground()
      return
    }
    val joined = clients.values.filter { it.client.callState() == CallState.joined }
    if (joined.isEmpty()) {
      DailyOngoingMeetingForegroundService.stop(context)
      return
    }
    val activity = DailyRuntime.currentActivity() ?: return
    val camera = joined.any { it.client.inputs().camera.isEnabled }
    val microphone = joined.any { it.client.inputs().microphone.isEnabled }
    val notice = RuntimeConfig.notification
    DailyOngoingMeetingForegroundService.start(
      activity.javaClass,
      notice.title,
      notice.text,
      notice.iconName,
      meetingForegroundTypeMask(camera, microphone),
      context,
    )
  }

  private fun appContext(): Context = DailyRuntime.applicationContext()

}

private class ClientBox(
  private val clientId: Int,
  val client: CallClient,
) : CallClientListener {
  private var revision = 0
  private var activeSpeakerJson: Any = JSONObject.NULL
  private var networkStatsJson: Any = JSONObject.NULL
  private var lastCallConfiguration = "null"
  fun perform(action: String, payload: JSONObject, callback: (String?, String?) -> Unit) {
    when (action) {
      "join" -> join(payload, callback)
      "leave" -> {
        SystemCallCenter.requestLocalEnd()
        client.leave {
          if (it.error?.msg != null) {
            finish(it.error?.msg, callback)
          } else {
            clearTransientState()
            callback(snapshot(), null)
          }
        }
      }
      "callConfigFor" -> callConfigFor(payload, callback)
      "setUserName" -> client.setUserName(payload.getString("userName")) { finish(it.error?.msg, callback) }
      "setProxyUrl" -> client.setProxyUrl(payload.optStringOrNull("proxyUrl")) { finish(it.error?.msg, callback) }
      "setIceConfig" -> client.setIceConfig(iceConfig(payload.optJSONObject("iceConfig"))) { finish(it.error?.msg, callback) }
      "setInputsEnabled" -> {
        if (payload.has("microphone")) {
          SystemCallCenter.pushMicrophone(payload.getBoolean("microphone"))
        }
        client.setInputsEnabled(
          camera = payload.optBooleanOrNull("camera"),
          microphone = payload.optBooleanOrNull("microphone"),
        ) { finish(it.error?.msg, callback) { snapshot() } }
      }
      "updateInputs" -> updateInputs(payload, callback)
      "setIsPublishing" -> client.setIsPublishing(
        camera = payload.optBooleanOrNull("camera"),
        microphone = payload.optBooleanOrNull("microphone"),
      ) { finish(it.error?.msg, callback) { snapshot() } }
      "updatePublishing" -> updatePublishing(payload, callback)
      "setCameraTorch" -> client.setCameraTorch(payload.getBoolean("enabled")) { finish(it.error?.msg, callback) }
      "setCameraZoom" -> client.setCameraZoom(payload.getDouble("ratio")) { finish(it.error?.msg, callback) }
      "setAudioDevice" -> {
        val deviceId = payload.getString("deviceId")
        val route = audioRoute(deviceId)
        if (route == null) {
          callback(null, wireError("invalidRequest", "Unknown audio device $deviceId"))
        } else {
          try {
            val active = selectPlaybackRoute(route.daily)
            SystemCallCenter.pushAudioDevice(route.telecom)
            emit("audioDeviceUpdated", JSONObject().put("deviceId", active))
            callback(snapshot(), null)
          } catch (error: Exception) {
            val failure = (error as? java.lang.reflect.InvocationTargetException)?.targetException ?: error
            callback(null, wireError("daily", failure.message ?: "Could not set the audio device"))
          }
        }
      }
      "setSubscriptionState" -> setSubscription(payload, callback)
      "updateSubscriptions" -> updateSubscriptions(payload, callback)
      "updateSubscriptionProfiles" -> updateSubscriptionProfiles(payload, callback)
      "setSubscriptionProfile" -> client.setSubscriptionProfile(
        participantId(payload.getString("participantId")),
        SubscriptionProfile(payload.getString("profile")),
      ) { finish(it.error?.msg, callback) }
      "updatePermissions" -> updatePermissions(payload, callback)
      "updateRemoteParticipants" -> updateRemotes(payload, callback)
      "ejectRemoteParticipants" -> client.ejectRemoteParticipants(idList(payload.getJSONArray("ids"))) { finish(it.error?.msg, callback) }
      "sendAppMessage" -> client.sendAppMessage(jsonForAppMessage(payload.getString("message")), recipient(payload)) { finish(it.error?.msg, callback) }
      "stopScreenShare" -> client.stopScreenShare {
        DailyRuntime.applicationContextOrNull()?.let { ctx ->
          DailyScreenShareForegroundService.stop(ctx)
        }
        finish(it.error?.msg, callback)
      }
      "startRecording" -> {
        val streaming = optionalStreamingSettings(payload.optJSONObject("streamingSettings"))
        if (streaming.error != null) {
          callback(null, streaming.error)
        } else {
          client.startRecording(
            streamingSettings = streaming.value,
            streamId = streamId(payload.optStringOrNull("streamId")),
            forceNew = if (payload.optBoolean("forceNew", false)) StreamingStartMode.forceNew else StreamingStartMode.onlyIfNotAlreadyStreaming,
          ) { result ->
            val error = result.error?.msg
            if (error != null) callback(null, error) else callback(JSONObject().put("streamId", result.success?.id?.toString() ?: "").toString(), null)
          }
        }
      }
      "stopRecording" -> client.stopRecording(streamId(payload.optStringOrNull("streamId"))) { finish(it.error?.msg, callback) }
      "updateRecording" -> updateCloudLayout(payload, callback) { layout, stream ->
        client.updateRecording(StreamingUpdateSettings(layout = layout), stream) { finish(it.error?.msg, callback) }
      }
      "startLiveStream" -> startLiveStream(payload, callback)
      "stopLiveStream" -> client.stopLiveStream(streamId(payload.optStringOrNull("streamId"))) { finish(it.error?.msg, callback) }
      "updateLiveStream" -> updateCloudLayout(payload, callback) { layout, stream ->
        client.updateLiveStream(StreamingUpdateSettings(layout = layout), stream) { finish(it.error?.msg, callback) }
      }
      "addLiveStreamingEndpoints" -> {
        val endpoints = endpoints(payload)
        if (endpoints !is LiveStreamEndpoints.Preconfigured) {
          callback(null, "addLiveStreamingEndpoints only accepts preconfigured endpoints")
        } else {
          client.addLiveStreamingEndpoints(endpoints, streamId(payload.optStringOrNull("streamId"))) { finish(it.error?.msg, callback) }
        }
      }
      "removeLiveStreamingEndpoints" -> {
        val endpoints = endpoints(payload)
        if (endpoints !is LiveStreamEndpoints.Preconfigured) {
          callback(null, "removeLiveStreamingEndpoints only accepts preconfigured endpoints")
        } else {
          client.removeLiveStreamingEndpoints(endpoints, streamId(payload.optStringOrNull("streamId"))) { finish(it.error?.msg, callback) }
        }
      }
      "startTranscription" -> client.startTranscription(transcription(payload)) { finish(it.error?.msg, callback) }
      "stopTranscription" -> client.stopTranscription { finish(it.error?.msg, callback) }
      "startLocalAudioLevelObserver" -> client.startLocalAudioLevelObserver(interval(payload)) { finish(it.error?.msg, callback) }
      "stopLocalAudioLevelObserver" -> client.stopLocalAudioLevelObserver { finish(it.error?.msg, callback) }
      "startRemoteParticipantsAudioLevelObserver" -> client.startRemoteParticipantsAudioLevelObserver(interval(payload)) { finish(it.error?.msg, callback) }
      "stopRemoteParticipantsAudioLevelObserver" -> client.stopRemoteParticipantsAudioLevelObserver { finish(it.error?.msg, callback) }
      "snapshot" -> callback(snapshot(), null)
      else -> callback(null, "Unsupported action $action")
    }
  }

  fun startScreenShare(intent: Intent, callback: (String?, String?) -> Unit) {
    client.startScreenShare(intent) { finish(it.error?.msg, callback) }
  }

  private fun updatePublishing(payload: JSONObject, callback: (String?, String?) -> Unit) {
    val camera = payload.optJSONObject("camera")?.let { videoPublishingUpdate(it) }
    if (camera?.error != null) {
      callback(null, camera.error)
      return
    }
    val screen = payload.optJSONObject("screenVideo")?.let { videoPublishingUpdate(it) }
    if (screen?.error != null) {
      callback(null, screen.error)
      return
    }
    val microphone = payload.optJSONObject("microphone")?.let { audioPublishingUpdate(it) }
    if (microphone?.error != null) {
      callback(null, microphone.error)
      return
    }
    val customVideo = payload.optJSONObject("customVideo")?.let { customVideoPublishingUpdate(it) }
    if (customVideo?.error != null) {
      callback(null, customVideo.error)
      return
    }
    val customAudio = payload.optJSONObject("customAudio")?.let { customAudioPublishingUpdate(it) }
    if (customAudio?.error != null) {
      callback(null, customAudio.error)
      return
    }
    client.updatePublishing(
      PublishingSettingsUpdate(
        camera = camera?.value,
        microphone = microphone?.value,
        screenVideo = screen?.value?.let {
          ScreenVideoPublishingSettingsUpdate(isPublishing = it.isPublishing, sendSettings = it.sendSettings)
        },
        customVideo = customVideo?.value,
        customAudio = customAudio?.value,
      ),
    ) { finish(it.error?.msg, callback) { snapshot() } }
  }

  private fun updateInputs(payload: JSONObject, callback: (String?, String?) -> Unit) {
    val camera = payload.optJSONObject("camera")?.let { cameraUpdate(it) }
    val microphone = payload.optJSONObject("microphone")?.let { microphoneUpdate(it) }
    val screenVideo = payload.optJSONObject("screenVideo")?.takeIf { it.has("isEnabled") }?.let {
      ScreenVideoInputSettingsUpdate(isEnabled = if (it.getBoolean("isEnabled")) Enable() else Disable())
    }
    client.updateInputs(
      InputSettingsUpdate(camera = camera, microphone = microphone, screenVideo = screenVideo),
    ) { finish(it.error?.msg, callback) { snapshot() } }
  }

  private fun cameraUpdate(camera: JSONObject): CameraInputSettingsUpdate? {
    val builder = CameraInputSettingsUpdate.Builder()
    var changed = false
    if (camera.has("isEnabled") && !camera.isNull("isEnabled")) {
      builder.withEnabled(camera.getBoolean("isEnabled"))
      changed = true
    }
    val settings = videoTrackSettings(camera)
    if (settings != null) {
      builder.withSettings(settings)
      changed = true
    }
    return if (changed) builder.build() else null
  }

  private fun microphoneUpdate(microphone: JSONObject): MicrophoneInputSettingsUpdate? {
    val enabled = if (microphone.has("isEnabled") && !microphone.isNull("isEnabled")) {
      StateBoolean.from<StateBoolean>(microphone.getBoolean("isEnabled"))
    } else {
      null
    }
    val settings = if (microphone.has("deviceId")) {
      val device: co.daily.settings.Update<Device> = if (microphone.isNull("deviceId")) {
        FromDefaults()
      } else {
        Device(microphone.getString("deviceId"))
      }
      AudioMediaTrackSettingsUpdate(deviceId = device)
    } else {
      null
    }
    if (enabled == null && settings == null) return null
    return MicrophoneInputSettingsUpdate(isEnabled = enabled, settings = settings)
  }

  fun publishError(code: String, message: String) {
    emit("error", JSONObject().put("code", code).put("message", message))
  }

  fun publishEvent(type: String, payload: JSONObject) {
    emit(type, payload)
  }

  private fun join(payload: JSONObject, callback: (String?, String?) -> Unit) {
    val system = payload.optJSONObject("systemCall")
    if (system != null) {
      SystemCallCenter.beginOutgoing(system) { ready, error ->
        if (error != null) {
          callback(null, error)
        } else if (!ready) {
          callback(null, wireError("systemCallEnded", "System call ended before audio started"))
        } else {
          joinDaily(payload, callback)
        }
      }
      return
    }
    joinDaily(payload, callback)
  }

  private fun joinDaily(payload: JSONObject, callback: (String?, String?) -> Unit) {
    val url = payload.optStringOrNull("url")
    val failure = joinFailureReason(url)
    if (url == null || failure != null) {
      SystemCallCenter.reportFailed()
      callback(null, wireError("daily", failure ?: "A room URL is required"))
      return
    }
    val token = payload.optStringOrNull("token")?.let { MeetingToken(it) }
    val settings = payload.optJSONObject("clientSettings")?.let { joinSettings(it) }
    client.join(url, token, settings, RequestListenerWithData { result ->
      val error = result.error?.msg
      if (error != null) {
        SystemCallCenter.reportFailed()
        callback(null, error)
      } else {
        SystemCallCenter.reportConnected()
        callback(snapshot(), null)
      }
    })
  }

  private fun callConfigFor(payload: JSONObject, callback: (String?, String?) -> Unit) {
    val token = payload.optStringOrNull("token")?.let { MeetingToken(it) }
    client.callConfigFor(payload.getString("url"), token) { result ->
      val error = result.error?.msg
      if (error != null) {
        callback(null, error)
      } else {
        val config = result.success
        if (config == null) callback(null, "Call configuration was empty") else callback(callConfigJson(config), null)
      }
    }
  }

  private fun setSubscription(payload: JSONObject, callback: (String?, String?) -> Unit) {
    val id = participantId(payload.getString("participantId"))
    if (payload.has("state")) {
      client.setSubscriptionState(id, subscriptionState(payload.getString("state"))) { finish(it.error?.msg, callback) }
      return
    }
    val media = mediaSubscriptionUpdate(payload)
    if (media.error != null) {
      callback(null, media.error)
      return
    }
    val update: Map<ParticipantId, co.daily.settings.Update<SubscriptionSettingsUpdate>> =
      mapOf(id to SubscriptionSettingsUpdate(media = media.value))
    client.updateSubscriptionsForParticipants(update) { finish(it.error?.msg, callback) }
  }

  private fun updatePermissions(payload: JSONObject, callback: (String?, String?) -> Unit) {
    val id = payload.optStringOrNull("participantId")
    if (id == null) {
      callback(null, "A participant id is required")
      return
    }
    val localId = client.participants().local.id.uuid.toString()
    if (id.equals(localId, ignoreCase = true)) {
      client.updatePermissions(permissions(payload)) { finish(it.error?.msg, callback) }
      return
    }
    client.updateRemoteParticipants(
      mapOf(participantId(id) to RemoteParticipantUpdate(permissions(payload), null)),
    ) { finish(it.error?.msg, callback) }
  }

  private fun updateRemotes(payload: JSONObject, callback: (String?, String?) -> Unit) {
    val updates = HashMap<ParticipantId, RemoteParticipantUpdate>()
    val keys = payload.keys()
    while (keys.hasNext()) {
      val key = keys.next()
      val value = payload.getJSONObject(key)
      val permissions = value.optJSONObject("permissions")?.let { permissions(it) }
      val inputs = value.optJSONObject("inputsEnabled")?.let {
        RemoteInputsEnabledUpdate(
          microphone = it.optBooleanOrNull("microphone"),
          camera = it.optBooleanOrNull("camera"),
        )
      }
      updates[participantId(key)] = RemoteParticipantUpdate(permissions, inputs)
    }
    client.updateRemoteParticipants(updates) { finish(it.error?.msg, callback) }
  }

  private fun startLiveStream(payload: JSONObject, callback: (String?, String?) -> Unit) {
    val streaming = optionalStreamingSettings(payload.optJSONObject("streamingSettings"))
    if (streaming.error != null) {
      callback(null, streaming.error)
      return
    }
    client.startLiveStream(
      endpoints = endpoints(payload),
      streamingSettings = streaming.value,
      streamId = streamId(payload.optStringOrNull("streamId")),
      forceNew = if (payload.optBoolean("forceNew", false)) StreamingStartMode.forceNew else StreamingStartMode.onlyIfNotAlreadyStreaming,
    ) { result ->
      val error = result.error?.msg
      if (error != null) callback(null, error) else callback(JSONObject().put("streamId", result.success?.id?.toString() ?: "").toString(), null)
    }
  }

  private fun updateSubscriptions(payload: JSONObject, callback: (String?, String?) -> Unit) {
    val participants = payload.optJSONObject("participants")?.let { subscriptionUpdatesById(it) }
    if (participants?.error != null) {
      callback(null, participants.error)
      return
    }
    val profiles = payload.optJSONObject("participantsWithProfiles")?.let { subscriptionUpdatesByProfile(it) }
    if (profiles?.error != null) {
      callback(null, profiles.error)
      return
    }
    when {
      participants?.value != null && profiles?.value != null -> client.updateSubscriptions(participants.value, profiles.value) {
        finish(it.error?.msg, callback)
      }
      participants?.value != null -> client.updateSubscriptionsForParticipants(participants.value) { finish(it.error?.msg, callback) }
      profiles?.value != null -> client.updateSubscriptionsForParticipantsWithProfiles(profiles.value) { finish(it.error?.msg, callback) }
      else -> callback(snapshot(), null)
    }
  }

  private fun updateSubscriptionProfiles(payload: JSONObject, callback: (String?, String?) -> Unit) {
    val profiles = payload.optJSONObject("profiles")
    if (profiles == null) {
      callback(null, wireError("daily", "updateSubscriptionProfiles requires profiles"))
      return
    }
    val updates = HashMap<SubscriptionProfile, co.daily.settings.Update<MediaSubscriptionSettingsUpdate>>()
    val names = profiles.keys()
    while (names.hasNext()) {
      val name = names.next()
      val built = mediaSubscriptionUpdate(profiles.getJSONObject(name))
      if (built.error != null) {
        callback(null, built.error)
        return
      }
      updates[SubscriptionProfile(name)] = built.value!!
    }
    client.updateSubscriptionProfiles(updates) { finish(it.error?.msg, callback) }
  }

  private fun updateCloudLayout(
    payload: JSONObject,
    callback: (String?, String?) -> Unit,
    apply: (StreamingLayout, co.daily.model.streaming.StreamId?) -> Unit,
  ) {
    val layoutJson = payload.optJSONObject("layout")
    if (layoutJson == null) {
      callback(null, wireError("daily", "A layout is required"))
      return
    }
    val layout = streamingLayout(layoutJson)
    if (layout.error != null || layout.value == null) {
      callback(null, layout.error ?: wireError("daily", "A layout is required"))
      return
    }
    apply(layout.value, streamId(payload.optStringOrNull("streamId")))
  }

  private fun clearTransientState() {
    activeSpeakerJson = JSONObject.NULL
    networkStatsJson = JSONObject.NULL
  }

  private fun snapshot(): String {
    revision += 1
    val participants = client.participants()
    val json = JSONObject()
    json.put("rev", revision)
    json.put("callState", client.callState().toJsValue())
    json.put("participants", participantsJson(participants.local, participants.all.values))
    json.put("participantCounts", countsJson(client.participantCounts()))
    json.put("inputs", inputsJson(client.inputs()))
    json.put("publishing", publishingJson(client.publishing()))
    json.put("availableDevices", devicesJson(client.availableDevices()))
    json.put("audioDevice", client.audioDevice() ?: JSONObject.NULL)
    json.put("activeSpeaker", activeSpeakerJson)
    json.put("networkStats", networkStatsJson)
    json.put("callConfiguration", client.callConfiguration()?.let { JSONObject(callConfigJson(it)) } ?: JSONObject.NULL)
    return withCommandSnapshotFields(json, subscriptionsJson(), subscriptionProfilesJson()).toString()
  }

  private fun emit(type: String, payload: JSONObject) {
    revision += 1
    val wrapped = JSONObject().put("rev", revision).put("data", payload)
    DailyClientRegistry.eventSink?.emit(clientId, type, wrapped.toString())
    if (type == "participantJoined" || type == "participantUpdated" || type == "participantLeft") {
      DailyClientRegistry.scheduleRefreshAll()
    }
    if (type == "callStateUpdated") {
      DailyClientRegistry.syncOngoingCall()
    }
  }

  override fun onCallStateUpdated(state: CallState) {
    emit("callStateUpdated", JSONObject().put("state", state.toJsValue()))
    val encoded = client.callConfiguration()?.let { callConfigJson(it) } ?: "null"
    if (encoded != lastCallConfiguration) {
      lastCallConfiguration = encoded
      val value: Any = if (encoded == "null") JSONObject.NULL else JSONObject(encoded)
      emit("callConfigurationUpdated", JSONObject().put("callConfiguration", value))
    }
  }

  override fun onParticipantJoined(participant: Participant) {
    emit("participantJoined", participantJson(participant))
  }

  override fun onParticipantUpdated(participant: Participant) {
    emit("participantUpdated", participantJson(participant))
  }

  override fun onParticipantLeft(participant: Participant, reason: ParticipantLeftReason) {
    emit(
      "participantLeft",
      JSONObject()
        .put("participant", participantJson(participant))
        .put("reason", normalizeLeaveReason(reason.name)),
    )
  }

  override fun onParticipantCountsUpdated(newParticipantCounts: ParticipantCounts) {
    emit("participantCountsUpdated", countsJson(newParticipantCounts))
  }

  override fun onActiveSpeakerChanged(activeSpeaker: Participant?) {
    val json: Any = if (activeSpeaker == null) JSONObject.NULL else participantJson(activeSpeaker)
    activeSpeakerJson = json
    emit("activeSpeakerChanged", JSONObject().put("participant", json))
  }

  override fun onInputsUpdated(inputSettings: InputSettings) {
    emit("inputsUpdated", inputsJson(inputSettings))
    DailyClientRegistry.syncOngoingCall()
  }

  override fun onPublishingUpdated(publishingSettings: PublishingSettings) {
    emit("publishingUpdated", publishingJson(publishingSettings))
    DailyClientRegistry.syncOngoingCall()
  }

  override fun onAvailableDevicesUpdated(availableDevices: AvailableDevices) {
    emit("availableDevicesUpdated", devicesJson(availableDevices))
  }

  override fun onError(message: String) {
    emit("error", JSONObject().put("message", message))
  }

  override fun onAppMessage(message: String, from: ParticipantId) {
    emit("appMessage", JSONObject().put("message", appMessageText(message)).put("from", normalizeParticipantId(from.uuid.toString())))
  }

  override fun onAppMessageFromRestApi(message: String) {
    emit("appMessageFromRestApi", JSONObject().put("message", appMessageText(message)))
  }

  override fun onNetworkStatsUpdated(newNetworkStatistics: NetworkStats) {
    val body = networkStatsBody(newNetworkStatistics)
    networkStatsJson = body
    emit("networkStatsUpdated", body)
  }

  override fun onNetworkConnectionStatusUpdated(status: NetworkConnectionStatusUpdate) {
    emit(
      "networkConnectionStatusUpdated",
      JSONObject().put("status", connectionStatusText(status.connection.name, status.event.name)),
    )
  }

  override fun onLocalAudioLevel(audioLevel: Float) {
    DailyClientRegistry.audioLevelSink?.emit(clientId, audioLevel.toDouble(), "")
  }

  override fun onRemoteParticipantsAudioLevel(participantsAudioLevel: Map<ParticipantId, Float>) {
    val json = JSONObject()
    participantsAudioLevel.forEach { (id, level) ->
      json.put(normalizeParticipantId(id.uuid.toString()), level.toDouble())
    }
    DailyClientRegistry.remoteAudioLevelsSink?.emit(clientId, json.toString())
  }

  override fun onSubscriptionsUpdated(subscriptions: Map<ParticipantId, SubscriptionSettings>) {
    emit("subscriptionsUpdated", subscriptionsJson(subscriptions))
  }

  override fun onSubscriptionProfilesUpdated(subscriptionProfiles: Map<SubscriptionProfile, SubscriptionProfileSettings>) {
    emit("subscriptionProfilesUpdated", subscriptionProfilesJson(subscriptionProfiles))
  }

  private fun subscriptionsJson(
    subscriptions: Map<ParticipantId, SubscriptionSettings> = client.subscriptions(),
  ): JSONObject {
    val json = JSONObject()
    subscriptions.forEach { (id, settings) ->
      json.put(
        normalizeParticipantId(id.uuid.toString()),
        JSONObject()
          .put("profile", settings.profile.id ?: JSONObject.NULL)
          .put("media", subscriptionMediaJson(settings.media)),
      )
    }
    return json
  }

  private fun subscriptionProfilesJson(
    subscriptionProfiles: Map<SubscriptionProfile, SubscriptionProfileSettings> = client.subscriptionProfiles(),
  ): JSONObject {
    val json = JSONObject()
    subscriptionProfiles.forEach { (profile, settings) ->
      json.put(profile.id ?: "base", subscriptionMediaJson(settings))
    }
    return json
  }

  override fun onRecordingStarted(status: RecordingStatus) {
    emit("recordingStarted", recordingStatusJson(status))
  }

  override fun onRecordingStopped(streamId: StreamId) {
    emit("recordingStopped", JSONObject().put("streamId", streamId.id.toString()))
  }

  override fun onRecordingError(streamId: StreamId, message: String) {
    emit("recordingError", JSONObject().put("streamId", streamId.id.toString()).put("message", message))
  }

  override fun onLiveStreamStarted(status: LiveStreamStatus) {
    emit("liveStreamStarted", liveStreamStatusJson(status))
  }

  override fun onLiveStreamStopped(streamId: StreamId) {
    emit("liveStreamStopped", JSONObject().put("streamId", streamId.id.toString()))
  }

  override fun onLiveStreamError(streamId: StreamId, message: String) {
    emit("liveStreamError", JSONObject().put("streamId", streamId.id.toString()).put("message", message))
  }

  override fun onLiveStreamWarning(streamId: StreamId, message: String) {
    emit("liveStreamWarning", JSONObject().put("streamId", streamId.id.toString()).put("message", message))
  }

  override fun onTranscriptionStarted(status: TranscriptionStatus) {
    emit(
      "transcriptionStarted",
      JSONObject()
        .put("transcriptId", status.transcriptId ?: JSONObject.NULL)
        .put("startedBy", status.startedBy?.let { normalizeParticipantId(it.uuid.toString()) } ?: JSONObject.NULL)
        .put("language", status.language ?: JSONObject.NULL)
        .put("model", status.model ?: JSONObject.NULL),
    )
  }

  override fun onTranscriptionStopped(updatedBy: ParticipantId?, stoppedByError: Boolean) {
    emit("transcriptionStopped", JSONObject().put("stoppedByError", stoppedByError))
  }

  override fun onTranscriptionMessage(data: TranscriptionMessageData) {
    val body = JSONObject()
      .put("participantId", normalizeParticipantId(data.participantId.uuid.toString()))
      .put("text", data.text)
      .put("timestamp", data.timestamp)
    data.rawResponse?.let { body.put("rawResponse", dailyJsonObject(it)) }
    emit("transcriptionMessage", body)
  }

  override fun onTranscriptionError(message: String) {
    emit("transcriptionError", JSONObject().put("message", message))
  }
}

private fun jsonForAppMessage(message: String): String {
  val trimmed = message.trim()
  val alreadyJson = try {
    when {
      trimmed.startsWith("{") -> {
        JSONObject(trimmed)
        true
      }
      trimmed.startsWith("[") -> {
        JSONArray(trimmed)
        true
      }
      trimmed.startsWith("\"") -> {
        JSONArray("[$trimmed]").getString(0)
        true
      }
      else -> false
    }
  } catch (_: Exception) {
    false
  }
  return if (alreadyJson) message else JSONObject.quote(message)
}

private fun appMessageText(message: String): String {
  val trimmed = message.trim()
  if (!trimmed.startsWith("\"")) {
    return message
  }
  return try {
    JSONArray("[$trimmed]").getString(0)
  } catch (_: Exception) {
    message
  }
}

private fun finish(error: String?, callback: (String?, String?) -> Unit, success: () -> String = { "{}" }) {
  if (error != null) callback(null, error) else callback(success(), null)
}

private fun participantId(id: String) = ParticipantId(UUID.fromString(id))

private fun streamId(id: String?) = id?.let { StreamId(UUID.fromString(it)) }

private fun subscriptionState(name: String) = SubscriptionState.valueOf(name)

private fun interval(payload: JSONObject): Long? {
  val value = payload.optLong("intervalMs", 0L)
  return if (value <= 0L) null else value
}

private fun idList(array: JSONArray): List<ParticipantId> {
  val ids = ArrayList<ParticipantId>()
  for (index in 0 until array.length()) {
    ids.add(participantId(array.getString(index)))
  }
  return ids
}

private fun recipient(payload: JSONObject): Recipient {
  val to = payload.optStringOrNull("to") ?: return Recipient.All
  return Recipient.Participant(participantId(to))
}

private fun permissions(json: JSONObject): ParticipantPermissionsUpdate {
  val canSend = json.optJSONArray("canSend")?.let { array ->
    val values = HashSet<CanSendPermission>()
    for (index in 0 until array.length()) values.add(CanSendPermission.valueOf(array.getString(index)))
    values
  }
  val canAdmin = json.optJSONArray("canAdmin")?.let { array ->
    val values = HashSet<CanAdminPermission>()
    for (index in 0 until array.length()) values.add(CanAdminPermission.valueOf(array.getString(index)))
    values
  }
  return ParticipantPermissionsUpdate(
    hasPresence = json.optBooleanOrNull("hasPresence"),
    canSend = canSend,
    canAdmin = canAdmin,
    canReceive = json.optJSONObject("canReceive")?.let { canReceiveUpdate(it) },
  )
}

private fun iceConfig(json: JSONObject?): IceConfig? {
  if (json == null) return null
  val serversJson = json.optJSONArray("iceServers") ?: JSONArray()
  val servers = ArrayList<IceServers>()
  for (index in 0 until serversJson.length()) {
    val server = serversJson.getJSONObject(index)
    val urls = ArrayList<String>()
    val urlArray = server.getJSONArray("urls")
    for (urlIndex in 0 until urlArray.length()) {
      urls.add(urlArray.getString(urlIndex))
    }
    servers.add(IceServers(server.optStringOrNull("username"), server.optStringOrNull("credential"), urls))
  }
  return IceConfig(iceServers = servers)
}

private fun endpoints(payload: JSONObject): LiveStreamEndpoints {
  val preconfigured = payload.optJSONArray("preconfigured")
  if (preconfigured != null) {
    val values = ArrayList<String>()
    for (index in 0 until preconfigured.length()) values.add(preconfigured.getString(index))
    return LiveStreamEndpoints.Preconfigured(values)
  }
  val rtmp = payload.optJSONArray("rtmpUrls") ?: JSONArray()
  val values = ArrayList<String>()
  for (index in 0 until rtmp.length()) values.add(rtmp.getString(index))
  return LiveStreamEndpoints.RTMPUrls(values)
}

private fun transcription(payload: JSONObject) = StartTranscriptionProperties(
  language = payload.optStringOrNull("language"),
  model = payload.optStringOrNull("model"),
  profanityFilter = payload.optBooleanOrNull("profanityFilter"),
  redact = payload.optJSONArray("redact")?.let { array ->
    val values = ArrayList<String>()
    for (index in 0 until array.length()) values.add(array.getString(index))
    values
  },
  punctuate = payload.optBooleanOrNull("punctuate"),
  endpointing = endpointing(payload),
  includeRawResponse = payload.optBooleanOrNull("includeRawResponse"),
  extra = payload.optJSONObject("extra")?.let { extra ->
    val mapped = HashMap<String, DailyJsonElement?>()
    val keys = extra.keys()
    while (keys.hasNext()) {
      val key = keys.next()
      mapped[key] = jsonToDaily(if (extra.isNull(key)) JSONObject.NULL else extra.get(key))
    }
    mapped
  },
)

private fun callConfigJson(config: CallConfiguration): String {
  val permissions = config.permissionsOnJoin
  val base = permissions.canReceive.base
  val canSend = JSONArray()
  permissions.canSend.forEach { canSend.put(it.name) }
  val canAdmin = JSONArray()
  permissions.canAdmin.forEach { canAdmin.put(it.name) }
  return JSONObject()
    .put("roomName", config.roomName)
    .put("isOwner", config.isOwner)
    .put("initialCameraEnabled", config.initialCameraEnabled)
    .put("initialMicrophoneEnabled", config.initialMicrophoneEnabled)
    .put("recordingMode", recordingModeName(config.recordingMode))
    .put("ejectAtRoomExpiration", config.ejectAtRoomExpiration)
    .put("ejectAtTokenExpiration", config.ejectAtTokenExpiration)
    .put("terseLoggingEnabled", config.terseLoggingEnabled)
    .put("initialUserName", config.initialUserName ?: JSONObject.NULL)
    .put("userId", config.userId ?: JSONObject.NULL)
    .put("roomExpiration", config.roomExpiration ?: JSONObject.NULL)
    .put("tokenExpiration", config.tokenExpiration ?: JSONObject.NULL)
    .put("roomNotBefore", config.roomNotBefore ?: JSONObject.NULL)
    .put("tokenNotBefore", config.tokenNotBefore ?: JSONObject.NULL)
    .put(
      "permissionsOnJoin",
      JSONObject()
        .put("hasPresence", permissions.hasPresence)
        .put("canSend", canSend)
        .put("canAdmin", canAdmin)
        .put("canReceive", canReceiveJson(permissions.canReceive)),
    )
    .toString()
}

private fun recordingModeName(mode: RecordingMode): String = when (mode) {
  RecordingMode.cloud -> "cloud"
  RecordingMode.cloudAudioOnly -> "cloud-audio-only"
  RecordingMode.rawTracks -> "raw-tracks"
  RecordingMode.local -> "local"
  RecordingMode.off -> "off"
}

private fun subscriptionMediaJson(media: MediaSubscriptionSettings) = JSONObject()
  .put("camera", media.camera.subscriptionState.name)
  .put("microphone", media.microphone.subscriptionState.name)
  .put("screenVideo", media.screenVideo.subscriptionState.name)
  .put("screenAudio", media.screenAudio.subscriptionState.name)
  .put("customVideo", namedTracks(media.customVideo) { it.subscriptionState.name })
  .put("customAudio", namedTracks(media.customAudio) { it.subscriptionState.name })
  .put("receiveSettings", JSONObject()
    .put("camera", JSONObject().put("maxQuality", media.camera.receiveSettings.maxQuality.name))
    .put("screenVideo", JSONObject().put("maxQuality", media.screenVideo.receiveSettings.maxQuality.name))
    .put("customVideo", namedTracks(media.customVideo) {
      JSONObject().put("maxQuality", it.receiveSettings.maxQuality.name)
    }))

private fun participantsJson(local: Participant, all: Collection<Participant>): JSONObject {
  val allJson = JSONObject()
  all.forEach { allJson.put(normalizeParticipantId(it.id.uuid.toString()), participantJson(it)) }
  return JSONObject().put("local", participantJson(local)).put("all", allJson)
}

private fun participantJson(participant: Participant): JSONObject {
  val info = JSONObject()
    .put("isLocal", participant.info.isLocal)
    .put("isOwner", participant.info.isOwner)
    .put("userId", participant.info.userId ?: JSONObject.NULL)
    .put("userName", participant.info.userName ?: JSONObject.NULL)
  val media = participant.media?.let {
    JSONObject()
      .put("camera", trackJson(it.camera.state, it.camera.subscribed.name, it.camera.offReasons))
      .put("microphone", trackJson(it.microphone.state, it.microphone.subscribed.name, it.microphone.offReasons))
      .put("screenVideo", trackJson(it.screenVideo.state, it.screenVideo.subscribed.name, it.screenVideo.offReasons))
      .put("screenAudio", trackJson(it.screenAudio.state, it.screenAudio.subscribed.name, it.screenAudio.offReasons))
      .put("customVideo", namedTracks(it.customVideo) { info -> trackJson(info.state, info.subscribed.name, info.offReasons) })
      .put("customAudio", namedTracks(it.customAudio) { info -> trackJson(info.state, info.subscribed.name, info.offReasons) })
  }
  return JSONObject()
    .put("id", normalizeParticipantId(participant.id.uuid.toString()))
    .put("info", info)
    .put("media", media ?: JSONObject.NULL)
}

private fun trackJson(state: co.daily.model.MediaState, subscribed: String, offReasons: Set<co.daily.model.MediaOffReason>?) =
  JSONObject()
    .put("state", state.name)
    .put("subscribed", subscribed)
    .apply {
      if (state == co.daily.model.MediaState.off && offReasons != null) {
        val reasons = JSONArray()
        offReasons.forEach { reasons.put(it.name) }
        put("offReasons", reasons)
      }
    }

private fun countsJson(counts: ParticipantCounts) =
  JSONObject().put("present", counts.present).put("hidden", counts.hidden)

private fun inputsJson(inputs: InputSettings) = JSONObject()
  .put("camera", JSONObject()
    .put("isEnabled", inputs.camera.isEnabled)
    .put("settings", cameraSettingsJson(inputs.camera.settings)))
  .put("microphone", JSONObject()
    .put("isEnabled", inputs.microphone.isEnabled)
    .put("settings", JSONObject().put("deviceId", inputs.microphone.settings.deviceId ?: JSONObject.NULL)))
  .put("screenVideo", JSONObject().put("isEnabled", inputs.screenVideo.isEnabled))
  .put("customVideo", namedTracks(inputs.customVideo) { JSONObject().put("isEnabled", it.isEnabled) })
  .put("customAudio", namedTracks(inputs.customAudio) { JSONObject().put("isEnabled", it.isEnabled) })

private fun publishingJson(publishing: PublishingSettings) = JSONObject()
  .put("camera", JSONObject()
    .put("isPublishing", publishing.camera.isPublishing)
    .put("sendSettings", videoSendJson(publishing.camera.sendSettings)))
  .put("microphone", JSONObject()
    .put("isPublishing", publishing.microphone.isPublishing)
    .put("sendSettings", audioSendJson(publishing.microphone.sendSettings)))
  .put("screenVideo", JSONObject()
    .put("isPublishing", publishing.screenVideo.isPublishing)
    .put("sendSettings", videoSendJson(publishing.screenVideo.sendSettings)))
  .put("customVideo", namedTracks(publishing.customVideo) {
    JSONObject()
      .put("isPublishing", it.isPublishing)
      .put("sendSettings", videoSendJson(it.sendSettings))
  })
  .put("customAudio", namedTracks(publishing.customAudio) {
    JSONObject()
      .put("isPublishing", it.isPublishing)
      .put("sendSettings", audioSendJson(it.sendSettings))
  })

private fun videoSendJson(settings: VideoSendSettings) = JSONObject()
  .put("allowAdaptiveLayers", settings.allowAdaptiveLayers)
  .put("preferredCodec", settings.preferredCodec.name)
  .put("startBitrate", settings.startBitrate)
  .put("adaptiveLayerMaxBitrate", settings.adaptiveLayerMaxBitrate ?: JSONObject.NULL)
  .put("maxQuality", settings.maxQuality.name)
  .put("encodings", encodingsJson(settings.encodings))

private fun encodingsJson(encodings: Map<co.daily.settings.VideoSendSettingsMaxQuality, co.daily.settings.VideoEncodingSettings>): JSONObject {
  val json = JSONObject()
  encodings.forEach { (quality, layer) ->
    json.put(
      quality.name,
      JSONObject()
        .put("maxBitrate", layer.maxBitrate)
        .put("maxFramerate", layer.maxFramerate)
        .put("scaleResolutionDownBy", layer.scaleResolutionDownBy),
    )
  }
  return json
}

private fun audioSendJson(settings: co.daily.settings.AudioSendSettings) = JSONObject()
  .put("channelConfig", settings.channelConfig.name)
  .put("bitrate", settings.bitRate ?: JSONObject.NULL)

private fun cameraSettingsJson(settings: co.daily.settings.VideoMediaTrackSettings) = JSONObject()
  .put("deviceId", settings.deviceId ?: JSONObject.NULL)
  .put("width", settings.width)
  .put("height", settings.height)
  .put("frameRate", settings.frameRate)
  .put("facingMode", settings.facingMode.name)
  .put("torch", settings.torch)
  .put("zoom", settings.zoom)

private fun networkStatsBody(stats: NetworkStats): JSONObject {
  val latest = stats.stats.latest
  return JSONObject()
    .put("quality", stats.quality)
    .put("threshold", stats.threshold.name)
    .put("previousThreshold", stats.previousThreshold?.name ?: JSONObject.NULL)
    .put(
      "stats",
      JSONObject()
        .put(
          "latest",
          JSONObject()
            .put("receiveBitsPerSecond", latest.receiveBitsPerSecond ?: JSONObject.NULL)
            .put("sendBitsPerSecond", latest.sendBitsPerSecond ?: JSONObject.NULL)
            .put("timestamp", latest.timestamp ?: JSONObject.NULL)
            .put("videoRecvBitsPerSecond", latest.videoRecvBitsPerSecond ?: JSONObject.NULL)
            .put("videoSendBitsPerSecond", latest.videoSendBitsPerSecond ?: JSONObject.NULL)
            .put("videoRecvPacketLoss", latest.videoRecvPacketLoss ?: JSONObject.NULL)
            .put("videoSendPacketLoss", latest.videoSendPacketLoss ?: JSONObject.NULL)
            .put("totalRecvPacketLoss", latest.totalRecvPacketLoss ?: JSONObject.NULL)
            .put("totalSendPacketLoss", latest.totalSendPacketLoss ?: JSONObject.NULL),
        )
        .put("worstVideoReceivePacketLoss", stats.stats.worstVideoReceivePacketLoss ?: JSONObject.NULL)
        .put("worstVideoSendPacketLoss", stats.stats.worstVideoSendPacketLoss ?: JSONObject.NULL),
    )
}

private fun canReceiveJson(permission: co.daily.model.CanReceivePermission): JSONObject {
  val json = JSONObject().put("base", canReceiveMediaJson(permission.base))
  permission.byUserId?.let { json.put("byUserId", partialReceiveMap(it)) }
  permission.byParticipantId?.let { map ->
    val mapped = JSONObject()
    map.forEach { (id, media) -> mapped.put(normalizeParticipantId(id), canReceivePartialJson(media)) }
    json.put("byParticipantId", mapped)
  }
  return json
}

private fun canReceiveMediaJson(media: co.daily.model.CanReceiveMediaPermissionFull) = JSONObject()
  .put("camera", media.camera)
  .put("microphone", media.microphone)
  .put("screenVideo", media.screenVideo)
  .put("screenAudio", media.screenAudio)
  .put("customVideo", JSONObject(media.customVideo))
  .put("customAudio", JSONObject(media.customAudio))

private fun canReceivePartialJson(media: co.daily.model.CanReceiveMediaPermissionPartial): JSONObject {
  val json = JSONObject()
  media.camera?.let { json.put("camera", it) }
  media.microphone?.let { json.put("microphone", it) }
  media.screenVideo?.let { json.put("screenVideo", it) }
  media.screenAudio?.let { json.put("screenAudio", it) }
  media.customVideo?.let { json.put("customVideo", JSONObject(it)) }
  media.customAudio?.let { json.put("customAudio", JSONObject(it)) }
  return json
}

private fun partialReceiveMap(map: Map<String, co.daily.model.CanReceiveMediaPermissionPartial>): JSONObject {
  val json = JSONObject()
  map.forEach { (id, media) -> json.put(id, canReceivePartialJson(media)) }
  return json
}

private fun recordingStatusJson(status: RecordingStatus) = JSONObject()
  .put("streamId", status.streamId.id.toString())
  .put("recordingId", status.recordingId?.id?.toString() ?: JSONObject.NULL)
  .put("startedBy", status.startedBy?.let { normalizeParticipantId(it.uuid.toString()) } ?: JSONObject.NULL)
  .put("layout", status.layout?.let { layoutJson(it) } ?: JSONObject.NULL)

private fun liveStreamStatusJson(status: LiveStreamStatus) = JSONObject()
  .put("streamId", status.streamId.id.toString())
  .put("startedBy", status.startedBy?.let { normalizeParticipantId(it.uuid.toString()) } ?: JSONObject.NULL)
  .put("layout", status.layout?.let { layoutJson(it) } ?: JSONObject.NULL)

private fun layoutJson(layout: co.daily.model.streaming.StreamingLayout): JSONObject = when (layout) {
  is co.daily.model.streaming.StreamingLayout.Default -> JSONObject().put("preset", "default").apply {
    layout.maxCamStreams?.let { put("maxCamStreams", it) }
  }
  is co.daily.model.streaming.StreamingLayout.AudioOnly -> JSONObject().put("preset", "audioOnly")
  is co.daily.model.streaming.StreamingLayout.RawTracksAudioOnly -> JSONObject().put("preset", "rawTracksAudioOnly")
  is co.daily.model.streaming.StreamingLayout.ActiveParticipant -> JSONObject().put("preset", "activeParticipant")
  is co.daily.model.streaming.StreamingLayout.SingleParticipant -> JSONObject()
    .put("preset", "singleParticipant")
    .put("sessionId", normalizeParticipantId(layout.participant.uuid.toString()))
  is co.daily.model.streaming.StreamingLayout.Portrait -> JSONObject()
    .put("preset", "portrait")
    .put("variant", layout.variant?.name ?: "vertical")
    .apply { layout.maxCamStreams?.let { put("maxCamStreams", it) } }
  is co.daily.model.streaming.StreamingLayout.Custom -> {
    val params = JSONObject()
    layout.compositionParams?.forEach { (key, value) -> params.put(key, compositionParamJson(value)) }
    val assets = JSONObject()
    layout.sessionAssets?.forEach { (key, value) -> assets.put(key, value) }
    JSONObject()
      .put("preset", "custom")
      .put("compositionId", layout.compositionId)
      .put("compositionParams", params)
      .put("sessionAssets", assets)
  }
}

private fun compositionParamJson(value: co.daily.model.streaming.CompositionParamValue): Any = when (value) {
  is co.daily.model.streaming.CompositionParamValue.String -> value.value
  is co.daily.model.streaming.CompositionParamValue.Number -> value.value
  is co.daily.model.streaming.CompositionParamValue.Boolean -> value.value
}

private fun dailyJsonObject(value: Map<String, co.daily.model.DailyJsonElement>): JSONObject {
  val json = JSONObject()
  value.forEach { (key, item) -> json.put(key, dailyJsonElement(item)) }
  return json
}

private fun dailyJsonElement(value: co.daily.model.DailyJsonElement): Any = when (value) {
  is co.daily.model.DailyJsonElement.Null -> JSONObject.NULL
  is co.daily.model.DailyJsonElement.Boolean -> value.value
  is co.daily.model.DailyJsonElement.Number -> value.value
  is co.daily.model.DailyJsonElement.String -> value.value
  is co.daily.model.DailyJsonElement.Array -> JSONArray().apply { value.value.forEach { put(dailyJsonElement(it)) } }
  is co.daily.model.DailyJsonElement.Object -> dailyJsonObject(value.value)
}

private fun joinSettings(json: JSONObject): ClientSettingsUpdate {
  val bitrate = json.optJSONObject("connection")
    ?.takeIf { it.has("initialReceiveBitrate") && !it.isNull("initialReceiveBitrate") }
    ?.getLong("initialReceiveBitrate")
  val hasInputs = json.has("camera") || json.has("microphone")
  val inputs = if (hasInputs || bitrate == null) {
    val builder = InputSettingsUpdate.Builder()
    if (json.has("camera")) builder.withCamera(json.getBoolean("camera"))
    if (json.has("microphone")) builder.withMicrophone(json.getBoolean("microphone"))
    builder.build()
  } else {
    null
  }
  return ClientSettingsUpdate(
    inputSettings = inputs,
    connectionSettings = bitrate?.let { ConnectionSettings(initialReceiveBitrate = it) },
  )
}

private class BuiltVideoPublishing(
  val value: CameraPublishingSettingsUpdate?,
  val error: String?,
)

private fun videoPublishingUpdate(json: JSONObject): BuiltVideoPublishing {
  val send = json.optJSONObject("sendSettings")?.let { videoSendUpdate(it) }
  if (send?.error != null) return BuiltVideoPublishing(null, send.error)
  val isPublishing = if (json.has("isPublishing") && !json.isNull("isPublishing")) {
    StateBoolean.from<StateBoolean>(json.getBoolean("isPublishing"))
  } else {
    null
  }
  return BuiltVideoPublishing(
    CameraPublishingSettingsUpdate(isPublishing = isPublishing, sendSettings = send?.value),
    null,
  )
}

private class BuiltCustomVideo(
  val value: Map<CustomTrackName, CustomVideoTrackPublishingSettingsUpdate>?,
  val error: String?,
)

private fun customVideoPublishingUpdate(json: JSONObject): BuiltCustomVideo {
  val tracks = HashMap<CustomTrackName, CustomVideoTrackPublishingSettingsUpdate>()
  val names = json.keys()
  while (names.hasNext()) {
    val name = names.next()
    val track = json.optJSONObject(name) ?: continue
    val built = videoPublishingUpdate(track)
    if (built.error != null) return BuiltCustomVideo(null, built.error)
    tracks[CustomTrackName(name)] = CustomVideoTrackPublishingSettingsUpdate(
      isPublishing = built.value?.isPublishing,
      sendSettings = built.value?.sendSettings,
    )
  }
  return BuiltCustomVideo(tracks, null)
}

private class BuiltCustomAudio(
  val value: Map<CustomTrackName, CustomAudioTrackPublishingSettingsUpdate>?,
  val error: String?,
)

private fun customAudioPublishingUpdate(json: JSONObject): BuiltCustomAudio {
  val tracks = HashMap<CustomTrackName, CustomAudioTrackPublishingSettingsUpdate>()
  val names = json.keys()
  while (names.hasNext()) {
    val name = names.next()
    val track = json.optJSONObject(name) ?: continue
    val built = audioPublishingUpdate(track)
    if (built.error != null) return BuiltCustomAudio(null, built.error)
    tracks[CustomTrackName(name)] = CustomAudioTrackPublishingSettingsUpdate(
      isPublishing = built.value?.isPublishing,
      sendSettings = built.value?.sendSettings,
    )
  }
  return BuiltCustomAudio(tracks, null)
}

private fun <T> namedTracks(tracks: Map<CustomTrackName, T>, value: (T) -> Any): JSONObject {
  val json = JSONObject()
  tracks.forEach { (name, item) -> json.put(name.name, value(item)) }
  return json
}

private class BuiltVideoSend(
  val value: VideoSendSettingsUpdate?,
  val error: String?,
)

private fun videoSendUpdate(json: JSONObject): BuiltVideoSend {
  val builder = VideoSendSettingsUpdate.Builder()
  if (json.has("preferredCodec")) {
    if (json.isNull("preferredCodec")) {
      builder.withPreferredCodec(FromDefaults<CodecNameUpdate>())
    } else {
      val name = json.getString("preferredCodec")
      val codec = when (name) {
        "vp8" -> CodecNameUpdate.vp8
        "vp9" -> CodecNameUpdate.vp9
        "h264" -> CodecNameUpdate.h264
        "h265" -> return BuiltVideoSend(
          null,
          wireError("unsupportedCodec", "h265 is an iOS codec. Android accepts vp8, vp9, and h264."),
        )
        else -> return BuiltVideoSend(null, wireError("unsupportedCodec", "Unknown video codec $name"))
      }
      builder.withPreferredCodec(codec)
    }
  }
  if (json.has("allowAdaptiveLayers") && !json.isNull("allowAdaptiveLayers")) {
    builder.withAllowAdaptiveLayers(StateBoolean.from<StateBoolean>(json.getBoolean("allowAdaptiveLayers")))
  }
  if (json.has("startBitrate") && !json.isNull("startBitrate")) {
    val bits = json.getLong("startBitrate")
    if (bits < 0 || bits > Int.MAX_VALUE) {
      return BuiltVideoSend(null, wireError("daily", "startBitrate is outside the range Android accepts"))
    }
    builder.withStartBitrate(BitRate(bitRate = bits.toInt()))
  }
  if (json.has("adaptiveLayerMaxBitrate")) {
    if (json.isNull("adaptiveLayerMaxBitrate")) {
      builder.withAdaptiveLayerMaxBitrate(FromDefaults<BitRate>())
    } else {
      val bits = json.getLong("adaptiveLayerMaxBitrate")
      if (bits < 0 || bits > Int.MAX_VALUE) {
        return BuiltVideoSend(null, wireError("daily", "adaptiveLayerMaxBitrate is outside the range Android accepts"))
      }
      builder.withAdaptiveLayerMaxBitrate(BitRate(bitRate = bits.toInt()))
    }
  }
  if (json.has("maxQuality") && !json.isNull("maxQuality")) {
    val quality = when (json.getString("maxQuality")) {
      "low" -> VideoMaxQualityUpdate.low
      "medium" -> VideoMaxQualityUpdate.medium
      "high" -> VideoMaxQualityUpdate.high
      else -> return BuiltVideoSend(null, wireError("daily", "maxQuality is low, medium, or high"))
    }
    builder.withMaxQuality(quality)
  }
  if (json.has("encodings") && !json.isNull("encodings")) {
    val encodings = encodingsUpdate(json.getJSONObject("encodings"))
    if (encodings.error != null) return BuiltVideoSend(null, encodings.error)
    encodings.value?.let { builder.withEncodings(it) }
  }
  return BuiltVideoSend(builder.build(), null)
}

private class Parsed<T>(val value: T?, val error: String?)

private fun videoTrackSettings(json: JSONObject): VideoMediaTrackSettingsUpdate? {
  val builder = VideoMediaTrackSettingsUpdate.Builder()
  var changed = false
  if (json.has("deviceId")) {
    val device: co.daily.settings.Update<Device> = if (json.isNull("deviceId")) FromDefaults() else Device(json.getString("deviceId"))
    builder.withDeviceId(device)
    changed = true
  }
  when (json.optStringOrNull("facingMode")) {
    "environment" -> {
      builder.withFacingMode(FacingModeUpdate.environment)
      changed = true
    }
    "user" -> {
      builder.withFacingMode(FacingModeUpdate.user)
      changed = true
    }
  }
  if (json.has("width") && !json.isNull("width")) {
    builder.withWidth(Width(json.getInt("width")))
    changed = true
  }
  if (json.has("height") && !json.isNull("height")) {
    builder.withHeight(Height(json.getInt("height")))
    changed = true
  }
  if (json.has("frameRate") && !json.isNull("frameRate")) {
    builder.withFrameRate(FrameRate(json.getInt("frameRate")))
    changed = true
  }
  if (json.has("torch") && !json.isNull("torch")) {
    builder.withTorch(json.getBoolean("torch"))
    changed = true
  }
  if (json.has("zoom") && !json.isNull("zoom")) {
    builder.withZoom(json.getDouble("zoom"))
    changed = true
  }
  return if (changed) builder.build() else null
}

private class BuiltAudio(val value: MicrophonePublishingSettingsUpdate?, val error: String?)

private fun audioPublishingUpdate(json: JSONObject): BuiltAudio {
  val publishing = if (json.has("isPublishing") && !json.isNull("isPublishing")) {
    StateBoolean.from<StateBoolean>(json.getBoolean("isPublishing"))
  } else {
    null
  }
  val send = json.optJSONObject("sendSettings")?.let { audioSendUpdate(it) }
  if (send?.error != null) return BuiltAudio(null, send.error)
  return BuiltAudio(
    MicrophonePublishingSettingsUpdate(isPublishing = publishing, sendSettings = send?.value),
    null,
  )
}

private fun audioSendUpdate(json: JSONObject): Parsed<AudioSendSettingsUpdate> {
  json.optStringOrNull("quality")?.let { quality ->
    return when (quality) {
      "speech" -> Parsed(AudioSendSettingsUpdate(channelConfig = ChannelConfigUpdate.mono), null)
      "music" -> Parsed(
        AudioSendSettingsUpdate(channelConfig = ChannelConfigUpdate.stereo, bitRate = BitRate(192000)),
        null,
      )
      else -> Parsed(null, wireError("daily", "Unknown audio quality $quality"))
    }
  }
  val channel = when (val name = json.optStringOrNull("channelConfig")) {
    null -> null
    "mono" -> ChannelConfigUpdate.mono
    "stereo" -> ChannelConfigUpdate.stereo
    else -> return Parsed(null, wireError("daily", "Unknown audio channel $name"))
  }
  val bitrate: co.daily.settings.Update<BitRate>? = when {
    !json.has("bitrate") -> null
    json.isNull("bitrate") -> FromDefaults()
    else -> BitRate(json.getInt("bitrate"))
  }
  return Parsed(AudioSendSettingsUpdate(channelConfig = channel, bitRate = bitrate), null)
}

private fun encodingsUpdate(json: JSONObject): Parsed<VideoEncodingsSettingsUpdate> {
  json.optStringOrNull("mode")?.let { mode ->
    return if (mode == "adaptiveHEVC") {
      Parsed(null, wireError("unsupportedEncoding", "Adaptive HEVC encodings are available on iOS"))
    } else {
      Parsed(null, wireError("unsupportedEncoding", "Unknown encodings mode $mode"))
    }
  }
  val order = listOf("low", "medium", "high")
  val present = order.filter { json.has(it) && !json.isNull(it) }
  val allowed = listOf(listOf("low"), listOf("low", "medium"), listOf("low", "medium", "high"))
  if (present !in allowed) {
    return Parsed(null, wireError("unsupportedEncoding", "An encodings ladder is low, low and medium, or low, medium, and high"))
  }
  val layers = LinkedHashMap<VideoMaxQualityUpdate, VideoEncodingSettingsUpdate>()
  for (name in present) {
    val layer = encodingLayer(json.optJSONObject(name))
    if (layer.error != null || layer.value == null) return Parsed(null, layer.error)
    val quality = when (name) {
      "low" -> VideoMaxQualityUpdate.low
      "medium" -> VideoMaxQualityUpdate.medium
      else -> VideoMaxQualityUpdate.high
    }
    layers[quality] = layer.value
  }
  return Parsed(VideoEncodingsSettingsUpdate(settings = layers), null)
}

private fun encodingLayer(json: JSONObject?): Parsed<VideoEncodingSettingsUpdate> {
  if (json == null || !json.has("maxBitrate") || !json.has("maxFramerate") || !json.has("scaleResolutionDownBy")) {
    return Parsed(null, wireError("unsupportedEncoding", "An encoding layer needs maxBitrate, maxFramerate, and scaleResolutionDownBy"))
  }
  return Parsed(
    VideoEncodingSettingsUpdate(
      maxBitrate = BitRate(json.getInt("maxBitrate")),
      maxFramerate = FrameRate(json.getDouble("maxFramerate").toInt()),
      scaleResolutionDownBy = Scale(json.getDouble("scaleResolutionDownBy").toFloat()),
    ),
    null,
  )
}

private fun mediaSubscriptionUpdate(json: JSONObject): Parsed<MediaSubscriptionSettingsUpdate> {
  val camera = json.opt("camera")?.let { videoSubscriptionUpdate(it) }
  if (camera?.error != null) return Parsed(null, camera.error)
  val microphone = json.opt("microphone")?.let { audioSubscriptionUpdate(it) }
  if (microphone?.error != null) return Parsed(null, microphone.error)
  val screenVideo = json.opt("screenVideo")?.let { videoSubscriptionUpdate(it) }
  if (screenVideo?.error != null) return Parsed(null, screenVideo.error)
  val screenAudio = json.opt("screenAudio")?.let { audioSubscriptionUpdate(it) }
  if (screenAudio?.error != null) return Parsed(null, screenAudio.error)
  val customVideo = json.optJSONObject("customVideo")?.let { namedSubscriptions(it, ::videoSubscriptionUpdate) }
  if (customVideo?.error != null) return Parsed(null, customVideo.error)
  val customAudio = json.optJSONObject("customAudio")?.let { namedSubscriptions(it, ::audioSubscriptionUpdate) }
  if (customAudio?.error != null) return Parsed(null, customAudio.error)
  return Parsed(
    MediaSubscriptionSettingsUpdate(
      camera = camera?.value,
      microphone = microphone?.value,
      screenVideo = screenVideo?.value,
      screenAudio = screenAudio?.value,
      customVideo = customVideo?.value,
      customAudio = customAudio?.value,
    ),
    null,
  )
}

private fun <T> namedSubscriptions(
  json: JSONObject,
  parse: (Any) -> Parsed<T>,
): Parsed<Map<CustomTrackName, T>> {
  val tracks = HashMap<CustomTrackName, T>()
  val names = json.keys()
  while (names.hasNext()) {
    val name = names.next()
    val built = parse(json.get(name))
    if (built.error != null || built.value == null) return Parsed(null, built.error)
    tracks[CustomTrackName(name)] = built.value
  }
  return Parsed(tracks, null)
}

private fun videoSubscriptionUpdate(value: Any): Parsed<VideoSubscriptionSettingsUpdate> {
  if (value is String) {
    val state = subscriptionStateOrNull(value)
      ?: return Parsed(null, wireError("daily", "Unknown subscription state $value"))
    return Parsed(VideoSubscriptionSettingsUpdate(subscriptionState = SubscriptionStateUpdate.from(state)), null)
  }
  val json = value as? JSONObject
    ?: return Parsed(null, wireError("daily", "A video subscription must be a state or an object"))
  var state: co.daily.settings.Update<SubscriptionState>? = null
  if (json.has("subscriptionState") && !json.isNull("subscriptionState")) {
    val name = json.getString("subscriptionState")
    val parsed = subscriptionStateOrNull(name)
      ?: return Parsed(null, wireError("daily", "Unknown subscription state $name"))
    state = SubscriptionStateUpdate.from(parsed)
  }
  var receive: VideoReceiveSettingsUpdate? = null
  val receiveJson = json.optJSONObject("receiveSettings")
  if (receiveJson != null && receiveJson.has("maxQuality")) {
    receive = if (receiveJson.isNull("maxQuality")) {
      VideoReceiveSettingsUpdate(maxQuality = FromDefaults<VideoMaxQualityUpdate>())
    } else {
      val quality = when (receiveJson.getString("maxQuality")) {
        "low" -> VideoMaxQualityUpdate.low
        "medium" -> VideoMaxQualityUpdate.medium
        "high" -> VideoMaxQualityUpdate.high
        else -> return Parsed(null, wireError("daily", "maxQuality is low, medium, or high"))
      }
      VideoReceiveSettingsUpdate(maxQuality = quality)
    }
  }
  return Parsed(VideoSubscriptionSettingsUpdate(subscriptionState = state, receiveSettings = receive), null)
}

private fun audioSubscriptionUpdate(value: Any): Parsed<AudioSubscriptionSettingsUpdate> {
  val name = value as? String
  val state = name?.let { subscriptionStateOrNull(it) }
  if (state == null) {
    return Parsed(null, wireError("daily", "An audio subscription state must be subscribed, staged, or unsubscribed"))
  }
  return Parsed(AudioSubscriptionSettingsUpdate(subscriptionState = SubscriptionStateUpdate.from(state)), null)
}

private fun subscriptionStateOrNull(name: String): SubscriptionState? = try {
  SubscriptionState.valueOf(name)
} catch (_: IllegalArgumentException) {
  null
}

private fun subscriptionUpdatesById(json: JSONObject): Parsed<Map<ParticipantId, co.daily.settings.Update<SubscriptionSettingsUpdate>>> {
  val updates = HashMap<ParticipantId, co.daily.settings.Update<SubscriptionSettingsUpdate>>()
  val ids = json.keys()
  while (ids.hasNext()) {
    val rawId = ids.next()
    val body = json.optJSONObject(rawId)
      ?: return Parsed(null, wireError("daily", "A participant subscription needs an id"))
    val built = subscriptionSettingsUpdate(body)
    if (built.error != null || built.value == null) return Parsed(null, built.error)
    updates[participantId(rawId)] = built.value
  }
  return Parsed(updates, null)
}

private fun subscriptionUpdatesByProfile(json: JSONObject): Parsed<Map<SubscriptionProfile, co.daily.settings.Update<SubscriptionSettingsUpdate>>> {
  val updates = HashMap<SubscriptionProfile, co.daily.settings.Update<SubscriptionSettingsUpdate>>()
  val names = json.keys()
  while (names.hasNext()) {
    val name = names.next()
    val body = json.optJSONObject(name)
      ?: return Parsed(null, wireError("daily", "Unknown subscription profile $name"))
    val built = subscriptionSettingsUpdate(body)
    if (built.error != null || built.value == null) return Parsed(null, built.error)
    updates[SubscriptionProfile(name)] = built.value
  }
  return Parsed(updates, null)
}

private fun subscriptionSettingsUpdate(json: JSONObject): Parsed<SubscriptionSettingsUpdate> {
  var profile: co.daily.settings.Update<SubscriptionProfile>? = null
  if (json.has("profile")) {
    profile = if (json.isNull("profile")) {
      FromDefaults()
    } else {
      SubscriptionProfile(json.getString("profile"))
    }
  }
  val media = json.optJSONObject("media")?.let { mediaSubscriptionUpdate(it) }
  if (media?.error != null) return Parsed(null, media.error)
  return Parsed(SubscriptionSettingsUpdate(profile = profile, media = media?.value), null)
}

private fun canReceiveUpdate(json: JSONObject): CanReceivePermissionUpdate {
  return CanReceivePermissionUpdate(
    base = json.optJSONObject("base")?.let { canReceiveFull(it) },
    byUserId = json.optJSONObject("byUserId")?.let { partialReceiveUpdates(it) },
    byParticipantId = json.optJSONObject("byParticipantId")?.let { partialReceiveUpdates(it, lowercaseKeys = true) },
  )
}

private fun canReceiveFull(json: JSONObject): CanReceiveMediaPermissionFull? {
  if (!json.has("camera") || !json.has("microphone") || !json.has("screenVideo") || !json.has("screenAudio")) {
    return null
  }
  return CanReceiveMediaPermissionFull(
    camera = json.getBoolean("camera"),
    microphone = json.getBoolean("microphone"),
    screenVideo = json.getBoolean("screenVideo"),
    screenAudio = json.getBoolean("screenAudio"),
    customVideo = boolMap(json.optJSONObject("customVideo")),
    customAudio = boolMap(json.optJSONObject("customAudio")),
  )
}

private fun partialReceiveUpdates(
  json: JSONObject,
  lowercaseKeys: Boolean = false,
): Map<String, CanReceiveMediaPermissionPartial> {
  val mapped = HashMap<String, CanReceiveMediaPermissionPartial>()
  val keys = json.keys()
  while (keys.hasNext()) {
    val raw = keys.next()
    val key = if (lowercaseKeys) raw.lowercase() else raw
    val body = json.optJSONObject(key) ?: continue
    mapped[key] = CanReceiveMediaPermissionPartial(
      camera = body.optBooleanOrNull("camera"),
      microphone = body.optBooleanOrNull("microphone"),
      screenVideo = body.optBooleanOrNull("screenVideo"),
      screenAudio = body.optBooleanOrNull("screenAudio"),
      customVideo = if (body.has("customVideo")) boolMap(body.optJSONObject("customVideo")) else null,
      customAudio = if (body.has("customAudio")) boolMap(body.optJSONObject("customAudio")) else null,
    )
  }
  return mapped
}

private fun boolMap(json: JSONObject?): Map<String, Boolean> {
  if (json == null) return emptyMap()
  val mapped = HashMap<String, Boolean>()
  val keys = json.keys()
  while (keys.hasNext()) {
    val key = keys.next()
    if (!json.isNull(key)) mapped[key] = json.getBoolean(key)
  }
  return mapped
}

private fun endpointing(payload: JSONObject): TranscriptionEndpointingSetting? {
  if (!payload.has("endpointing") || payload.isNull("endpointing")) return null
  val value = payload.get("endpointing")
  if (value is Boolean) return TranscriptionEndpointingSetting.Enabled(value)
  val objectValue = value as? JSONObject ?: return null
  if (!objectValue.has("silencePeriodMs")) return null
  return TranscriptionEndpointingSetting.EnabledWithCustomSilencePeriodMs(objectValue.getInt("silencePeriodMs"))
}

private fun jsonToDaily(value: Any?): DailyJsonElement = when (value) {
  null, JSONObject.NULL -> DailyJsonElement.Null
  is Boolean -> DailyJsonElement.Boolean(value)
  is Number -> DailyJsonElement.Number(value.toDouble())
  is String -> DailyJsonElement.String(value)
  is JSONArray -> DailyJsonElement.Array((0 until value.length()).map { jsonToDaily(value.get(it)) })
  is JSONObject -> {
    val mapped = HashMap<String, DailyJsonElement>()
    val keys = value.keys()
    while (keys.hasNext()) {
      val key = keys.next()
      mapped[key] = jsonToDaily(if (value.isNull(key)) JSONObject.NULL else value.get(key))
    }
    DailyJsonElement.Object(mapped)
  }
  else -> DailyJsonElement.String(value.toString())
}

private class BuiltStreaming(val value: StreamingSettings?, val error: String?)

private fun optionalStreamingSettings(json: JSONObject?): BuiltStreaming {
  if (json == null) return BuiltStreaming(null, null)
  val videoJson = json.optJSONObject("video")
  val video = videoJson?.let {
    StreamingVideoSettings(
      width = if (it.has("width") && !it.isNull("width")) it.getInt("width") else null,
      height = if (it.has("height") && !it.isNull("height")) it.getInt("height") else null,
      fps = if (it.has("fps") && !it.isNull("fps")) it.getInt("fps") else null,
      bitrate = if (it.has("bitrate") && !it.isNull("bitrate")) it.getInt("bitrate") else null,
      backgroundColor = it.optStringOrNull("backgroundColor"),
    )
  }
  val layout = streamingLayout(json.optJSONObject("layout"))
  if (layout.error != null) return BuiltStreaming(null, layout.error)
  return BuiltStreaming(StreamingSettings(video = video, layout = layout.value), null)
}

private fun streamingLayout(json: JSONObject?): Parsed<StreamingLayout> {
  if (json == null) return Parsed(null, null)
  val preset = json.optStringOrNull("preset")
    ?: return Parsed(null, wireError("daily", "A streaming layout needs a preset"))
  return when (preset) {
    "default" -> Parsed(
      StreamingLayout.Default(maxCamStreams = if (json.has("maxCamStreams") && !json.isNull("maxCamStreams")) json.getInt("maxCamStreams") else null),
      null,
    )
    "audioOnly" -> Parsed(StreamingLayout.AudioOnly, null)
    "rawTracksAudioOnly" -> Parsed(StreamingLayout.RawTracksAudioOnly, null)
    "activeParticipant" -> Parsed(StreamingLayout.ActiveParticipant, null)
    "singleParticipant" -> {
      val session = json.optStringOrNull("sessionId")
        ?: return Parsed(null, wireError("daily", "singleParticipant needs a sessionId"))
      Parsed(StreamingLayout.SingleParticipant(participantId(session)), null)
    }
    "portrait" -> {
      val variant = when (json.optStringOrNull("variant")) {
        "vertical" -> PortraitVariant.vertical
        "inset" -> PortraitVariant.inset
        else -> return Parsed(null, wireError("daily", "portrait variant is vertical or inset"))
      }
      Parsed(
        StreamingLayout.Portrait(
          variant = variant,
          maxCamStreams = if (json.has("maxCamStreams") && !json.isNull("maxCamStreams")) json.getInt("maxCamStreams") else null,
        ),
        null,
      )
    }
    "custom" -> {
      val compositionId = json.optStringOrNull("compositionId")
        ?: return Parsed(null, wireError("daily", "A custom layout needs a compositionId"))
      val params = HashMap<String, CompositionParamValue>()
      json.optJSONObject("compositionParams")?.let { raw ->
        val keys = raw.keys()
        while (keys.hasNext()) {
          val key = keys.next()
          val param = compositionParam(raw.get(key))
            ?: return Parsed(null, wireError("daily", "Composition param $key must be a boolean, number, or string"))
          params[key] = param
        }
      }
      val assets = HashMap<String, String>()
      json.optJSONObject("sessionAssets")?.let { raw ->
        val keys = raw.keys()
        while (keys.hasNext()) {
          val key = keys.next()
          if (!raw.isNull(key)) assets[key] = raw.getString(key)
        }
      }
      Parsed(
        StreamingLayout.Custom(
          compositionId = compositionId,
          compositionParams = params,
          sessionAssets = assets,
        ),
        null,
      )
    }
    else -> Parsed(null, wireError("daily", "Unknown streaming layout $preset"))
  }
}

private fun compositionParam(value: Any?): CompositionParamValue? = when (value) {
  is Boolean -> CompositionParamValue.Boolean(value)
  is String -> CompositionParamValue.String(value)
  is Number -> CompositionParamValue.Number(value.toDouble())
  else -> null
}

/**
 * CallClient.setAudioDevice opens a microphone MediaStream for the id.
 * A playback route such as "earpiece" fails that open and the SDK aborts.
 * The playback manager is on Daily's internal shared context, so reach it by name.
 */
private fun selectPlaybackRoute(dailyDevice: String): String {
  val context = Class.forName("co.daily.context.CallClientSharedContext")
  val shared = context.getField("INSTANCE").get(null)
  val manager = context.getMethod("getAudioManager").invoke(shared)
    ?: throw IllegalStateException("Audio route is not ready")
  manager.javaClass.getMethod("setAudioDevice", String::class.java).invoke(manager, dailyDevice)
  return manager.javaClass.getMethod("getAudioDevice").invoke(manager) as String
}

private fun devicesJson(devices: AvailableDevices): JSONObject {
  fun list(items: List<MediaDeviceInfo>): JSONArray {
    val array = JSONArray()
    items.forEach {
      array.put(JSONObject()
        .put("deviceId", it.deviceId)
        .put("groupId", it.groupId)
        .put("kind", it.kind)
        .put("label", it.label))
    }
    return array
  }
  return JSONObject()
    .put("camera", list(devices.camera))
    .put("microphone", list(devices.microphone))
    .put("speaker", list(devices.speaker))
    .put("audio", list(devices.audio))
}

private fun JSONObject.optStringOrNull(key: String): String? {
  if (!has(key) || isNull(key)) return null
  return getString(key)
}

private fun JSONObject.optBooleanOrNull(key: String): Boolean? {
  if (!has(key) || isNull(key)) return null
  return getBoolean(key)
}

internal fun startScreenShareFromActivity(activity: Activity, clientId: Int, callback: (String?, String?) -> Unit) {
  DailyClientRegistry.postToMain {
    val superseded = DailyRuntime.pendingScreenShare
    if (superseded != null) {
      superseded.callback(null, "Superseded by another screen share request")
    }
    if (DailyRuntime.applicationContextOrNull() == null) {
      callback(null, "CallClient module is not initialized")
      return@postToMain
    }
    DailyRuntime.pendingScreenShare = PendingScreenShare(clientId, callback, null)
    val manager = activity.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
    activity.startActivityForResult(
      manager.createScreenCaptureIntent(),
      DailyRuntime.SCREEN_SHARE_REQUEST,
    )
  }
}

private fun CallState.toJsValue(): String = when (this) {
  CallState.initialized -> "initialized"
  CallState.joining -> "joining"
  CallState.joined -> "joined"
  CallState.leaving -> "leaving"
  CallState.left -> "left"
}

data class PendingScreenShare(
  val clientId: Int,
  val callback: (String?, String?) -> Unit,
  var captureIntent: Intent?,
)
