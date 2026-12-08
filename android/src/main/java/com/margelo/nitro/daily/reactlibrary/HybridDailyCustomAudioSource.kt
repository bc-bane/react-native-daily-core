package com.margelo.nitro.daily.reactlibrary

import co.daily.model.customtrack.AudioFrameFormat
import co.daily.model.customtrack.CustomAudioFrameConsumer
import co.daily.model.customtrack.CustomAudioSource
import com.daily.reactlibrary.wireError
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.ArrayBuffer
import java.nio.ByteOrder

@DoNotStrip
class HybridDailyCustomAudioSource : HybridDailyCustomAudioSourceSpec() {
  private val frames = PcmAudioSource()

  fun source(): CustomAudioSource = frames

  override fun pushFrame(bitsPerSample: Double, sampleRateHz: Double, channelCount: Double, samples: ArrayBuffer) {
    if (bitsPerSample.toInt() != 16) {
      throw IllegalStateException(wireError("invalidFrame", "Custom audio samples are 16-bit PCM"))
    }
    val channels = channelCount.toInt()
    val rate = sampleRateHz.toInt()
    if (channels != 1 && channels != 2) {
      throw IllegalStateException(wireError("invalidFrame", "Custom audio channel count must be 1 or 2"))
    }
    if (rate <= 0) {
      throw IllegalStateException(wireError("invalidFrame", "Custom audio needs a sample rate"))
    }
    val view = samples.getBuffer(false).order(ByteOrder.LITTLE_ENDIAN)
    if (view.remaining() < 2 || view.remaining() % 2 != 0) {
      throw IllegalStateException(wireError("invalidFrame", "Custom audio needs a 16-bit buffer"))
    }
    val shorts = ShortArray(view.remaining() / 2)
    view.asShortBuffer().get(shorts)
    if (shorts.size % channels != 0) {
      throw IllegalStateException(wireError("invalidFrame", "Custom audio sample count must be a multiple of the channel count"))
    }
    try {
      frames.push(AudioFrameFormat(16, rate, channels), shorts)
    } catch (error: IllegalStateException) {
      throw error
    }
  }
}

internal class PcmAudioSource : CustomAudioSource() {
  private var consumer: CustomAudioFrameConsumer? = null

  override fun attachFrameConsumer(consumer: CustomAudioFrameConsumer) {
    this.consumer = consumer
  }

  override fun detachFrameConsumer() {
    consumer = null
  }

  fun push(format: AudioFrameFormat, samples: ShortArray) {
    val target = consumer ?: throw IllegalStateException(
      wireError("customTrackNotReady", "Call addCustomAudioTrack before pushing frames"),
    )
    target.sendFrame(format, samples)
  }
}
