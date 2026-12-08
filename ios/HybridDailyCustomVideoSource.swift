import CoreVideo
import Daily
import Foundation
import NitroModules

public final class HybridDailyCustomVideoSource: HybridDailyCustomVideoSourceSpec_base, HybridDailyCustomVideoSourceSpec_protocol, CustomVideoSource {
  private let lock = NSLock()
  private var consumer: (any CustomVideoFrameConsumer)?

  public func attachFrameConsumer(_ frameConsumer: any CustomVideoFrameConsumer) {
    lock.lock()
    consumer = frameConsumer
    lock.unlock()
  }

  public func detachFrameConsumer() {
    lock.lock()
    consumer = nil
    lock.unlock()
  }

  public func pushFrame(
    width: Double,
    height: Double,
    dataY: ArrayBuffer,
    dataU: ArrayBuffer,
    dataV: ArrayBuffer,
    strideY: Double,
    strideU: Double,
    strideV: Double,
    rotation: Double,
    timestampNs: Double
  ) throws {
    let pixelBuffer = try makeNV12(
      width: Int(width),
      height: Int(height),
      dataY: dataY,
      dataU: dataU,
      dataV: dataV,
      strideY: Int(strideY),
      strideU: Int(strideU),
      strideV: Int(strideV)
    )
    let turned = try videoRotation(Int(rotation))
    lock.lock()
    let consumer = self.consumer
    lock.unlock()
    guard let consumer else {
      throw RuntimeError.error(withMessage: wireError(code: "customTrackNotReady", message: "Call addCustomVideoTrack before pushing frames"))
    }
    consumer.sendFrame(pixelBuffer, withTimeStampNs: Int64(timestampNs), rotation: turned)
  }
}

private func videoRotation(_ degrees: Int) throws -> CustomVideoFrameRotation {
  switch degrees {
  case 0: return ._0
  case 90: return ._90
  case 180: return ._180
  case 270: return ._270
  default:
    throw RuntimeError.error(withMessage: wireError(code: "invalidFrame", message: "Rotation must be 0, 90, 180, or 270"))
  }
}

private func makeNV12(
  width: Int,
  height: Int,
  dataY: ArrayBuffer,
  dataU: ArrayBuffer,
  dataV: ArrayBuffer,
  strideY: Int,
  strideU: Int,
  strideV: Int
) throws -> CVPixelBuffer {
  if width <= 0 || height <= 0 || width % 2 != 0 || height % 2 != 0 {
    throw RuntimeError.error(withMessage: wireError(code: "invalidFrame", message: "I420 width and height must be positive even numbers"))
  }
  if strideY < width || strideU < width / 2 || strideV < width / 2 {
    throw RuntimeError.error(withMessage: wireError(code: "invalidFrame", message: "I420 stride is smaller than the frame"))
  }
  let chromaRows = height / 2
  if dataY.size < strideY * height || dataU.size < strideU * chromaRows || dataV.size < strideV * chromaRows {
    throw RuntimeError.error(withMessage: wireError(code: "invalidFrame", message: "I420 buffer is smaller than width, height, and stride"))
  }
  let attrs: [String: Any] = [
    kCVPixelBufferIOSurfacePropertiesKey as String: [:] as [String: Any],
  ]
  var pixelBuffer: CVPixelBuffer?
  let status = CVPixelBufferCreate(
    kCFAllocatorDefault,
    width,
    height,
    kCVPixelFormatType_420YpCbCr8BiPlanarFullRange,
    attrs as CFDictionary,
    &pixelBuffer
  )
  guard status == kCVReturnSuccess, let pixelBuffer else {
    throw RuntimeError.error(withMessage: wireError(code: "invalidFrame", message: "Could not allocate a video frame"))
  }
  CVPixelBufferLockBaseAddress(pixelBuffer, [])
  defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, []) }
  guard let yDest = CVPixelBufferGetBaseAddressOfPlane(pixelBuffer, 0),
        let uvDest = CVPixelBufferGetBaseAddressOfPlane(pixelBuffer, 1) else {
    throw RuntimeError.error(withMessage: wireError(code: "invalidFrame", message: "Could not lock a video frame"))
  }
  let yRowBytes = CVPixelBufferGetBytesPerRowOfPlane(pixelBuffer, 0)
  let uvRowBytes = CVPixelBufferGetBytesPerRowOfPlane(pixelBuffer, 1)
  let ySrc = dataY.data
  for row in 0..<height {
    memcpy(yDest.advanced(by: row * yRowBytes), ySrc.advanced(by: row * strideY), width)
  }
  let uvBase = uvDest.assumingMemoryBound(to: UInt8.self)
  let chromaWidth = width / 2
  for row in 0..<chromaRows {
    let uvRow = uvBase.advanced(by: row * uvRowBytes)
    let uRow = dataU.data.advanced(by: row * strideU)
    let vRow = dataV.data.advanced(by: row * strideV)
    for col in 0..<chromaWidth {
      uvRow[col * 2] = uRow[col]
      uvRow[col * 2 + 1] = vRow[col]
    }
  }
  return pixelBuffer
}
