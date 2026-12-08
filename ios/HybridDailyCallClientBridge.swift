import Foundation
import NitroModules

public class HybridDailyCallClientBridge: HybridDailyCallClientBridgeSpec_base, HybridDailyCallClientBridgeSpec_protocol {
  private let listenerOwner = UUID()

  public override init() {
    super.init()
  }

  public func createClient() throws -> Promise<Double> {
    Promise.async {
      await MainActor.run {
        Double(DailyClientRegistry.shared.createOnMain())
      }
    }
  }

  public func destroyClient(clientId: Double) throws {
    DispatchQueue.main.async {
      MainActor.assumeIsolated {
        DailyClientRegistry.shared.destroy(Int(clientId))
      }
    }
  }

  public func perform(clientId: Double, action: String, payloadJson: String) throws -> Promise<String> {
    Promise.async {
      try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<String, Error>) in
        let once = OnceResume { json, error in
          if let error {
            continuation.resume(throwing: RuntimeError.error(withMessage: error))
          } else {
            continuation.resume(returning: json ?? "{}")
          }
        }
        DispatchQueue.main.async {
          MainActor.assumeIsolated {
            DailyClientRegistry.shared.perform(Int(clientId), action: action, payloadJson: payloadJson) { json, error in
              once.call(json, error)
            }
          }
        }
      }
    }
  }

  public func setEventListener(listener: @escaping (DailyCallClientEvent) -> Void) throws {
    let owner = listenerOwner
    let assign = {
      MainActor.assumeIsolated {
        DailyClientRegistry.shared.setEventListener(owner: owner) { clientId, type, payloadJson in
          listener(
            DailyCallClientEvent(
              clientId: clientId.doubleValue,
              type: type as String,
              payloadJson: payloadJson as String
            )
          )
        }
      }
    }
    if Thread.isMainThread {
      assign()
    } else {
      DispatchQueue.main.async(execute: assign)
    }
  }

  public func setAudioLevelListener(listener: @escaping (Double, Double, String) -> Void) throws {
    let owner = listenerOwner
    let assign = {
      MainActor.assumeIsolated {
        DailyClientRegistry.shared.setAudioLevelListener(owner: owner) { clientId, audioLevel, participantId in
          listener(clientId.doubleValue, audioLevel.doubleValue, participantId as String)
        }
      }
    }
    if Thread.isMainThread {
      assign()
    } else {
      DispatchQueue.main.async(execute: assign)
    }
  }

  public func setRemoteAudioLevelsListener(listener: @escaping (Double, String) -> Void) throws {
    let owner = listenerOwner
    let assign = {
      MainActor.assumeIsolated {
        DailyClientRegistry.shared.setRemoteAudioLevelsListener(owner: owner) { clientId, levelsJson in
          listener(clientId.doubleValue, levelsJson as String)
        }
      }
    }
    if Thread.isMainThread {
      assign()
    } else {
      DispatchQueue.main.async(execute: assign)
    }
  }

  public func addCustomVideoTrack(clientId: Double, name: String, source: any HybridDailyCustomVideoSourceSpec) throws -> Promise<Void> {
    guard let video = source as? HybridDailyCustomVideoSource else {
      return rejectedTrack("Unknown video source")
    }
    return customTrack { done in
      DailyClientRegistry.shared.addCustomVideoTrack(Int(clientId), name: name, source: video, completion: done)
    }
  }

  public func updateCustomVideoTrack(clientId: Double, name: String, source: any HybridDailyCustomVideoSourceSpec) throws -> Promise<Void> {
    guard let video = source as? HybridDailyCustomVideoSource else {
      return rejectedTrack("Unknown video source")
    }
    return customTrack { done in
      DailyClientRegistry.shared.updateCustomVideoTrack(Int(clientId), name: name, source: video, completion: done)
    }
  }

  public func removeCustomVideoTrack(clientId: Double, name: String) throws -> Promise<Void> {
    customTrack { done in
      DailyClientRegistry.shared.removeCustomVideoTrack(Int(clientId), name: name, completion: done)
    }
  }

  public func addCustomAudioTrack(clientId: Double, name: String, source: any HybridDailyCustomAudioSourceSpec) throws -> Promise<Void> {
    guard let audio = source as? HybridDailyCustomAudioSource else {
      return rejectedTrack("Unknown audio source")
    }
    return customTrack { done in
      DailyClientRegistry.shared.addCustomAudioTrack(Int(clientId), name: name, source: audio, completion: done)
    }
  }

  public func updateCustomAudioTrack(clientId: Double, name: String, source: any HybridDailyCustomAudioSourceSpec) throws -> Promise<Void> {
    guard let audio = source as? HybridDailyCustomAudioSource else {
      return rejectedTrack("Unknown audio source")
    }
    return customTrack { done in
      DailyClientRegistry.shared.updateCustomAudioTrack(Int(clientId), name: name, source: audio, completion: done)
    }
  }

  public func captureVideoFrame(
    clientId: Double,
    participantId: String,
    videoSource: String,
    onFrame: @escaping (Double, Double, ArrayBuffer, ArrayBuffer, ArrayBuffer, Double, Double, Double, Double, Double) -> Void
  ) throws -> Promise<Void> {
    Promise.async {
      try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
        let once = OnceResume { _, error in
          if let error {
            continuation.resume(throwing: RuntimeError.error(withMessage: error))
          } else {
            continuation.resume()
          }
        }
        DispatchQueue.main.async {
          MainActor.assumeIsolated {
            DailyClientRegistry.shared.captureVideoFrame(
              clientId: Int(clientId),
              participantId: participantId,
              source: videoSource,
              deliver: { planes in
                onFrame(
                  Double(planes.width),
                  Double(planes.height),
                  planes.dataY,
                  planes.dataU,
                  planes.dataV,
                  Double(planes.strideY),
                  Double(planes.strideU),
                  Double(planes.strideV),
                  Double(planes.rotation),
                  Double(planes.timestampNs)
                )
                once.call(nil, nil)
              },
              fail: { once.call(nil, $0) }
            )
          }
        }
      }
    }
  }

  public func removeCustomAudioTrack(clientId: Double, name: String) throws -> Promise<Void> {
    customTrack { done in
      DailyClientRegistry.shared.removeCustomAudioTrack(Int(clientId), name: name, completion: done)
    }
  }

  private func rejectedTrack(_ message: String) -> Promise<Void> {
    Promise.async {
      throw RuntimeError.error(withMessage: wireError(code: "invalidFrame", message: message))
    }
  }

  private func customTrack(_ work: @escaping @MainActor (@escaping (String?) -> Void) -> Void) -> Promise<Void> {
    Promise.async {
      try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
        let once = OnceResume { _, error in
          if let error {
            continuation.resume(throwing: RuntimeError.error(withMessage: error))
          } else {
            continuation.resume()
          }
        }
        DispatchQueue.main.async {
          MainActor.assumeIsolated {
            work { once.call(nil, $0) }
          }
        }
      }
    }
  }

  public func dispose() {
    let owner = listenerOwner
    let clear = {
      MainActor.assumeIsolated {
        DailyClientRegistry.shared.clearEventListener(owner: owner)
        DailyClientRegistry.shared.clearAudioLevelListener(owner: owner)
      }
    }
    if Thread.isMainThread {
      clear()
    } else {
      DispatchQueue.main.async(execute: clear)
    }
  }
}

private final class OnceResume: @unchecked Sendable {
  private let lock = NSLock()
  private var resume: ((String?, String?) -> Void)?

  init(_ resume: @escaping (String?, String?) -> Void) {
    self.resume = resume
  }

  func call(_ json: String?, _ error: String?) {
    lock.lock()
    let resume = self.resume
    self.resume = nil
    lock.unlock()
    resume?(json, error)
  }
}
