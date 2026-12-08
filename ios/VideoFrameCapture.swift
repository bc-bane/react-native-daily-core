import CoreVideo
import Daily
import Foundation
import NitroModules

struct I420Planes {
  let width: Int
  let height: Int
  let dataY: ArrayBuffer
  let dataU: ArrayBuffer
  let dataV: ArrayBuffer
  let strideY: Int
  let strideU: Int
  let strideV: Int
  let rotation: Int
  let timestampNs: Int64
}

final class FrameCaptureTicket {
  var consumer: OneShotI420Consumer?
  func take() -> OneShotI420Consumer? {
    let value = consumer
    consumer = nil
    return value
  }
}

final class OneShotI420Consumer: VideoFrameConsumer {
  private let lock = NSLock()
  private var delivered = false
  private let deliver: (VideoFrame) -> Void

  init(deliver: @escaping (VideoFrame) -> Void) {
    self.deliver = deliver
  }

  func consume(_ frame: VideoFrame) {
    lock.lock()
    if delivered {
      lock.unlock()
      return
    }
    delivered = true
    lock.unlock()
    deliver(frame)
  }
}

struct FrameReadError: Swift.Error {
  let message: String
}

func i420Planes(from frame: VideoFrame) throws -> I420Planes {
  let buffer = frame.pixelBuffer
  CVPixelBufferLockBaseAddress(buffer, .readOnly)
  defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
  let width = CVPixelBufferGetWidth(buffer)
  let height = CVPixelBufferGetHeight(buffer)
  if width < 2 || height < 2 || width % 2 != 0 || height % 2 != 0 {
    throw FrameReadError(message: wireError(code: "invalidFrame", message: "A captured frame needs positive even dimensions"))
  }
  let chromaWidth = width / 2
  let chromaHeight = height / 2
  let dataY = ArrayBuffer.allocate(size: width * height)
  let dataU = ArrayBuffer.allocate(size: chromaWidth * chromaHeight)
  let dataV = ArrayBuffer.allocate(size: chromaWidth * chromaHeight)
  let format = CVPixelBufferGetPixelFormatType(buffer)
  switch format {
  case kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange, kCVPixelFormatType_420YpCbCr8BiPlanarFullRange:
    copyBiplanar(buffer, width: width, height: height, chromaWidth: chromaWidth, chromaHeight: chromaHeight, dataY: dataY, dataU: dataU, dataV: dataV)
  case kCVPixelFormatType_420YpCbCr8Planar, kCVPixelFormatType_420YpCbCr8PlanarFullRange:
    copyPlanar(buffer, width: width, height: height, chromaWidth: chromaWidth, chromaHeight: chromaHeight, dataY: dataY, dataU: dataU, dataV: dataV)
  case kCVPixelFormatType_32BGRA:
    copyBGRA(buffer, width: width, height: height, chromaWidth: chromaWidth, chromaHeight: chromaHeight, dataY: dataY, dataU: dataU, dataV: dataV)
  default:
    throw FrameReadError(message: wireError(code: "invalidFrame", message: "Unsupported video frame format"))
  }
  return I420Planes(
    width: width,
    height: height,
    dataY: dataY,
    dataU: dataU,
    dataV: dataV,
    strideY: width,
    strideU: chromaWidth,
    strideV: chromaWidth,
    rotation: rotationDegrees(frame.rotation),
    timestampNs: frame.timeStampNs
  )
}

private func rotationDegrees(_ rotation: VideoFrameRotation) -> Int {
  switch rotation {
  case ._0: return 0
  case ._90: return 90
  case ._180: return 180
  case ._270: return 270
  }
}

private func copyBiplanar(
  _ buffer: CVPixelBuffer,
  width: Int,
  height: Int,
  chromaWidth: Int,
  chromaHeight: Int,
  dataY: ArrayBuffer,
  dataU: ArrayBuffer,
  dataV: ArrayBuffer
) {
  copyPlane(buffer, plane: 0, rows: height, width: width, destination: dataY.data)
  guard let uvBase = CVPixelBufferGetBaseAddressOfPlane(buffer, 1) else { return }
  let uvStride = CVPixelBufferGetBytesPerRowOfPlane(buffer, 1)
  let uv = uvBase.assumingMemoryBound(to: UInt8.self)
  for row in 0..<chromaHeight {
    let uvRow = uv.advanced(by: row * uvStride)
    for col in 0..<chromaWidth {
      dataU.data[row * chromaWidth + col] = uvRow[col * 2]
      dataV.data[row * chromaWidth + col] = uvRow[col * 2 + 1]
    }
  }
}

private func copyPlanar(
  _ buffer: CVPixelBuffer,
  width: Int,
  height: Int,
  chromaWidth: Int,
  chromaHeight: Int,
  dataY: ArrayBuffer,
  dataU: ArrayBuffer,
  dataV: ArrayBuffer
) {
  copyPlane(buffer, plane: 0, rows: height, width: width, destination: dataY.data)
  copyPlane(buffer, plane: 1, rows: chromaHeight, width: chromaWidth, destination: dataU.data)
  copyPlane(buffer, plane: 2, rows: chromaHeight, width: chromaWidth, destination: dataV.data)
}

private func copyPlane(_ buffer: CVPixelBuffer, plane: Int, rows: Int, width: Int, destination: UnsafeMutablePointer<UInt8>) {
  guard let source = CVPixelBufferGetBaseAddressOfPlane(buffer, plane) else { return }
  let stride = CVPixelBufferGetBytesPerRowOfPlane(buffer, plane)
  for row in 0..<rows {
    memcpy(destination.advanced(by: row * width), source.advanced(by: row * stride), width)
  }
}

private func copyBGRA(
  _ buffer: CVPixelBuffer,
  width: Int,
  height: Int,
  chromaWidth: Int,
  chromaHeight: Int,
  dataY: ArrayBuffer,
  dataU: ArrayBuffer,
  dataV: ArrayBuffer
) {
  guard let base = CVPixelBufferGetBaseAddress(buffer) else { return }
  let stride = CVPixelBufferGetBytesPerRow(buffer)
  let pixels = base.assumingMemoryBound(to: UInt8.self)
  for row in 0..<height {
    let line = pixels.advanced(by: row * stride)
    for col in 0..<width {
      let pixel = line.advanced(by: col * 4)
      dataY.data[row * width + col] = yFrom(b: pixel[0], g: pixel[1], r: pixel[2])
    }
  }
  for row in 0..<chromaHeight {
    for col in 0..<chromaWidth {
      let pixel = pixels.advanced(by: (row * 2) * stride + (col * 2) * 4)
      let sample = row * chromaWidth + col
      dataU.data[sample] = chroma(b: pixel[0], g: pixel[1], r: pixel[2], u: true)
      dataV.data[sample] = chroma(b: pixel[0], g: pixel[1], r: pixel[2], u: false)
    }
  }
}

private func yFrom(b: UInt8, g: UInt8, r: UInt8) -> UInt8 {
  let value = (66 * Int(r) + 129 * Int(g) + 25 * Int(b) + 128) >> 8
  return UInt8(clamping: value + 16)
}

private func chroma(b: UInt8, g: UInt8, r: UInt8, u: Bool) -> UInt8 {
  let value = u
    ? ((-38 * Int(r) - 74 * Int(g) + 112 * Int(b) + 128) >> 8)
    : ((112 * Int(r) - 94 * Int(g) - 18 * Int(b) + 128) >> 8)
  return UInt8(clamping: value + 128)
}
