import AVFoundation
import Daily
import Foundation
import NitroModules

public final class HybridDailyCustomAudioSource: HybridDailyCustomAudioSourceSpec_base, HybridDailyCustomAudioSourceSpec_protocol, CustomAudioSource {
  private let lock = NSLock()
  private var consumer: (any CustomAudioFrameConsumer)?

  public func attachFrameConsumer(_ frameConsumer: any CustomAudioFrameConsumer) {
    lock.lock()
    consumer = frameConsumer
    lock.unlock()
  }

  public func detachFrameConsumer() {
    lock.lock()
    consumer = nil
    lock.unlock()
  }

  public func pushFrame(bitsPerSample: Double, sampleRateHz: Double, channelCount: Double, samples: ArrayBuffer) throws {
    let channels = Int(channelCount)
    let rate = Int(sampleRateHz)
    if Int(bitsPerSample) != 16 {
      throw RuntimeError.error(withMessage: wireError(code: "invalidFrame", message: "Custom audio samples are 16-bit PCM"))
    }
    if channels != 1 && channels != 2 {
      throw RuntimeError.error(withMessage: wireError(code: "invalidFrame", message: "Custom audio channel count must be 1 or 2"))
    }
    if rate <= 0 || samples.size < 2 || samples.size % 2 != 0 {
      throw RuntimeError.error(withMessage: wireError(code: "invalidFrame", message: "Custom audio needs a sample rate and a 16-bit buffer"))
    }
    let sampleCount = samples.size / 2
    if sampleCount % channels != 0 {
      throw RuntimeError.error(withMessage: wireError(code: "invalidFrame", message: "Custom audio sample count must be a multiple of the channel count"))
    }
    guard let format = AVAudioFormat(
      commonFormat: .pcmFormatInt16,
      sampleRate: Double(rate),
      channels: AVAudioChannelCount(UInt32(channels)),
      interleaved: true
    ), let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(UInt32(sampleCount / channels))) else {
      throw RuntimeError.error(withMessage: wireError(code: "invalidFrame", message: "Could not allocate an audio frame"))
    }
    buffer.frameLength = AVAudioFrameCount(UInt32(sampleCount / channels))
    let destination = buffer.audioBufferList.pointee.mBuffers
    guard let data = destination.mData else {
      throw RuntimeError.error(withMessage: wireError(code: "invalidFrame", message: "Could not allocate an audio frame"))
    }
    memcpy(data, samples.data, min(samples.size, Int(destination.mDataByteSize)))
    lock.lock()
    let consumer = self.consumer
    lock.unlock()
    guard let consumer else {
      throw RuntimeError.error(withMessage: wireError(code: "customTrackNotReady", message: "Call addCustomAudioTrack before pushing frames"))
    }
    consumer.sendFrame(buffer)
  }
}
