package com.margelo.nitro.daily.reactlibrary

import co.daily.model.customtrack.CustomVideoSource
import co.daily.model.customtrack.CustomVideoSourceYUV420
import com.daily.reactlibrary.wireError
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.ArrayBuffer

@DoNotStrip
class HybridDailyCustomVideoSource : HybridDailyCustomVideoSourceSpec() {
  val frames = CustomVideoSourceYUV420()

  fun source(): CustomVideoSource = frames

  override fun pushFrame(
    width: Double,
    height: Double,
    dataY: ArrayBuffer,
    dataU: ArrayBuffer,
    dataV: ArrayBuffer,
    strideY: Double,
    strideU: Double,
    strideV: Double,
    rotation: Double,
    timestampNs: Double,
  ) {
    val turned = when (rotation.toInt()) {
      0 -> CustomVideoSourceYUV420.Rotation.degrees0
      90 -> CustomVideoSourceYUV420.Rotation.degrees90
      180 -> CustomVideoSourceYUV420.Rotation.degrees180
      270 -> CustomVideoSourceYUV420.Rotation.degrees270
      else -> throw IllegalStateException(wireError("invalidFrame", "Rotation must be 0, 90, 180, or 270"))
    }
    val frameWidth = width.toInt()
    val frameHeight = height.toInt()
    if (frameWidth <= 0 || frameHeight <= 0 || frameWidth % 2 != 0 || frameHeight % 2 != 0) {
      throw IllegalStateException(wireError("invalidFrame", "I420 width and height must be positive even numbers"))
    }
    try {
      frames.pushFrame(
        CustomVideoSourceYUV420.Frame(
          frameWidth,
          frameHeight,
          plane(dataY),
          plane(dataU),
          plane(dataV),
          strideY.toInt(),
          strideU.toInt(),
          strideV.toInt(),
          turned,
          timestampNs.toLong(),
        ),
      )
    } catch (error: IllegalArgumentException) {
      throw IllegalStateException(wireError("invalidFrame", error.message ?: "Invalid I420 frame"))
    } catch (error: RuntimeException) {
      val message = error.message ?: "Could not push a video frame"
      val code = if (message.contains("not registered")) "customTrackNotReady" else "invalidFrame"
      val text = if (code == "customTrackNotReady") "Call addCustomVideoTrack before pushing frames" else message
      throw IllegalStateException(wireError(code, text))
    }
  }

  private fun plane(buffer: ArrayBuffer): CustomVideoSourceYUV420.ByteArrayRange {
    val view = buffer.getBuffer(false)
    val bytes = ByteArray(view.remaining())
    view.get(bytes)
    return CustomVideoSourceYUV420.ByteArrayRange(bytes, 0, bytes.size)
  }
}
