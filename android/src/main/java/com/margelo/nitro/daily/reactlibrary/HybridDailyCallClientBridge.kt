package com.margelo.nitro.daily.reactlibrary

import com.daily.reactlibrary.AudioLevelSink
import com.daily.reactlibrary.DailyClientRegistry
import com.daily.reactlibrary.RemoteAudioLevelsSink
import com.daily.reactlibrary.EventSink
import com.daily.reactlibrary.DailyRuntime
import com.daily.reactlibrary.classifyScreenShareError
import com.daily.reactlibrary.screenShareErrorCode
import com.daily.reactlibrary.startScreenShareFromActivity
import com.daily.reactlibrary.RuntimeConfig
import com.daily.reactlibrary.bitmapToI420
import com.daily.reactlibrary.wireError
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.ArrayBuffer
import com.margelo.nitro.core.Promise
import java.util.concurrent.atomic.AtomicBoolean
import org.json.JSONObject
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.coroutines.suspendCoroutine

@DoNotStrip
class HybridDailyCallClientBridge : HybridDailyCallClientBridgeSpec() {
  private val listenerOwner = Any()

  override fun createClient(): Promise<Double> {
    return Promise.async {
      suspendCoroutine { continuation ->
        DailyClientRegistry.postToMain {
          try {
            continuation.resume(DailyClientRegistry.createOnMain().toDouble())
          } catch (error: Exception) {
            continuation.resumeWithException(error)
          }
        }
      }
    }
  }

  override fun destroyClient(clientId: Double) {
    DailyClientRegistry.destroy(clientId.toInt())
  }

  override fun perform(clientId: Double, action: String, payloadJson: String): Promise<String> {
    val payload = if (payloadJson.isBlank()) JSONObject() else JSONObject(payloadJson)
    if (action == "startScreenShare") {
      RuntimeConfig.screenShareTitle = payload.optString("title", RuntimeConfig.screenShareTitle)
      RuntimeConfig.screenShareText = payload.optString("text", RuntimeConfig.screenShareText)
      val activity = DailyRuntime.currentActivity()
      if (activity == null) {
        return Promise.rejected(IllegalStateException("Screen share needs a foreground activity"))
      }
      val promise = Promise<String>()
      val settled = AtomicBoolean(false)
      startScreenShareFromActivity(activity, clientId.toInt()) { json, error ->
        if (!settled.compareAndSet(false, true)) {
          return@startScreenShareFromActivity
        }
        if (error == null) {
          promise.resolve(json ?: "{}")
          return@startScreenShareFromActivity
        }
        val outcome = classifyScreenShareError(error)
        val code = screenShareErrorCode(outcome) ?: "screenShareFailed"
        // Declining the system dialog runs on the activity-result thread.
        // promise.reject wraps the throwable in a JniException, and Nitro
        // rethrows that same throwable on the JS thread, which is the red
        // screen. Resolve an error envelope instead. CallClient throws it.
        promise.resolve(
          JSONObject()
            .put("dailyNativeError", true)
            .put("code", code)
            .put("message", error)
            .toString(),
        )
      }
      return promise
    }
    return Promise.async {
      suspendCoroutine { continuation ->
        DailyClientRegistry.perform(clientId.toInt(), action, payload) { json, error ->
          if (error != null) {
            continuation.resumeWithException(IllegalStateException(error))
          } else {
            continuation.resume(json ?: "{}")
          }
        }
      }
    }
  }

  override fun addCustomVideoTrack(clientId: Double, name: String, source: HybridDailyCustomVideoSourceSpec): Promise<Unit> {
    val video = source as? HybridDailyCustomVideoSource
      ?: return Promise.rejected(IllegalStateException(wireError("invalidFrame", "Unknown video source")))
    return customTrack { callback ->
      DailyClientRegistry.addCustomVideoTrack(clientId.toInt(), name, video.source(), callback)
    }
  }

  override fun updateCustomVideoTrack(clientId: Double, name: String, source: HybridDailyCustomVideoSourceSpec): Promise<Unit> {
    val video = source as? HybridDailyCustomVideoSource
      ?: return Promise.rejected(IllegalStateException(wireError("invalidFrame", "Unknown video source")))
    return customTrack { callback ->
      DailyClientRegistry.updateCustomVideoTrack(clientId.toInt(), name, video.source(), callback)
    }
  }

  override fun removeCustomVideoTrack(clientId: Double, name: String): Promise<Unit> {
    return customTrack { callback ->
      DailyClientRegistry.removeCustomVideoTrack(clientId.toInt(), name, callback)
    }
  }

  override fun addCustomAudioTrack(clientId: Double, name: String, source: HybridDailyCustomAudioSourceSpec): Promise<Unit> {
    val audio = source as? HybridDailyCustomAudioSource
      ?: return Promise.rejected(IllegalStateException(wireError("invalidFrame", "Unknown audio source")))
    return customTrack { callback ->
      DailyClientRegistry.addCustomAudioTrack(clientId.toInt(), name, audio.source(), callback)
    }
  }

  override fun updateCustomAudioTrack(clientId: Double, name: String, source: HybridDailyCustomAudioSourceSpec): Promise<Unit> {
    val audio = source as? HybridDailyCustomAudioSource
      ?: return Promise.rejected(IllegalStateException(wireError("invalidFrame", "Unknown audio source")))
    return customTrack { callback ->
      DailyClientRegistry.updateCustomAudioTrack(clientId.toInt(), name, audio.source(), callback)
    }
  }

  override fun captureVideoFrame(
    clientId: Double,
    participantId: String,
    videoSource: String,
    onFrame: (width: Double, height: Double, dataY: ArrayBuffer, dataU: ArrayBuffer, dataV: ArrayBuffer, strideY: Double, strideU: Double, strideV: Double, rotation: Double, timestampNs: Double) -> Unit,
  ): Promise<Unit> {
    val promise = Promise<Unit>()
    DailyClientRegistry.postToMain {
      val track = DailyClientRegistry.playableVideoTrack(clientId.toInt(), participantId, videoSource)
      val context = DailyRuntime.applicationContextOrNull()
      if (track == null || context == null) {
        promise.reject(IllegalStateException(wireError("invalidFrame", "No playable video track")))
        return@postToMain
      }
      val capturer = co.daily.capture.VideoTrackCapturerToBitmap(context)
      capturer.track = track
      capturer.captureFrame { bitmap ->
        try {
          val planes = bitmapToI420(bitmap)
          onFrame(
            planes.width.toDouble(),
            planes.height.toDouble(),
            ArrayBuffer.copy(planes.dataY),
            ArrayBuffer.copy(planes.dataU),
            ArrayBuffer.copy(planes.dataV),
            planes.strideY.toDouble(),
            planes.strideU.toDouble(),
            planes.strideV.toDouble(),
            0.0,
            System.nanoTime().toDouble(),
          )
          promise.resolve(Unit)
        } catch (error: Exception) {
          promise.reject(IllegalStateException(wireError("invalidFrame", error.message ?: "Could not capture a video frame")))
        } finally {
          bitmap.recycle()
          capturer.track = null
          capturer.release()
        }
      }
    }
    return promise
  }

  override fun removeCustomAudioTrack(clientId: Double, name: String): Promise<Unit> {
    return customTrack { callback ->
      DailyClientRegistry.removeCustomAudioTrack(clientId.toInt(), name, callback)
    }
  }

  private fun customTrack(run: ((String?, String?) -> Unit) -> Unit): Promise<Unit> {
    return Promise.async {
      suspendCoroutine { continuation ->
        run { _, error ->
          if (error != null) {
            continuation.resumeWithException(IllegalStateException(error))
          } else {
            continuation.resume(Unit)
          }
        }
      }
    }
  }

  override fun setEventListener(listener: (event: DailyCallClientEvent) -> Unit) {
    DailyClientRegistry.setEventListener(
      listenerOwner,
      EventSink { clientId, type, payloadJson ->
        listener(
          DailyCallClientEvent(
            clientId = clientId.toDouble(),
            type = type,
            payloadJson = payloadJson,
          ),
        )
      },
    )
  }

  override fun setAudioLevelListener(listener: (clientId: Double, audioLevel: Double, participantId: String) -> Unit) {
    DailyClientRegistry.setAudioLevelListener(
      listenerOwner,
      AudioLevelSink { clientId, audioLevel, participantId ->
        listener(clientId.toDouble(), audioLevel, participantId)
      },
    )
  }

  override fun setRemoteAudioLevelsListener(listener: (clientId: Double, levelsJson: String) -> Unit) {
    DailyClientRegistry.setRemoteAudioLevelsListener(
      listenerOwner,
      RemoteAudioLevelsSink { clientId, levelsJson ->
        listener(clientId.toDouble(), levelsJson)
      },
    )
  }

  override fun dispose() {
    super.dispose()
    DailyClientRegistry.clearEventListener(listenerOwner)
    DailyClientRegistry.clearAudioLevelListener(listenerOwner)
  }
}
