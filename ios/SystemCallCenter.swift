import AVFoundation
import CallKit
import Foundation
import PushKit
import UIKit

/// Process-wide CallKit and PushKit integration. Registered only when the app opts in.
@MainActor
final class SystemCallCenter: NSObject, CXProviderDelegate, PKPushRegistryDelegate {
  static let shared = SystemCallCenter()

  private let provider: CXProvider
  private let controller = CXCallController()
  private var pushRegistry: PKPushRegistry?
  private var configured = false
  private var activeCallId: UUID?
  private var setupInProgress = false
  private var pendingActivation: ((Bool, String?) -> Void)?
  private var pendingJoinURL: String?
  private var pendingJoinToken: String?
  private var audioActivated = false
  private var endingLocally = false
  private var hasVideo = true
  private var pausedPublishing: (camera: Bool, microphone: Bool)?
  private let tokenHandler: (String) -> Void = { token in
    NotificationCenter.default.post(name: .dailyVoIPToken, object: token)
  }

  var isEnabled: Bool {
    Bundle.main.object(forInfoDictionaryKey: "DailySystemCallEnabled") as? Bool ?? false
  }

  private override init() {
    let config = CXProviderConfiguration(localizedName: "Call")
    config.maximumCallGroups = 1
    config.maximumCallsPerCallGroup = 1
    config.supportsVideo = true
    config.supportedHandleTypes = [.generic, .phoneNumber]
    config.includesCallsInRecents = true
    provider = CXProvider(configuration: config)
    super.init()
    provider.setDelegate(self, queue: .main)
  }

  func perform(action: String, payloadJson: String, completion: @escaping (String?, String?) -> Void) {
    guard isEnabled else {
      completion(nil, wireError(code: "systemCallDisabled", message: "System call integration is not enabled"))
      return
    }
    let payload = jsonObject(payloadJson)
    switch action {
    case "configureRuntime":
      configure(payload)
      completion("{}", nil)
    case "displayIncomingCall":
      displayIncoming(payload, completion: completion)
    default:
      completion(nil, wireError(code: "unsupported", message: "Unsupported runtime action \(action)"))
    }
  }

  func beginOutgoing(handle: String, handleType: String, hasVideo: Bool, ready: @escaping (Bool, String?) -> Void) {
    guard isEnabled else {
      ready(false, wireError(code: "systemCallDisabled", message: "System call integration is not enabled"))
      return
    }
    guard !setupInProgress, activeCallId == nil else {
      ready(false, wireError(code: "callNotPermitted", message: "A system call is already being set up"))
      return
    }
    setupInProgress = true
    self.hasVideo = hasVideo
    let id = UUID()
    activeCallId = id
    pendingActivation = ready
    let cxHandle = CXHandle(type: handleType == "phoneNumber" ? .phoneNumber : .generic, value: handle)
    let start = CXStartCallAction(call: id, handle: cxHandle)
    start.isVideo = hasVideo
    controller.request(CXTransaction(action: start)) { error in
      if let error {
        Task { @MainActor in
          self.setupInProgress = false
          self.activeCallId = nil
          self.pendingActivation = nil
          ready(false, wireError(code: "daily", message: error.localizedDescription))
        }
      }
    }
  }

  func requestLocalEnd() {
    guard let id = activeCallId, !endingLocally else { return }
    endingLocally = true
    let end = CXEndCallAction(call: id)
    controller.request(CXTransaction(action: end)) { _ in
      Task { @MainActor in
        self.endingLocally = false
      }
    }
  }

  func reportConnected() {
    guard let id = activeCallId else { return }
    provider.reportOutgoingCall(with: id, connectedAt: Date())
    setupInProgress = false
  }

  func reportFailed() {
    guard let id = activeCallId else { return }
    provider.reportCall(with: id, endedAt: Date(), reason: .failed)
    activeCallId = nil
    setupInProgress = false
    audioActivated = false
  }

  private func configure(_ payload: [String: Any]) {
    let system = payload["systemCall"] as? [String: Any]
    let config = CXProviderConfiguration(localizedName: (system?["displayName"] as? String) ?? "Call")
    config.supportsVideo = (system?["supportsVideo"] as? Bool) ?? true
    config.maximumCallGroups = 1
    config.maximumCallsPerCallGroup = 1
    config.supportedHandleTypes = [.generic, .phoneNumber]
    config.includesCallsInRecents = (system?["includesCallsInRecents"] as? Bool) ?? true
    if let iconName = system?["iconTemplate"] as? String, let image = UIImage(named: iconName) {
      config.iconTemplateImageData = image.pngData()
    }
    provider.configuration = config
    configured = true
    if pushRegistry == nil {
      let registry = PKPushRegistry(queue: .main)
      registry.delegate = self
      registry.desiredPushTypes = [.voIP]
      pushRegistry = registry
    }
  }

  private func displayIncoming(_ payload: [String: Any], completion: @escaping (String?, String?) -> Void) {
    let callId = (payload["callId"] as? String).flatMap(UUID.init(uuidString:)) ?? UUID()
    let handle = (payload["handle"] as? String) ?? "Call"
    let hasVideo = (payload["hasVideo"] as? Bool) ?? true
    let valid = payload["callId"] is String
    pendingJoinURL = payload["url"] as? String
    pendingJoinToken = payload["token"] as? String
    report(uuid: callId, handle: handle, hasVideo: hasVideo, valid: valid) { error in
      completion(error == nil ? "{}" : nil, error)
    }
  }

  private func report(uuid: UUID, handle: String, hasVideo: Bool, valid: Bool, done: @escaping (String?) -> Void) {
    guard !setupInProgress else {
      done(wireError(code: "callNotPermitted", message: "A system call is already being set up"))
      return
    }
    setupInProgress = true
    activeCallId = uuid
    let update = CXCallUpdate()
    update.remoteHandle = CXHandle(type: .generic, value: handle)
    update.hasVideo = hasVideo
    update.localizedCallerName = handle
    provider.reportNewIncomingCall(with: uuid, update: update) { error in
      Task { @MainActor in
        if !valid || error != nil {
          self.provider.reportCall(with: uuid, endedAt: Date(), reason: .failed)
          self.activeCallId = nil
          self.setupInProgress = false
        } else {
          self.setupInProgress = false
        }
        done(error.map { wireError(code: "daily", message: $0.localizedDescription) })
      }
    }
  }

  private func configureAudioSession() {
    let session = AVAudioSession.sharedInstance()
    let mode: AVAudioSession.Mode = hasVideo ? .videoChat : .voiceChat
    try? session.setCategory(.playAndRecord, mode: mode, options: [.allowBluetooth, .allowBluetoothA2DP])
  }

  func providerDidReset(_ provider: CXProvider) {
    activeCallId = nil
    setupInProgress = false
    audioActivated = false
    pendingActivation?(false, wireError(code: "systemCallEnded", message: "CallKit provider reset"))
    pendingActivation = nil
  }

  func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
    configureAudioSession()
    if let id = activeCallId {
      provider.reportOutgoingCall(with: id, startedConnectingAt: Date())
    }
    action.fulfill()
  }

  func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
    configureAudioSession()
    action.fulfill()
  }

  func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
    action.fulfill()
    let locally = endingLocally
    activeCallId = nil
    setupInProgress = false
    let waiting = pendingActivation
    pendingActivation = nil
    if let waiting {
      waiting(false, wireError(code: "systemCallEnded", message: "Call ended"))
      return
    }
    if locally {
      return
    }
    if let clientId = DailyClientRegistry.shared.existingClientId() {
      DailyClientRegistry.shared.perform(clientId, action: "leave", payloadJson: "{}") { _, _ in }
    }
  }

  func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
    let payload = "{\"microphone\":\(action.isMuted ? "false" : "true")}"
    guard let clientId = DailyClientRegistry.shared.existingClientId() else {
      action.fail()
      return
    }
    DailyClientRegistry.shared.perform(clientId, action: "setInputsEnabled", payloadJson: payload) { _, error in
      if error == nil {
        action.fulfill()
      } else {
        action.fail()
      }
    }
  }

  func provider(_ provider: CXProvider, perform action: CXSetHeldCallAction) {
    let publishing = action.isOnHold ? "false" : "true"
    let payload = "{\"camera\":\(publishing),\"microphone\":\(publishing)}"
    guard let clientId = DailyClientRegistry.shared.existingClientId() else {
      action.fail()
      return
    }
    DailyClientRegistry.shared.perform(clientId, action: "setIsPublishing", payloadJson: payload) { _, error in
      if error == nil {
        action.fulfill()
      } else {
        action.fail()
      }
    }
  }

  func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
    audioActivated = true
    if let paused = pausedPublishing {
      pausedPublishing = nil
      let payload = "{\"camera\":\(paused.camera),\"microphone\":\(paused.microphone)}"
      if let clientId = DailyClientRegistry.shared.existingClientId() {
        DailyClientRegistry.shared.perform(clientId, action: "setIsPublishing", payloadJson: payload) { _, _ in }
      }
      return
    }
    let ready = pendingActivation
    pendingActivation = nil
    ready?(true, nil)
    if let url = pendingJoinURL {
      let token = pendingJoinToken.map { ",\"token\":\"\($0)\"" } ?? ""
      let payload = "{\"url\":\"\(url)\"\(token)}"
      pendingJoinURL = nil
      pendingJoinToken = nil
      let clientId = DailyClientRegistry.shared.clientForSystemJoin()
      DailyClientRegistry.shared.perform(clientId, action: "join", payloadJson: payload) { _, _ in }
    }
  }

  func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
    let ended = activeCallId == nil
    audioActivated = false
    if !ended {
      pausedPublishing = DailyClientRegistry.shared.localPublishing()
      let payload = "{\"camera\":false,\"microphone\":false}"
      if let clientId = DailyClientRegistry.shared.existingClientId() {
        DailyClientRegistry.shared.perform(clientId, action: "setIsPublishing", payloadJson: payload) { _, _ in }
      }
    }
  }

  func provider(_ provider: CXProvider, timedOutPerforming action: CXAction) {
    action.fail()
  }

  func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials, for type: PKPushType) {
    let token = pushCredentials.token.map { String(format: "%02x", $0) }.joined()
    tokenHandler(token)
    NotificationCenter.default.post(name: .dailyVoIPToken, object: token)
  }

  func pushRegistry(_ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload, for type: PKPushType, completion: @escaping () -> Void) {
    let body = payload.dictionaryPayload
    let callId = (body["callId"] as? String).flatMap(UUID.init(uuidString:)) ?? UUID()
    let valid = body["callId"] is String && body["handle"] is String
    let handle = (body["handle"] as? String) ?? "Call"
    let hasVideo = (body["hasVideo"] as? Bool) ?? true
    pendingJoinURL = body["url"] as? String
    pendingJoinToken = body["token"] as? String
    report(uuid: callId, handle: handle, hasVideo: hasVideo, valid: valid) { _ in
      completion()
    }
  }

}

extension Notification.Name {
  static let dailyVoIPToken = Notification.Name("DailyVoIPToken")
}
