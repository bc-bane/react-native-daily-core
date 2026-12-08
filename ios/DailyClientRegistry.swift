import Daily
import ReplayKit
import UIKit

private typealias Completion = (String?, String?) -> Void

class DailyVideoHost: UIView {
  private let videoView = VideoView(frame: .zero)
  var clientId: Int = 0
  var participantId: String = ""
  var videoSource: String = "camera"

  public override init(frame: CGRect) {
    super.init(frame: frame)
    videoView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    videoView.frame = bounds
    videoView.isUserInteractionEnabled = false
    isUserInteractionEnabled = false
    addSubview(videoView)
    DailyClientRegistry.shared.track(host: self)
  }

  public required init?(coder: NSCoder) {
    return nil
  }

  private var appliedTrack: VideoTrack?
  func refreshTrack() {
    let apply = {
      let track = DailyClientRegistry.shared.videoTrack(
        clientId: self.clientId,
        participantId: self.participantId,
        source: self.videoSource
      )
      if self.appliedTrack === track {
        return
      }
      self.appliedTrack = track
      self.videoView.track = track
    }
    if Thread.isMainThread {
      MainActor.assumeIsolated(apply)
    } else {
      DispatchQueue.main.async { MainActor.assumeIsolated(apply) }
    }
  }

  func clearTrack() {
    let apply = {
      self.appliedTrack = nil
      self.videoView.track = nil
    }
    if Thread.isMainThread {
      MainActor.assumeIsolated(apply)
    } else {
      DispatchQueue.main.async { MainActor.assumeIsolated(apply) }
    }
  }

  func setMirrored(_ mirrored: Bool) {
    videoView.transform = mirrored ? CGAffineTransform(scaleX: -1, y: 1) : .identity
  }

  func setObjectFit(_ objectFit: String) {
    videoView.videoScaleMode = objectFit == "contain" ? .fit : .fill
  }

  public override func layoutSubviews() {
    super.layoutSubviews()
    videoView.frame = bounds
    videoView.isUserInteractionEnabled = false
  }

  public override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    nil
  }
}

@objc(DailyClientRegistry)
@MainActor
public class DailyClientRegistry: NSObject {
  @objc public static let shared = DailyClientRegistry()
  @objc public var eventSink: ((NSNumber, NSString, NSString) -> Void)?
  private var eventListenerOwner: UUID?
  var audioLevelSink: ((NSNumber, NSNumber, NSString) -> Void)?
  private var audioLevelOwner: UUID?
  var remoteAudioLevelsSink: ((NSNumber, NSString) -> Void)?
  private var remoteAudioLevelsOwner: UUID?

  static let moduleUnloadNotification = Notification.Name("DailyCallClientModuleUnload")

  private override init() {
    super.init()
    NotificationCenter.default.addObserver(
      forName: CallClient.NotificationName.didJoinFirstCall,
      object: nil,
      queue: .main
    ) { _ in
      UIApplication.shared.isIdleTimerDisabled = true
    }
    NotificationCenter.default.addObserver(
      forName: CallClient.NotificationName.didLeaveLastCall,
      object: nil,
      queue: .main
    ) { _ in
      UIApplication.shared.isIdleTimerDisabled = false
    }
    NotificationCenter.default.addObserver(
      forName: DailyClientRegistry.moduleUnloadNotification,
      object: nil,
      queue: .main
    ) { _ in
      MainActor.assumeIsolated {
        DailyClientRegistry.shared.eventListenerOwner = nil
        DailyClientRegistry.shared.eventSink = nil
        DailyClientRegistry.shared.audioLevelOwner = nil
        DailyClientRegistry.shared.audioLevelSink = nil
        DailyClientRegistry.shared.remoteAudioLevelsOwner = nil
        DailyClientRegistry.shared.remoteAudioLevelsSink = nil
        DailyClientRegistry.shared.destroyAll()
      }
    }
  }

  func setEventListener(owner: UUID, sink: @escaping (NSNumber, NSString, NSString) -> Void) {
    eventListenerOwner = owner
    eventSink = sink
  }

  func clearEventListener(owner: UUID) {
    if eventListenerOwner == owner {
      eventListenerOwner = nil
      eventSink = nil
    }
  }

  func setAudioLevelListener(owner: UUID, sink: @escaping (NSNumber, NSNumber, NSString) -> Void) {
    audioLevelOwner = owner
    audioLevelSink = sink
  }

  func clearAudioLevelListener(owner: UUID) {
    if audioLevelOwner == owner {
      audioLevelOwner = nil
      audioLevelSink = nil
    }
    if remoteAudioLevelsOwner == owner {
      remoteAudioLevelsOwner = nil
      remoteAudioLevelsSink = nil
    }
  }

  func setRemoteAudioLevelsListener(owner: UUID, sink: @escaping (NSNumber, NSString) -> Void) {
    remoteAudioLevelsOwner = owner
    remoteAudioLevelsSink = sink
  }

  private var nextId = 1
  private var boxes: [Int: CallBox] = [:]
  private let hosts = NSHashTable<DailyVideoHost>.weakObjects()

  private var adoptableClientId: Int?

  func localPublishing() -> (camera: Bool, microphone: Bool) {
    guard let id = existingClientId(), let box = boxes[id] else {
      return (false, false)
    }
    return (box.client.publishing.camera.isPublishing, box.client.publishing.microphone.isPublishing)
  }

  func existingClientId() -> Int? {
    boxes.keys.sorted().first
  }

  func clientForSystemJoin() -> Int {
    if let id = boxes.keys.sorted().first {
      return id
    }
    let id = createOnMain()
    adoptableClientId = id
    return id
  }

  @objc public func createOnMain() -> Int {
    if let existing = adoptableClientId, boxes[existing] != nil {
      adoptableClientId = nil
      return existing
    }
    let id = nextId
    nextId += 1
    let box = CallBox(clientId: id)
    boxes[id] = box
    return id
  }

  @objc public func destroy(_ clientId: Int) {
    onMain {
      self.destroyOnMain(clientId)
    }
  }

  @objc public func destroyAll() {
    onMain {
      let ids = Array(self.boxes.keys)
      for id in ids {
        self.destroyOnMain(id)
      }
    }
  }

  private func destroyOnMain(_ clientId: Int) {
    guard let box = boxes.removeValue(forKey: clientId) else {
      return
    }
    box.teardown()
    clearHostTracks(for: clientId)
    updateIdleTimer()
  }

  func updateIdleTimer() {
    DispatchQueue.main.async {
      MainActor.assumeIsolated {
        let joined = self.boxes.values.contains { $0.client.callState == .joined }
        UIApplication.shared.isIdleTimerDisabled = joined
      }
    }
  }

  private func clearHostTracks(for clientId: Int) {
    for host in hosts.allObjects where host.clientId == clientId {
      host.clearTrack()
    }
  }

  @objc public func perform(_ clientId: Int, action: String, payloadJson: String, completion: @escaping (String?, String?) -> Void) {
    let once = OnceCompletion(completion)
    onMain {
      if clientId == 0 {
        SystemCallCenter.shared.perform(action: action, payloadJson: payloadJson, completion: once.call)
        return
      }
      guard let box = self.boxes[clientId] else {
        once.call(nil, wireError(code: "unknownClient", message: "Unknown CallClient \(clientId)"))
        return
      }
      box.perform(action: action, payloadJson: payloadJson) { json, error in
        once.call(json, error)
      }
    }
  }

  func videoTrack(clientId: Int, participantId: String, source: String) -> VideoTrack? {
    guard let box = boxes[clientId], let participantId = ParticipantID(uuidString: participantId) else {
      return nil
    }
    let participant = box.client.participants.all[participantId]
    if source == "screenVideo" {
      return participant?.media?.screenVideo.track
    }
    if source != "camera" {
      return participant?.media?.customVideo[source]?.track
    }
    return participant?.media?.camera.track
  }

  func addCustomVideoTrack(_ clientId: Int, name: String, source: HybridDailyCustomVideoSource, completion: @escaping (String?) -> Void) {
    customVideo(clientId, name: name, source: source, update: false, completion: completion)
  }

  func updateCustomVideoTrack(_ clientId: Int, name: String, source: HybridDailyCustomVideoSource, completion: @escaping (String?) -> Void) {
    customVideo(clientId, name: name, source: source, update: true, completion: completion)
  }

  func removeCustomVideoTrack(_ clientId: Int, name: String, completion: @escaping (String?) -> Void) {
    onMain {
      guard let client = self.boxes[clientId]?.client else {
        completion(wireError(code: "unknownClient", message: "Unknown CallClient \(clientId)"))
        return
      }
      client.removeCustomVideoTrack(name: name) { result in
        switch result {
        case .success: completion(nil)
        case .failure(let error): completion(wireError(code: "daily", message: describe(error)))
        }
      }
    }
  }

  func addCustomAudioTrack(_ clientId: Int, name: String, source: HybridDailyCustomAudioSource, completion: @escaping (String?) -> Void) {
    customAudio(clientId, name: name, source: source, update: false, completion: completion)
  }

  func updateCustomAudioTrack(_ clientId: Int, name: String, source: HybridDailyCustomAudioSource, completion: @escaping (String?) -> Void) {
    customAudio(clientId, name: name, source: source, update: true, completion: completion)
  }

  func removeCustomAudioTrack(_ clientId: Int, name: String, completion: @escaping (String?) -> Void) {
    onMain {
      guard let client = self.boxes[clientId]?.client else {
        completion(wireError(code: "unknownClient", message: "Unknown CallClient \(clientId)"))
        return
      }
      client.removeCustomAudioTrack(name: name) { result in
        switch result {
        case .success: completion(nil)
        case .failure(let error): completion(wireError(code: "daily", message: describe(error)))
        }
      }
    }
  }

  private func customVideo(_ clientId: Int, name: String, source: HybridDailyCustomVideoSource, update: Bool, completion: @escaping (String?) -> Void) {
    onMain {
      guard let client = self.boxes[clientId]?.client else {
        completion(wireError(code: "unknownClient", message: "Unknown CallClient \(clientId)"))
        return
      }
      let finish: (Result<InputSettings, CallClientError>) -> Void = { result in
        switch result {
        case .success: completion(nil)
        case .failure(let error): completion(wireError(code: "daily", message: describe(error)))
        }
      }
      if update {
        client.updateCustomVideoTrack(name: name, source: source, completion: finish)
      } else {
        client.addCustomVideoTrack(name: name, source: source, completion: finish)
      }
    }
  }

  private func customAudio(_ clientId: Int, name: String, source: HybridDailyCustomAudioSource, update: Bool, completion: @escaping (String?) -> Void) {
    onMain {
      guard let client = self.boxes[clientId]?.client else {
        completion(wireError(code: "unknownClient", message: "Unknown CallClient \(clientId)"))
        return
      }
      let finish: (Result<InputSettings, CallClientError>) -> Void = { result in
        switch result {
        case .success: completion(nil)
        case .failure(let error): completion(wireError(code: "daily", message: describe(error)))
        }
      }
      if update {
        client.updateCustomAudioTrack(name: name, source: source, completion: finish)
      } else {
        client.addCustomAudioTrack(name: name, source: source, completion: finish)
      }
    }
  }

  func track(host: DailyVideoHost) {
    hosts.add(host)
  }

  func untrack(host: DailyVideoHost) {
    hosts.remove(host)
  }

  func refreshHosts() {
    for host in hosts.allObjects {
      host.refreshTrack()
    }
  }

  fileprivate func emit(clientId: Int, type: String, payload: String) {
    eventSink?(NSNumber(value: clientId), type as NSString, payload as NSString)
  }

  fileprivate func emitAudioLevel(clientId: Int, audioLevel: Double, participantId: String) {
    audioLevelSink?(NSNumber(value: clientId), NSNumber(value: audioLevel), participantId as NSString)
  }

  fileprivate func emitRemoteAudioLevels(clientId: Int, levels: [String: Double]) {
    var body: [String: NSNumber] = [:]
    levels.forEach { body[$0.key] = NSNumber(value: $0.value) }
    remoteAudioLevelsSink?(NSNumber(value: clientId), stringify(body) as NSString)
  }

  fileprivate func box(_ clientId: Int) -> CallBox? {
    boxes[clientId]
  }

  private func onMain(_ work: @escaping @MainActor () -> Void) {
    if Thread.isMainThread {
      MainActor.assumeIsolated(work)
    } else {
      DispatchQueue.main.async { MainActor.assumeIsolated(work) }
    }
  }

}

private final class OnceCompletion: @unchecked Sendable {
  private let lock = NSLock()
  private var completion: Completion?

  init(_ completion: @escaping Completion) {
    self.completion = completion
  }

  func call(_ json: String?, _ error: String?) {
    lock.lock()
    let completion = self.completion
    self.completion = nil
    lock.unlock()
    let coded = error.map { existing -> String in
      existing.hasPrefix("{") ? existing : wireError(code: "daily", message: existing)
    }
    completion?(json, coded)
  }
}

@MainActor
private final class CallBox: NSObject, CallClientDelegate {
  let clientId: Int
  let client: CallClient
  private var revision = 0
  private var activeSpeakerJson: Any = NSNull()
  private var networkStatsJson: Any = NSNull()
  private var screenShareWait: Completion?
  private var screenSharePicker: UIView?
  private var awaitingBroadcast = false
  private var broadcastLive = false
  private var stopWait: Completion?

  init(clientId: Int) {
    self.clientId = clientId
    self.client = CallClient()
    super.init()
    client.delegate = self
  }

  func teardown() {
    let state = client.callState
    if state == .joined || state == .joining {
      client.leave { [self] _ in
        self.client.delegate = nil
      }
    } else {
      client.delegate = nil
    }
  }

  func perform(action: String, payloadJson: String, completion: @escaping Completion) {
    let payload = jsonObject(payloadJson)
    switch action {
    case "join":
      join(payload, completion)
    case "leave":
      SystemCallCenter.shared.requestLocalEnd()
      client.leave { result in
        self.hop {
          switch result {
          case .success:
            self.clearTransientState()
            completion(self.snapshot(), nil)
          case .failure(let error):
            completion(nil, wireError(code: "daily", message: describe(error)))
          }
        }
      }
    case "callConfigFor":
      callConfig(payload, completion)
    case "setUserName":
      client.set(username: payload["userName"] as? String) { result in self.finish(result, completion) }
    case "setProxyUrl":
      client.set(proxyUrl: payload["proxyUrl"] as? String) { result in self.finish(result, completion) }
    case "setIceConfig":
      client.set(iceConfig: iceConfig(payload["iceConfig"] as? [String: Any])) { result in self.finish(result, completion) }
    case "setInputsEnabled":
      setInputs(payload, completion)
    case "updateInputs":
      updateInputs(payload, completion)
    case "setIsPublishing":
      setPublishing(payload, completion)
    case "updatePublishing":
      updatePublishing(payload, completion)
    case "setCameraTorch":
      client.setCameraTorch((payload["enabled"] as? Bool) ?? false) { result in self.finish(result, completion) }
    case "setCameraZoom":
      client.setCameraZoom((payload["ratio"] as? NSNumber)?.doubleValue ?? 1) { result in self.finish(result, completion) }
    case "setAudioDevice":
      setAudioDevice(payload, completion)
    case "setSubscriptionState":
      setSubscription(payload, completion)
    case "setSubscriptionProfile":
      setProfile(payload, completion)
    case "updatePermissions":
      updatePermissions(payload, completion)
    case "updateRemoteParticipants":
      updateRemotes(payload, completion)
    case "ejectRemoteParticipants":
      eject(payload, completion)
    case "sendAppMessage":
      sendMessage(payload, completion)
    case "startScreenShare":
      presentScreenSharePicker(completion)
    case "stopScreenShare":
      stopScreenShare(completion)
    case "startRecording":
      client.startRecording(streamID: streamId(payload["streamId"] as? String), forceNew: payload["forceNew"] as? Bool) { result in
        self.hop {
          switch result {
          case .success(let id): completion("{\"streamId\":\"\(id.uuidString)\"}", nil)
          case .failure(let error): completion(nil, describe(error))
          }
        }
      }
    case "stopRecording":
      client.stopRecording(streamID: streamId(payload["streamId"] as? String)) { result in self.finish(result, completion) }
    case "startLiveStream":
      startLiveStream(payload, completion)
    case "stopLiveStream":
      client.stopLiveStream(streamID: streamId(payload["streamId"] as? String)) { result in self.finish(result, completion) }
    case "addLiveStreamingEndpoints":
      guard let endpoints = preconfigured(payload) else {
        completion(nil, "addLiveStreamingEndpoints only accepts preconfigured endpoints")
        return
      }
      client.addLiveStreamingEndpoints(endpoints: endpoints, streamID: streamId(payload["streamId"] as? String)) { result in self.finish(result, completion) }
    case "removeLiveStreamingEndpoints":
      guard let endpoints = preconfigured(payload) else {
        completion(nil, "removeLiveStreamingEndpoints only accepts preconfigured endpoints")
        return
      }
      client.removeLiveStreamingEndpoints(endpoints: endpoints, streamID: streamId(payload["streamId"] as? String)) { result in self.finish(result, completion) }
    case "startTranscription":
      client.startTranscription(withSettings: transcription(payload)) { result in self.finish(result, completion) }
    case "stopTranscription":
      client.stopTranscription { result in self.finish(result, completion) }
    case "startLocalAudioLevelObserver":
      client.startLocalAudioLevelObserver(intervalMs: interval(payload)) { result in self.finish(result, completion) }
    case "stopLocalAudioLevelObserver":
      client.stopLocalAudioLevelObserver { result in self.finish(result, completion) }
    case "startRemoteParticipantsAudioLevelObserver":
      client.startRemoteParticipantsAudioLevelObserver(intervalMs: interval(payload)) { result in self.finish(result, completion) }
    case "stopRemoteParticipantsAudioLevelObserver":
      client.stopRemoteParticipantsAudioLevelObserver { result in self.finish(result, completion) }
    case "snapshot":
      completion(snapshot(), nil)
    default:
      completion(nil, "Unsupported action \(action)")
    }
  }

  private func join(_ payload: [String: Any], _ completion: @escaping Completion) {
    if payload["systemCall"] is [String: Any] {
      guard SystemCallCenter.shared.isEnabled else {
        completion(nil, wireError(code: "systemCallDisabled", message: "System call integration is not enabled"))
        return
      }
      let system = payload["systemCall"] as? [String: Any] ?? [:]
      let handle = (system["handle"] as? String) ?? "Call"
      let handleType = (system["handleType"] as? String) ?? "generic"
      let hasVideo = (system["hasVideo"] as? Bool) ?? true
      SystemCallCenter.shared.beginOutgoing(handle: handle, handleType: handleType, hasVideo: hasVideo) { activated, error in
        if let error {
          completion(nil, error)
          return
        }
        guard activated else {
          completion(nil, wireError(code: "systemCallEnded", message: "System call ended before audio started"))
          return
        }
        self.joinDaily(payload, completion)
      }
      return
    }
    joinDaily(payload, completion)
  }

  private func joinDaily(_ payload: [String: Any], _ completion: @escaping Completion) {
    guard let urlString = payload["url"] as? String, let url = URL(string: urlString) else {
      completion(nil, "A room URL is required")
      return
    }
    let token = (payload["token"] as? String).map { MeetingToken(stringValue: $0) }
    let finish: (Result<CallJoinData, CallClientError>) -> Void = { result in
      self.hop {
        switch result {
        case .success:
          SystemCallCenter.shared.reportConnected()
          DailyClientRegistry.shared.updateIdleTimer()
          completion(self.snapshot(), nil)
        case .failure(let error):
          SystemCallCenter.shared.reportFailed()
          completion(nil, wireError(code: "daily", message: describe(error)))
        }
      }
    }
    if let clientSettings = payload["clientSettings"] as? [String: Any] {
      client.join(url: url, token: token, settings: joinSettings(clientSettings), completion: finish)
    } else {
      client.join(url: url, token: token, completion: finish)
    }
  }

  private func callConfig(_ payload: [String: Any], _ completion: @escaping Completion) {
    guard let urlString = payload["url"] as? String, let url = URL(string: urlString) else {
      completion(nil, "A room URL is required")
      return
    }
    let token = (payload["token"] as? String).map { MeetingToken(stringValue: $0) }
    client.callConfigFor(url: url, token: token) { result in
      self.hop {
        switch result {
        case .success(let config): completion(callConfigJson(config), nil)
        case .failure(let error): completion(nil, describe(error))
        }
      }
    }
  }

  private func setInputs(_ payload: [String: Any], _ completion: @escaping Completion) {
    var values: [OutboundMediaType: Bool] = [:]
    if let camera = payload["camera"] as? Bool { values[.camera] = camera }
    if let microphone = payload["microphone"] as? Bool { values[.microphone] = microphone }
    client.setInputsEnabled(values) { result in self.finish(result, completion) { self.snapshot() } }
  }

  private func updateInputs(_ payload: [String: Any], _ completion: @escaping Completion) {
    var cameraUpdate: Update<CameraInputSettingsUpdate>?
    if let camera = payload["camera"] as? [String: Any] {
      var value = CameraInputSettingsUpdate()
      if let enabled = camera["isEnabled"] as? Bool {
        value.isEnabled = .set(enabled)
      }
      if let facing = camera["facingMode"] as? String, let mode = MediaTrackFacingMode(rawValue: facing) {
        var settings = VideoMediaTrackSettingsUpdate()
        settings.facingMode = .set(mode)
        value.settings = .set(settings)
      }
      cameraUpdate = .set(value)
    }
    var microphoneUpdate: Update<MicrophoneInputSettingsUpdate>?
    if let microphone = payload["microphone"] as? [String: Any], let enabled = microphone["isEnabled"] as? Bool {
      microphoneUpdate = .set(.enabled(enabled))
    }
    var screenUpdate: Update<ScreenVideoInputSettingsUpdate>?
    if let screen = payload["screenVideo"] as? [String: Any], let enabled = screen["isEnabled"] as? Bool {
      screenUpdate = .set(.enabled(enabled))
    }
    client.updateInputs(.set(InputSettingsUpdate(
      camera: cameraUpdate,
      microphone: microphoneUpdate,
      screenVideo: screenUpdate
    ))) { result in self.finish(result.map { _ in () }, completion) { self.snapshot() } }
  }

  private func presentScreenSharePicker(_ completion: @escaping Completion) {
    hop {
      guard let bundleId = Bundle.main.object(forInfoDictionaryKey: "DailyScreenCaptureExtensionBundleIdentifier") as? String,
            !bundleId.isEmpty else {
        completion(nil, wireError(code: "screenShareFailed", message: "Screen share needs DailyScreenCaptureExtensionBundleIdentifier in Info.plist"))
        return
      }
      guard let window = keyWindow() else {
        completion(nil, wireError(code: "screenShareFailed", message: "Screen share needs a visible window"))
        return
      }
      let picker = RPSystemBroadcastPickerView(frame: CGRect(x: 0, y: 0, width: 44, height: 44))
      picker.preferredExtension = bundleId
      picker.showsMicrophoneButton = false
      picker.alpha = 0.02
      window.addSubview(picker)
      picker.layoutIfNeeded()
      guard let button = findBroadcastButton(in: picker) else {
        picker.removeFromSuperview()
        completion(nil, wireError(code: "screenShareFailed", message: "Screen share picker button was not found"))
        return
      }
      self.screenSharePicker = picker
      self.screenShareWait = completion
      self.awaitingBroadcast = true
      button.sendActions(for: .touchUpInside)
      NotificationCenter.default.addObserver(
        self,
        selector: #selector(self.screenShareAppBecameActive),
        name: UIApplication.didBecomeActiveNotification,
        object: nil
      )
    }
  }

  @objc private func screenShareAppBecameActive() {
    guard awaitingBroadcast else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { [weak self] in
      guard let self, self.awaitingBroadcast, !self.broadcastLive else { return }
      self.finishScreenShareWait(
        nil,
        wireError(code: "screenShareCanceled", message: "Screen share was canceled")
      )
      self.emit("screenShareCanceled", [:])
    }
  }

  private func finishScreenShareWait(_ json: String?, _ error: String?) {
    awaitingBroadcast = false
    NotificationCenter.default.removeObserver(self, name: UIApplication.didBecomeActiveNotification, object: nil)
    screenSharePicker?.removeFromSuperview()
    screenSharePicker = nil
    let wait = screenShareWait
    screenShareWait = nil
    wait?(json, error)
  }

  private func stopScreenShare(_ completion: @escaping Completion) {
    client.updateInputs(.set(InputSettingsUpdate(screenVideo: .set(.enabled(false))))) { result in
      self.hop {
        switch result {
        case .success:
          if self.broadcastLive {
            self.stopWait = completion
          } else {
            completion(self.snapshot(), nil)
          }
        case .failure(let error):
          completion(nil, wireError(code: "daily", message: describe(error)))
        }
      }
    }
  }

  private func setPublishing(_ payload: [String: Any], _ completion: @escaping Completion) {
    var values: [OutboundMediaType: Bool] = [:]
    if let camera = payload["camera"] as? Bool { values[.camera] = camera }
    if let microphone = payload["microphone"] as? Bool { values[.microphone] = microphone }
    client.setIsPublishing(values) { result in self.finish(result, completion) { self.snapshot() } }
  }

  private func updatePublishing(_ payload: [String: Any], _ completion: @escaping Completion) {
    switch publishingUpdate(payload) {
    case .failure(let message):
      completion(nil, message)
    case .success(let publishing):
      client.updatePublishing(.set(publishing)) { result in
        self.finish(result.map { _ in () }, completion) { self.snapshot() }
      }
    }
  }

  private func setAudioDevice(_ payload: [String: Any], _ completion: @escaping Completion) {
    guard let deviceId = payload["deviceId"] as? String, let device = AudioDeviceType(deviceID: deviceId) else {
      completion(nil, "Unknown audio device")
      return
    }
    client.set(preferredAudioDevice: device) { result in
      self.hop {
        switch result {
        case .success:
          self.emit("audioDeviceUpdated", ["deviceId": device.deviceID])
          completion(self.snapshot(), nil)
        case .failure(let error):
          completion(nil, wireError(code: "daily", message: describe(error)))
        }
      }
    }
  }

  private func setSubscription(_ payload: [String: Any], _ completion: @escaping Completion) {
    guard let id = participant(payload["participantId"] as? String) else {
      completion(nil, "A participant id is required")
      return
    }
    if let stateName = payload["state"] as? String, let state = SubscriptionState(rawValue: stateName) {
      client.setSubscriptionState(for: id, state) { result in self.finish(result, completion) }
      return
    }
    var media: [InboundMediaType: SubscriptionState] = [:]
    if let value = payload["camera"] as? String, let state = SubscriptionState(rawValue: value) { media[.video] = state }
    if let value = payload["microphone"] as? String, let state = SubscriptionState(rawValue: value) { media[.audio] = state }
    if let value = payload["screenVideo"] as? String, let state = SubscriptionState(rawValue: value) { media[.screenVideo] = state }
    if let value = payload["screenAudio"] as? String, let state = SubscriptionState(rawValue: value) { media[.screenAudio] = state }
    client.setSubscriptionState(for: id, media) { result in self.finish(result, completion) }
  }

  private func setProfile(_ payload: [String: Any], _ completion: @escaping Completion) {
    guard let id = participant(payload["participantId"] as? String), let name = payload["profile"] as? String else {
      completion(nil, "A participant id and profile are required")
      return
    }
    guard let data = "\"\(name)\"".data(using: .utf8), let profile = try? JSONDecoder().decode(SubscriptionProfile.self, from: data) else {
      completion(nil, "Unknown subscription profile")
      return
    }
    client.setSubscriptionProfile(for: id, profile) { result in self.finish(result, completion) }
  }

  private func updatePermissions(_ payload: [String: Any], _ completion: @escaping Completion) {
    guard let id = participant(payload["participantId"] as? String) else {
      completion(nil, "A participant id is required")
      return
    }
    if client.participants.local.id == id {
      client.updatePermissions(permissions(payload)) { result in self.finish(result, completion) }
      return
    }
    var update = RemoteParticipantUpdate()
    update.permissions = permissions(payload)
    client.updateRemoteParticipants([id: update]) { result in self.finish(result, completion) }
  }

  private func updateRemotes(_ payload: [String: Any], _ completion: @escaping Completion) {
    var updates: [ParticipantID: RemoteParticipantUpdate] = [:]
    for (key, value) in payload {
      guard let id = ParticipantID(uuidString: key), let body = value as? [String: Any] else { continue }
      var update = RemoteParticipantUpdate()
      if let permissionsJson = body["permissions"] as? [String: Any] {
        update.permissions = permissions(permissionsJson)
      }
      if let inputs = body["inputsEnabled"] as? [String: Any] {
        update.inputsEnabled = RemoteInputsEnabledUpdate(
          microphone: inputs["microphone"] as? Bool,
          camera: inputs["camera"] as? Bool
        )
      }
      updates[id] = update
    }
    client.updateRemoteParticipants(updates) { result in self.finish(result, completion) }
  }

  private func eject(_ payload: [String: Any], _ completion: @escaping Completion) {
    let ids = ((payload["ids"] as? [String]) ?? []).compactMap { ParticipantID(uuidString: $0) }
    client.ejectRemoteParticipants(ids) { result in self.finish(result, completion) }
  }

  private func sendMessage(_ payload: [String: Any], _ completion: @escaping Completion) {
    let message = (payload["message"] as? String) ?? ""
    let data = jsonData(forAppMessage: message)
    let recipient: AppMessageRecipient
    if let to = payload["to"] as? String, let id = ParticipantID(uuidString: to) {
      recipient = .participant(id)
    } else {
      recipient = .all
    }
    client.sendAppMessage(json: data, to: recipient) { result in self.finish(result, completion) }
  }

  private func startLiveStream(_ payload: [String: Any], _ completion: @escaping Completion) {
    let endpoints: LiveStreamEndpoints
    if let names = payload["preconfigured"] as? [String] {
      endpoints = .preconfigured(PreconfiguredEndpoints(preconfiguredEndpoints: names))
    } else {
      let urls = ((payload["rtmpUrls"] as? [String]) ?? []).compactMap { URL(string: $0) }
      endpoints = .rtmpURLs(RTMPURLEndpoints(rtmpURLs: urls))
    }
    client.startLiveStream(endpoints: endpoints, streamID: streamId(payload["streamId"] as? String), forceNew: payload["forceNew"] as? Bool) { result in
      self.hop {
        switch result {
        case .success(let id): completion("{\"streamId\":\"\(id.uuidString)\"}", nil)
        case .failure(let error): completion(nil, describe(error))
        }
      }
    }
  }

  private func clearTransientState() {
    activeSpeakerJson = NSNull()
    networkStatsJson = NSNull()
  }

  private func snapshot() -> String {
    revision += 1
    let participants = client.participants
    let body: [String: Any] = [
      "rev": revision,
      "callState": client.callState.rawValue,
      "participants": participantsJson(participants),
      "participantCounts": ["present": client.participantCounts.present, "hidden": client.participantCounts.hidden],
      "inputs": inputsJson(client.inputs),
      "publishing": publishingJson(client.publishing),
      "availableDevices": devicesJson(client.availableDevices),
      "audioDevice": client.audioDevice.deviceID,
      "activeSpeaker": activeSpeakerJson,
      "networkStats": networkStatsJson,
      "localAudioLevel": 0,
      "remoteParticipantsAudioLevel": [:] as [String: Double],
    ]
    return stringify(body)
  }

  private func finish(
    _ result: Result<(), CallClientError>,
    _ completion: @escaping Completion,
    success: @escaping () -> String = { "{}" }
  ) {
    hop {
      switch result {
      case .success: completion(success(), nil)
      case .failure(let error): completion(nil, describe(error))
      }
    }
  }

  nonisolated private func hop(_ work: @escaping @MainActor () -> Void) {
    if Thread.isMainThread {
      MainActor.assumeIsolated(work)
    } else {
      DispatchQueue.main.async {
        MainActor.assumeIsolated(work)
      }
    }
  }

  private func emit(_ type: String, _ payload: [String: Any]) {
    revision += 1
    let wrapped: [String: Any] = ["rev": revision, "data": payload]
    DailyClientRegistry.shared.emit(clientId: clientId, type: type, payload: stringify(wrapped))
    if type == "participantJoined" || type == "participantUpdated" || type == "participantLeft" {
      DailyClientRegistry.shared.refreshHosts()
    }
  }

  nonisolated func callClient(_ callClient: CallClient, callStateUpdated state: CallState) {
    hop {
      DailyClientRegistry.shared.updateIdleTimer()
      self.emit("callStateUpdated", ["state": state.rawValue])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, participantJoined participant: Participant) {
    hop {
      self.emit("participantJoined", participantJson(participant))
    }
  }

  nonisolated func callClient(_ callClient: CallClient, participantUpdated participant: Participant) {
    hop {
      self.emit("participantUpdated", participantJson(participant))
    }
  }

  nonisolated func callClient(_ callClient: CallClient, participantLeft participant: Participant, withReason reason: ParticipantLeftReason) {
    hop {
      self.emit("participantLeft", [
        "participant": participantJson(participant),
        "reason": normalizeLeaveReason(reason.rawValue),
      ])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, participantCountsUpdated participantCounts: ParticipantCounts) {
    hop {
      self.emit("participantCountsUpdated", ["present": participantCounts.present, "hidden": participantCounts.hidden])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, activeSpeakerChanged activeSpeaker: Participant?) {
    hop {
      let json: Any = activeSpeaker.map { participantJson($0) } ?? NSNull()
      self.activeSpeakerJson = json
      self.emit("activeSpeakerChanged", ["participant": json])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, inputsUpdated inputs: InputSettings) {
    hop {
      self.emit("inputsUpdated", inputsJson(inputs))
    }
  }

  nonisolated func callClient(_ callClient: CallClient, publishingUpdated publishing: PublishingSettings) {
    hop {
      self.emit("publishingUpdated", publishingJson(publishing))
    }
  }

  nonisolated func callClient(_ callClient: CallClient, availableDevicesUpdated availableDevices: Devices) {
    hop {
      self.emit("availableDevicesUpdated", devicesJson(availableDevices))
    }
  }

  nonisolated func callClient(_ callClient: CallClient, error: CallClientError) {
    hop {
      self.emit("error", ["message": describe(error)])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, appMessageAsJson jsonData: Data, from participantID: ParticipantID) {
    hop {
      self.emit("appMessage", ["message": appMessageText(jsonData), "from": normalizeParticipantId(participantID.uuidString)])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, appMessageFromRestApiAsJson jsonData: Data) {
    hop {
      self.emit("appMessageFromRestApi", ["message": String(data: jsonData, encoding: .utf8) ?? ""])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, networkStatsUpdated networkStats: NetworkStats) {
    hop {
      let body: [String: Any] = [
        "quality": networkStats.quality,
        "threshold": networkStats.threshold.rawValue,
        "previousThreshold": networkStats.previousThreshold?.rawValue ?? NSNull(),
      ]
      self.networkStatsJson = body
      self.emit("networkStatsUpdated", body)
    }
  }

  nonisolated func callClient(_ callClient: CallClient, networkConnectionStatusUpdated status: NetworkConnectionStatusUpdate) {
    hop {
      let text: String
      if let data = try? JSONEncoder().encode(status),
         let string = String(data: data, encoding: .utf8) {
        text = string
      } else {
        text = String(describing: status)
      }
      self.emit("networkConnectionStatusUpdated", ["status": text])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, localAudioLevel audioLevel: Float) {
    hop {
      DailyClientRegistry.shared.emitAudioLevel(clientId: self.clientId, audioLevel: Double(audioLevel), participantId: "")
    }
  }

  nonisolated func callClient(_ callClient: CallClient, remoteParticipantsAudioLevel participantsAudioLevel: [ParticipantID: Float]) {
    hop {
      var levels: [String: Double] = [:]
      participantsAudioLevel.forEach { id, level in
        levels[normalizeParticipantId(id.uuidString)] = Double(level)
      }
      DailyClientRegistry.shared.emitRemoteAudioLevels(clientId: self.clientId, levels: levels)
    }
  }

  nonisolated func callClient(_ callClient: CallClient, subscriptionsUpdated subscriptions: SubscriptionSettingsByID) {
    hop {
      var body: [String: Any] = [:]
      for id in subscriptions.keys {
        guard let settings = subscriptions[id] else { continue }
        body[normalizeParticipantId(id.uuidString)] = [
          "profile": settings.profile.stringValue,
          "media": mediaSubscriptionJson(settings.media),
        ]
      }
      self.emit("subscriptionsUpdated", body)
    }
  }

  nonisolated func callClient(_ callClient: CallClient, subscriptionProfilesUpdated subscriptionProfiles: SubscriptionProfileSettingsByProfile) {
    hop {
      var body: [String: Any] = [:]
      for profile in subscriptionProfiles.keys {
        guard let settings = subscriptionProfiles[profile] else { continue }
        body[profile.stringValue] = mediaSubscriptionJson(settings)
      }
      self.emit("subscriptionProfilesUpdated", body)
    }
  }

  nonisolated func callClient(_ callClient: CallClient, recordingStartedWithStatus status: RecordingStatus) {
    hop {
      self.emit("recordingStarted", ["streamId": status.streamID.uuidString])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, recordingStoppedForStreamWithID streamID: StreamID) {
    hop {
      self.emit("recordingStopped", ["streamId": streamID.uuidString])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, recordingError error: String, forStreamWithID streamID: StreamID) {
    hop {
      self.emit("recordingError", ["streamId": streamID.uuidString, "message": error])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, liveStreamStartedWithStatus status: LiveStreamStatus) {
    hop {
      self.emit("liveStreamStarted", ["streamId": status.streamID.uuidString])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, liveStreamStoppedForStreamWithID streamID: StreamID) {
    hop {
      self.emit("liveStreamStopped", ["streamId": streamID.uuidString])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, liveStreamError error: String, forStreamWithID streamID: StreamID) {
    hop {
      self.emit("liveStreamError", ["streamId": streamID.uuidString, "message": error])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, liveStreamWarning warning: String, forStreamWithID streamID: StreamID) {
    hop {
      self.emit("liveStreamWarning", ["streamId": streamID.uuidString, "message": warning])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, transcriptionStarted status: TranscriptionStatus) {
    hop {
      self.emit("transcriptionStarted", ["started": true])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, transcriptionStoppedBy trigger: TranscriptionStopTrigger?) {
    hop {
      let described = String(describing: trigger).lowercased()
      let stoppedByError = trigger != nil && described.contains("error")
      self.emit("transcriptionStopped", ["stoppedByError": stoppedByError])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, transcriptionMessage: TranscriptionMessage) {
    hop {
      self.emit("transcriptionMessage", [
        "participantId": normalizeParticipantId(transcriptionMessage.participantID.uuidString),
        "text": transcriptionMessage.text,
        "timestamp": ISO8601DateFormatter().string(from: transcriptionMessage.timestamp),
      ])
    }
  }

  nonisolated func callClient(_ callClient: CallClient, transcriptionError error: String) {
    hop {
      self.emit("transcriptionError", ["message": error])
    }
  }

  nonisolated func callClientDidDetectStartOfSystemBroadcast(_ callClient: CallClient) {
    hop {
      self.broadcastLive = true
      self.awaitingBroadcast = false
      self.emit("systemBroadcastStarted", [:])
      self.client.updateInputs(.set(InputSettingsUpdate(screenVideo: .set(.enabled(true))))) { result in
        self.hop {
          switch result {
          case .success:
            self.finishScreenShareWait(self.snapshot(), nil)
          case .failure(let error):
            self.finishScreenShareWait(nil, wireError(code: "daily", message: describe(error)))
          }
        }
      }
    }
  }

  nonisolated func callClientDidDetectEndOfSystemBroadcast(_ callClient: CallClient) {
    hop {
      self.broadcastLive = false
      self.emit("systemBroadcastStopped", [:])
      self.client.updateInputs(.set(InputSettingsUpdate(screenVideo: .set(.enabled(false))))) { result in
        self.hop {
          let wait = self.stopWait
          self.stopWait = nil
          switch result {
          case .success:
            wait?(self.snapshot(), nil)
          case .failure(let error):
            wait?(nil, wireError(code: "daily", message: describe(error)))
          }
        }
      }
    }
  }
}

private func describe(_ error: CallClientError) -> String {
  switch error {
  case .unknown(let message):
    if let message, !message.isEmpty {
      return message
    }
    return "Unknown Daily error"
  case .core(let inner):
    if let nested = inner as? CallClientError {
      return describe(nested)
    }
    let nsError = inner as NSError
    if let reason = nsError.localizedFailureReason, !reason.isEmpty {
      return reason
    }
    let description = nsError.localizedDescription
    if !description.contains("CallClientError error") {
      return description
    }
    return String(describing: inner)
  @unknown default:
    return String(describing: error)
  }
}

private func keyWindow() -> UIWindow? {
  UIApplication.shared.connectedScenes
    .compactMap { $0 as? UIWindowScene }
    .flatMap(\.windows)
    .first { $0.isKeyWindow }
}

private func jsonData(forAppMessage message: String) -> Data {
  if let data = message.data(using: .utf8),
     (try? JSONSerialization.jsonObject(with: data)) != nil {
    return data
  }
  return (try? JSONSerialization.data(withJSONObject: message, options: .fragmentsAllowed)) ?? Data("\"\"".utf8)
}

private func appMessageText(_ data: Data) -> String {
  if let text = try? JSONSerialization.jsonObject(with: data) as? String {
    return text
  }
  return String(data: data, encoding: .utf8) ?? ""
}

private func callConfigJson(_ config: CallConfiguration) -> String {
  let permissions = config.permissionsOnJoin
  let base = permissions.canReceive.base
  let body: [String: Any] = [
    "roomName": config.roomName,
    "isOwner": config.isOwner,
    "initialCameraEnabled": config.initialCameraEnabled,
    "initialMicrophoneEnabled": config.initialMicrophoneEnabled,
    "recordingMode": recordingModeName(config.recordingMode),
    "ejectAtRoomExpiration": config.ejectAtRoomExpiration,
    "ejectAtTokenExpiration": config.ejectAtTokenExpiration,
    "terseLoggingEnabled": config.terseLoggingEnabled,
    "initialUserName": config.initialUserName ?? NSNull(),
    "userId": config.userID ?? NSNull(),
    "roomExpiration": config.roomExpiration ?? NSNull(),
    "tokenExpiration": config.tokenExpiration ?? NSNull(),
    "roomNotBefore": config.roomNotBefore ?? NSNull(),
    "tokenNotBefore": config.tokenNotBefore ?? NSNull(),
    "permissionsOnJoin": [
      "hasPresence": permissions.hasPresence,
      "canSend": permissions.canSend.map { $0.rawValue },
      "canAdmin": permissions.canAdmin.map { $0.rawValue },
      "canReceive": [
        "base": [
          "camera": base.camera,
          "microphone": base.microphone,
          "screenVideo": base.screenVideo,
          "screenAudio": base.screenAudio,
        ],
      ],
    ],
  ]
  return stringify(body)
}

private func recordingModeName(_ mode: RecordingMode) -> String {
  switch mode {
  case .cloud: return "cloud"
  case .cloudAudioOnly: return "cloud-audio-only"
  case .rawTracks: return "raw-tracks"
  case .local: return "local"
  case .off: return "off"
  @unknown default: return "off"
  }
}

private func mediaSubscriptionJson(_ media: MediaSubscriptionSettings) -> [String: String] {
  subscriptionMediaMap(
    camera: media.camera.subscriptionState.rawValue,
    microphone: media.microphone.subscriptionState.rawValue,
    screenVideo: media.screenVideo.subscriptionState.rawValue,
    screenAudio: media.screenAudio.subscriptionState.rawValue
  )
}

func jsonObject(_ raw: String) -> [String: Any] {
  guard let data = raw.data(using: .utf8),
        let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
    return [:]
  }
  return object
}

private func stringify(_ object: Any) -> String {
  guard JSONSerialization.isValidJSONObject(object),
        let data = try? JSONSerialization.data(withJSONObject: object),
        let string = String(data: data, encoding: .utf8) else {
    return "{}"
  }
  return string
}

private func participant(_ id: String?) -> ParticipantID? {
  guard let id else { return nil }
  return ParticipantID(uuidString: id)
}

private func streamId(_ id: String?) -> StreamID? {
  guard let id else { return nil }
  return StreamID(uuidString: id)
}

private func interval(_ payload: [String: Any]) -> UInt64? {
  let value = (payload["intervalMs"] as? NSNumber)?.uint64Value ?? 0
  return value == 0 ? nil : value
}

private func permissions(_ json: [String: Any]) -> ParticipantPermissionsUpdate {
  let canSend = (json["canSend"] as? [String])?.compactMap { CanSendPermission(rawValue: $0) }
  return ParticipantPermissionsUpdate(
    hasPresence: json["hasPresence"] as? Bool,
    canSend: canSend.map { Set($0) }
  )
}

private func iceConfig(_ json: [String: Any]?) -> IceConfig? {
  guard let servers = json?["iceServers"] as? [[String: Any]] else { return nil }
  let iceServers = servers.map { server in
    IceServers(
      username: server["username"] as? String,
      credential: server["credential"] as? String,
      urls: server["urls"] as? [String] ?? []
    )
  }
  return IceConfig(iceServers: iceServers)
}

private func preconfigured(_ payload: [String: Any]) -> PreconfiguredEndpoints? {
  guard let names = payload["preconfigured"] as? [String] else { return nil }
  return PreconfiguredEndpoints(preconfiguredEndpoints: names)
}

private func transcription(_ payload: [String: Any]) -> TranscriptionSettings {
  TranscriptionSettings(
    language: payload["language"] as? String,
    model: payload["model"] as? String,
    profanityFilter: payload["profanityFilter"] as? Bool,
    punctuate: payload["punctuate"] as? Bool,
    includeRawResponse: payload["includeRawResponse"] as? Bool
  )
}

private func participantJson(_ participant: Participant) -> [String: Any] {
  let info: [String: Any] = [
    "isLocal": participant.info.isLocal,
    "isOwner": participant.info.isOwner,
    "userId": participant.info.userID ?? NSNull(),
    "userName": participant.info.username ?? NSNull(),
  ]
  var body: [String: Any] = [
    "id": normalizeParticipantId(participant.id.uuidString),
    "info": info,
  ]
  if let media = participant.media {
    body["media"] = [
      "camera": trackJson(media.camera),
      "microphone": trackJson(media.microphone),
      "screenVideo": trackJson(media.screenVideo),
      "screenAudio": trackJson(media.screenAudio),
      "customVideo": media.customVideo.mapValues { trackJson($0) },
      "customAudio": media.customAudio.mapValues { trackJson($0) },
    ]
  } else {
    body["media"] = NSNull()
  }
  return body
}

private func participantsJson(_ participants: Participants) -> [String: Any] {
  var all: [String: Any] = [:]
  participants.all.forEach { all[normalizeParticipantId($0.key.uuidString)] = participantJson($0.value) }
  return ["local": participantJson(participants.local), "all": all]
}

private func trackJson(_ info: ParticipantVideoInfo) -> [String: String] {
  ["state": mediaState(info.state), "subscribed": info.subscribed.rawValue]
}

private func trackJson(_ info: ParticipantAudioInfo) -> [String: String] {
  ["state": mediaState(info.state), "subscribed": info.subscribed.rawValue]
}

private func mediaState(_ state: MediaState) -> String {
  switch state {
  case .blocked: return "blocked"
  case .off: return "off"
  case .receivable: return "receivable"
  case .loading: return "loading"
  case .playable: return "playable"
  case .interrupted: return "interrupted"
  @unknown default: return "off"
  }
}

private func inputsJson(_ inputs: InputSettings) -> [String: Any] {
  [
    "camera": ["isEnabled": inputs.camera.isEnabled],
    "microphone": ["isEnabled": inputs.microphone.isEnabled],
    "screenVideo": ["isEnabled": inputs.screenVideo.isEnabled],
    "customVideo": inputs.customVideo.mapValues { ["isEnabled": $0.isEnabled] },
    "customAudio": inputs.customAudio.mapValues { ["isEnabled": $0.isEnabled] },
  ]
}

private func publishingJson(_ publishing: PublishingSettings) -> [String: Any] {
  [
    "camera": [
      "isPublishing": publishing.camera.isPublishing,
      "sendSettings": videoSendJson(publishing.camera.sendSettings),
    ],
    "microphone": ["isPublishing": publishing.microphone.isPublishing],
    "screenVideo": [
      "isPublishing": publishing.screenVideo.isPublishing,
      "sendSettings": videoSendJson(publishing.screenVideo.sendSettings),
    ],
    "customVideo": publishing.customVideo.mapValues { settings in
      [
        "isPublishing": settings.isPublishing,
        "sendSettings": videoSendJson(settings.sendSettings),
      ]
    },
    "customAudio": publishing.customAudio.mapValues { ["isPublishing": $0.isPublishing] },
  ]
}

private func videoSendJson(_ settings: VideoSendSettings) -> [String: Any] {
  [
    "allowAdaptiveLayers": settings.allowAdaptiveLayers,
    "preferredCodec": settings.preferredCodec.rawValue,
    "startBitrate": NSNumber(value: settings.startBitrate),
    "adaptiveLayerMaxBitrate": settings.adaptiveLayerMaxBitrate.map { NSNumber(value: $0) } ?? NSNull(),
  ]
}

private func joinSettings(_ clientSettings: [String: Any]) -> ClientSettingsUpdate {
  var settings = ClientSettingsUpdate()
  let connection = clientSettings["connection"] as? [String: Any]
  let bitrate = connection?["initialReceiveBitrate"] as? NSNumber
  let hasInputs = clientSettings["camera"] != nil || clientSettings["microphone"] != nil
  if hasInputs || bitrate == nil {
    var update = InputSettingsUpdate()
    if let camera = clientSettings["camera"] as? Bool {
      update.camera = .set(.enabled(camera))
    }
    if let microphone = clientSettings["microphone"] as? Bool {
      update.microphone = .set(.enabled(microphone))
    }
    settings.inputs = .set(update)
  }
  if let bitrate {
    settings.connection = ConnectionSettings(initialReceiveBitrate: Int(truncating: bitrate))
  }
  return settings
}

private func publishingUpdate(_ payload: [String: Any]) -> Result<PublishingSettingsUpdate, String> {
  var publishing = PublishingSettingsUpdate()
  if let camera = payload["camera"] as? [String: Any] {
    switch videoPublishingUpdate(camera) {
    case .success(let update): publishing.camera = .set(update)
    case .failure(let message): return .failure(message)
    }
  }
  if let microphone = payload["microphone"] as? [String: Any], let enabled = microphone["isPublishing"] as? Bool {
    publishing.microphone = .set(MicrophonePublishingSettingsUpdate(isPublishing: .set(enabled)))
  }
  if let screen = payload["screenVideo"] as? [String: Any] {
    switch videoPublishingUpdate(screen) {
    case .success(let update): publishing.screenVideo = .set(update)
    case .failure(let message): return .failure(message)
    }
  }
  if let customVideo = payload["customVideo"] as? [String: Any] {
    for (name, value) in customVideo {
      guard let track = value as? [String: Any] else { continue }
      switch customVideoPublishingUpdate(track) {
      case .success(let update): publishing.customVideo[name] = update
      case .failure(let message): return .failure(message)
      }
    }
  }
  if let customAudio = payload["customAudio"] as? [String: Any] {
    for (name, value) in customAudio {
      guard let track = value as? [String: Any] else { continue }
      var update = CustomAudioPublishingSettingsUpdate()
      if let enabled = track["isPublishing"] as? Bool {
        update.isPublishing = .set(enabled)
      }
      publishing.customAudio[name] = update
    }
  }
  return .success(publishing)
}

private func customVideoPublishingUpdate(_ payload: [String: Any]) -> Result<CustomVideoPublishingSettingsUpdate, String> {
  var update = CustomVideoPublishingSettingsUpdate()
  if let publishing = payload["isPublishing"] as? Bool {
    update.isPublishing = .set(publishing)
  }
  if let send = payload["sendSettings"] as? [String: Any] {
    switch videoSendUpdate(send) {
    case .success(let settings): update.sendSettings = .set(settings)
    case .failure(let message): return .failure(message)
    }
  }
  return .success(update)
}

private func videoPublishingUpdate(_ payload: [String: Any]) -> Result<CameraPublishingSettingsUpdate, String> {
  var update = CameraPublishingSettingsUpdate()
  if let publishing = payload["isPublishing"] as? Bool {
    update.isPublishing = .set(publishing)
  }
  if let send = payload["sendSettings"] as? [String: Any] {
    switch videoSendUpdate(send) {
    case .success(let settings): update.sendSettings = .set(settings)
    case .failure(let message): return .failure(message)
    }
  }
  return .success(update)
}

private func videoSendUpdate(_ payload: [String: Any]) -> Result<VideoSendSettingsUpdate, String> {
  var update = VideoSendSettingsUpdate()
  if payload.keys.contains("preferredCodec") {
    let value = payload["preferredCodec"]
    if value is NSNull {
      update.preferredCodec = .fromDefaults
    } else if let name = value as? String, let codec = VideoSendSettingsCodecName(rawValue: name) {
      update.preferredCodec = .set(codec)
    } else {
      let name = (value as? String) ?? "null"
      return .failure(wireError(code: "unsupportedCodec", message: "Unknown video codec \(name)"))
    }
  }
  if let allow = payload["allowAdaptiveLayers"] as? Bool {
    update.allowAdaptiveLayers = .set(allow)
  }
  if let start = payload["startBitrate"] as? NSNumber {
    update.startBitrate = .set(start.uint32Value)
  }
  if payload.keys.contains("adaptiveLayerMaxBitrate") {
    let value = payload["adaptiveLayerMaxBitrate"]
    if value is NSNull {
      update.adaptiveLayerMaxBitrate = .fromDefaults
    } else if let cap = value as? NSNumber {
      update.adaptiveLayerMaxBitrate = .set(cap.uint32Value)
    }
  }
  return .success(update)
}

private func devicesJson(_ devices: Devices) -> [String: Any] {
  func list(_ devices: [Device]) -> [[String: String]] {
    devices.map { ["deviceId": $0.deviceID, "groupId": $0.groupID, "kind": $0.kind.rawValue, "label": $0.label] }
  }
  return [
    "camera": list(devices.camera),
    "microphone": list(devices.microphone),
    "speaker": list(devices.speaker),
    "audio": list(devices.audio),
  ]
}
