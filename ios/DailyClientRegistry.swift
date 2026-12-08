import Daily
import ReplayKit
import UIKit

// Publishing updates fail with JSON strings. Swift.Result requires Error,
// and Daily.Error hides the Swift protocol in this file.
extension String: @retroactive Swift.Error {}

private typealias Completion = (String?, String?) -> Void

class DailyVideoHost: UIView, VideoViewDelegate {
  private let videoView = VideoView(frame: .zero)
  var clientId: Int = 0
  var participantId: String = ""
  var videoSource: String = "camera" {
    didSet { applyFit() }
  }
  private var objectFit: String?
  private var videoSize = CGSize.zero

  public override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .black
    videoView.frame = bounds
    videoView.isUserInteractionEnabled = false
    videoView.delegate = self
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
    self.objectFit = objectFit
    applyFit()
  }

  nonisolated func videoView(_ videoView: VideoView, didChangeVideoSize size: CGSize) {
    DispatchQueue.main.async { [weak self] in
      self?.videoSize = size
      self?.setNeedsLayout()
    }
  }

  private func applyFit() {
    let entire = videoSource == "screenVideo" || objectFit == "contain"
    videoView.videoScaleMode = entire ? .fit : .fill
    setNeedsLayout()
  }

  public override func layoutSubviews() {
    super.layoutSubviews()
    videoView.isUserInteractionEnabled = false
    let entire = videoSource == "screenVideo" || objectFit == "contain"
    guard entire, videoSize.width > 0, videoSize.height > 0, bounds.width > 0, bounds.height > 0 else {
      videoView.frame = bounds
      return
    }
    let frameAspect = videoSize.width / videoSize.height
    let viewAspect = bounds.width / bounds.height
    let size = frameAspect > viewAspect
      ? CGSize(width: bounds.width, height: bounds.width / frameAspect)
      : CGSize(width: bounds.height * frameAspect, height: bounds.height)
    videoView.frame = CGRect(
      x: bounds.midX - size.width / 2,
      y: bounds.midY - size.height / 2,
      width: size.width,
      height: size.height
    )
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
    videoInfo(clientId: clientId, participantId: participantId, source: source)?.track
  }

  func playableVideoTrack(clientId: Int, participantId: String, source: String) -> VideoTrack? {
    guard let info = videoInfo(clientId: clientId, participantId: participantId, source: source) else {
      return nil
    }
    guard case .playable = info.state else { return nil }
    return info.track
  }

  private func videoInfo(clientId: Int, participantId: String, source: String) -> ParticipantVideoInfo? {
    guard let box = boxes[clientId], let participantId = ParticipantID(uuidString: participantId) else {
      return nil
    }
    let participant = box.client.participants.all[participantId]
    if source == "screenVideo" {
      return participant?.media?.screenVideo
    }
    if source != "camera" {
      return participant?.media?.customVideo[source]
    }
    return participant?.media?.camera
  }

  private let frameCaptureLock = NSLock()
  private var frameCaptures: [ObjectIdentifier: OneShotI420Consumer] = [:]

  func captureVideoFrame(
    clientId: Int,
    participantId: String,
    source: String,
    deliver: @escaping (I420Planes) -> Void,
    fail: @escaping (String) -> Void
  ) {
    guard let track = playableVideoTrack(clientId: clientId, participantId: participantId, source: source) else {
      fail(wireError(code: "invalidFrame", message: "No playable video track"))
      return
    }
    let ticket = FrameCaptureTicket()
    let consumer = OneShotI420Consumer { [weak self] frame in
      guard let consumer = ticket.take() else { return }
      let planes: I420Planes
      do {
        planes = try i420Planes(from: frame)
      } catch {
        self?.releaseFrameCapture(consumer, track: track)
        let message = (error as? FrameReadError)?.message ?? wireError(code: "invalidFrame", message: "Could not read a video frame")
        DispatchQueue.main.async { fail(message) }
        return
      }
      self?.releaseFrameCapture(consumer, track: track)
      DispatchQueue.main.async { deliver(planes) }
    }
    ticket.consumer = consumer
    frameCaptureLock.lock()
    frameCaptures[ObjectIdentifier(consumer)] = consumer
    frameCaptureLock.unlock()
    track.add(frameConsumer: consumer)
  }

  private func releaseFrameCapture(_ consumer: OneShotI420Consumer, track: VideoTrack) {
    track.remove(frameConsumer: consumer)
    frameCaptureLock.lock()
    frameCaptures.removeValue(forKey: ObjectIdentifier(consumer))
    frameCaptureLock.unlock()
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
  private var screenShare = ScreenShareWatch()
  private var screenShareWatch: DispatchWorkItem?
  private var stopWait: Completion?

  init(clientId: Int) {
    self.clientId = clientId
    self.client = CallClient()
    super.init()
    client.delegate = self
  }

  func teardown() {
    let client = self.client
    client.delegate = nil
    let callState: String
    switch client.callState {
    case .joined:
      callState = "joined"
    case .joining:
      callState = "joining"
    case .leaving:
      callState = "leaving"
    default:
      callState = "other"
    }
    if shouldLeaveOnDestroy(callState: callState) {
      client.leave { _ in }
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
      if let microphone = payload["microphone"] as? Bool {
        SystemCallCenter.shared.pushMicrophone(enabled: microphone)
      }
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
    case "updateSubscriptions":
      updateSubscriptions(payload, completion)
    case "updateSubscriptionProfiles":
      updateSubscriptionProfiles(payload, completion)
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
      let streaming: StreamingSettings?
      switch streamingSettingsResult(payload["streamingSettings"] as? [String: Any]) {
      case .success(let settings):
        streaming = settings
      case .failure(let message):
        completion(nil, message)
        return
      }
      client.startRecording(
        streamingSettings: streaming,
        streamID: streamId(payload["streamId"] as? String),
        forceNew: payload["forceNew"] as? Bool
      ) { result in
        self.hop {
          switch result {
          case .success(let id): completion("{\"streamId\":\"\(id.uuidString)\"}", nil)
          case .failure(let error): completion(nil, describe(error))
          }
        }
      }
    case "stopRecording":
      client.stopRecording(streamID: streamId(payload["streamId"] as? String)) { result in self.finish(result, completion) }
    case "updateRecording":
      updateRecording(payload, completion)
    case "startLiveStream":
      startLiveStream(payload, completion)
    case "stopLiveStream":
      client.stopLiveStream(streamID: streamId(payload["streamId"] as? String)) { result in self.finish(result, completion) }
    case "updateLiveStream":
      updateLiveStream(payload, completion)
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
    guard let urlString = parsableRoomURL(payload["url"] as? String), let url = URL(string: urlString) else {
      SystemCallCenter.shared.reportFailed()
      completion(nil, wireError(code: "daily", message: "A room URL is required"))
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
      let settings = videoTrackSettings(camera)
      if settings.changed {
        value.settings = .set(settings.update)
      }
      cameraUpdate = .set(value)
    }
    var microphoneUpdate: Update<MicrophoneInputSettingsUpdate>?
    if let microphone = payload["microphone"] as? [String: Any] {
      var update = MicrophoneInputSettingsUpdate()
      if let enabled = microphone["isEnabled"] as? Bool {
        update.isEnabled = .set(enabled)
      }
      if microphone.keys.contains("deviceId") {
        var audio = AudioMediaTrackSettingsUpdate()
        if microphone["deviceId"] is NSNull {
          audio.deviceID = .fromDefaults
        } else if let id = microphone["deviceId"] as? String {
          audio.deviceID = .set(id)
        }
        update.settings = .set(audio)
      }
      microphoneUpdate = .set(update)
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
      button.sendActions(for: .touchUpInside)
      NotificationCenter.default.addObserver(
        self,
        selector: #selector(self.screenShareAppWillResign),
        name: UIApplication.willResignActiveNotification,
        object: nil
      )
      NotificationCenter.default.addObserver(
        self,
        selector: #selector(self.screenShareAppBecameActive),
        name: UIApplication.didBecomeActiveNotification,
        object: nil
      )
      self.applyScreenShare(stepScreenShare(self.screenShare, .present))
    }
  }

  @objc private func screenShareAppWillResign() {
    applyScreenShare(stepScreenShare(screenShare, .willResignActive))
  }

  @objc private func screenShareAppBecameActive() {
    applyScreenShare(stepScreenShare(screenShare, .didBecomeActive))
  }

  private func applyScreenShare(_ step: ScreenShareStep) {
    screenShare = step.watch
    switch step.command {
    case .schedule(let delay, let token):
      armScreenShareWatch(after: delay, token: token)
    case .failCanceled(let code, let message):
      finishScreenShareWait(nil, wireError(code: code, message: message))
      emit("screenShareCanceled", [:])
    case nil:
      break
    }
  }

  private func armScreenShareWatch(after delay: TimeInterval, token: Int) {
    screenShareWatch?.cancel()
    let work = DispatchWorkItem { [weak self] in
      guard let self else { return }
      let step = stepScreenShare(self.screenShare, .watchFired(token: token))
      guard step.command != nil else { return }
      self.applyScreenShare(step)
    }
    screenShareWatch = work
    DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
  }

  private func finishScreenShareWait(_ json: String?, _ error: String?) {
    screenShare = stepScreenShare(screenShare, .settled).watch
    screenShareWatch?.cancel()
    screenShareWatch = nil
    NotificationCenter.default.removeObserver(self, name: UIApplication.willResignActiveNotification, object: nil)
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
          if self.screenShare.broadcastLive {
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
    switch mediaSubscriptionUpdate(payload) {
    case .failure(let message):
      completion(nil, message)
    case .success(let media):
      var updates = SubscriptionSettingsUpdatesByID()
      updates[id] = .set(SubscriptionSettingsUpdate(media: .set(media)))
      client.updateSubscriptions(forParticipants: .set(updates)) { result in
        self.finish(result.map { _ in () }, completion)
      }
    }
  }

  private func updateSubscriptions(_ payload: [String: Any], _ completion: @escaping Completion) {
    let participants = subscriptionUpdatesById(payload["participants"] as? [String: Any])
    let profiles = subscriptionUpdatesByProfile(payload["participantsWithProfiles"] as? [String: Any])
    switch (participants, profiles) {
    case (.failure(let message), _), (_, .failure(let message)):
      completion(nil, message)
    case (.success(let people), .success(let named)):
      if people != nil && named != nil {
        client.updateSubscriptions(forParticipants: .set(people!), participantsWithProfiles: .set(named!)) { result in
          self.finish(result.map { _ in () }, completion)
        }
      } else if let people {
        client.updateSubscriptions(forParticipants: .set(people)) { result in
          self.finish(result.map { _ in () }, completion)
        }
      } else if let named {
        client.updateSubscriptions(forParticipantsWithProfiles: .set(named)) { result in
          self.finish(result.map { _ in () }, completion)
        }
      } else {
        completion(self.snapshot(), nil)
      }
    }
  }

  private func updateSubscriptionProfiles(_ payload: [String: Any], _ completion: @escaping Completion) {
    switch profileSettingsUpdates(payload["profiles"] as? [String: Any]) {
    case .failure(let message):
      completion(nil, message)
    case .success(let updates):
      client.updateSubscriptionProfiles(.set(updates)) { result in
        self.finish(result.map { _ in () }, completion)
      }
    }
  }

  private func updateRecording(_ payload: [String: Any], _ completion: @escaping Completion) {
    switch streamingLayout(payload["layout"] as? [String: Any]) {
    case .failure(let message):
      completion(nil, message)
    case .success(let layout):
      guard let layout else {
        completion(nil, wireError(code: "daily", message: "updateRecording requires a layout"))
        return
      }
      client.updateRecording(
        streamingSettings: StreamingSettingsUpdate(layout: layout),
        streamID: streamId(payload["streamId"] as? String)
      ) { result in self.finish(result, completion) }
    }
  }

  private func updateLiveStream(_ payload: [String: Any], _ completion: @escaping Completion) {
    switch streamingLayout(payload["layout"] as? [String: Any]) {
    case .failure(let message):
      completion(nil, message)
    case .success(let layout):
      guard let layout else {
        completion(nil, wireError(code: "daily", message: "updateLiveStream requires a layout"))
        return
      }
      client.updateLiveStream(
        streamingSettings: StreamingSettingsUpdate(layout: layout),
        streamID: streamId(payload["streamId"] as? String)
      ) { result in self.finish(result, completion) }
    }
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
    let streaming: StreamingSettings?
    switch streamingSettingsResult(payload["streamingSettings"] as? [String: Any]) {
    case .success(let settings):
      streaming = settings
    case .failure(let message):
      completion(nil, message)
      return
    }
    client.startLiveStream(
      endpoints: endpoints,
      streamingSettings: streaming,
      streamID: streamId(payload["streamId"] as? String),
      forceNew: payload["forceNew"] as? Bool
    ) { result in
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
    let body = withCommandSnapshotFields(
      [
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
        "callConfiguration": client.callConfiguration.map { callConfigObject($0) } ?? NSNull(),
      ],
      subscriptions: subscriptionsObject(client.subscriptions),
      subscriptionProfiles: subscriptionProfilesObject(client.subscriptionProfiles)
    )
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

  nonisolated func callClient(_ callClient: CallClient, callConfigurationUpdated callConfiguration: CallConfiguration?) {
    hop {
      let json: Any = callConfiguration.map { callConfigObject($0) } ?? NSNull()
      self.emit("callConfigurationUpdated", ["callConfiguration": json])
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
      let body = networkStatsBody(networkStats)
      self.networkStatsJson = body
      self.emit("networkStatsUpdated", body)
    }
  }

  nonisolated func callClient(_ callClient: CallClient, networkConnectionStatusUpdated status: NetworkConnectionStatusUpdate) {
    hop {
      self.emit("networkConnectionStatusUpdated", ["status": networkStatusText(status)])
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
      self.emit("subscriptionsUpdated", self.subscriptionsObject(subscriptions))
    }
  }

  nonisolated func callClient(_ callClient: CallClient, subscriptionProfilesUpdated subscriptionProfiles: SubscriptionProfileSettingsByProfile) {
    hop {
      self.emit("subscriptionProfilesUpdated", self.subscriptionProfilesObject(subscriptionProfiles))
    }
  }

  private func subscriptionsObject(_ subscriptions: SubscriptionSettingsByID) -> [String: Any] {
    var body: [String: Any] = [:]
    for id in subscriptions.keys {
      guard let settings = subscriptions[id] else { continue }
      body[normalizeParticipantId(id.uuidString)] = [
        "profile": settings.profile.stringValue,
        "media": mediaSubscriptionJson(settings.media),
      ]
    }
    return body
  }

  private func subscriptionProfilesObject(_ subscriptionProfiles: SubscriptionProfileSettingsByProfile) -> [String: Any] {
    var body: [String: Any] = [:]
    for profile in subscriptionProfiles.keys {
      guard let settings = subscriptionProfiles[profile] else { continue }
      body[profile.stringValue] = mediaSubscriptionJson(settings)
    }
    return body
  }

  nonisolated func callClient(_ callClient: CallClient, recordingStartedWithStatus status: RecordingStatus) {
    hop {
      self.emit("recordingStarted", recordingStatusJson(status))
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
      self.emit("liveStreamStarted", liveStreamStatusJson(status))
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
      self.emit("transcriptionStarted", [
        "transcriptId": status.transcriptID ?? NSNull(),
        "startedBy": status.startedBy.map { normalizeParticipantId($0.uuidString) } ?? NSNull(),
        "language": status.language ?? NSNull(),
        "model": status.model ?? NSNull(),
      ])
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
      var body: [String: Any] = [
        "participantId": normalizeParticipantId(transcriptionMessage.participantID.uuidString),
        "text": transcriptionMessage.text,
        "timestamp": ISO8601DateFormatter().string(from: transcriptionMessage.timestamp),
      ]
      if let raw = transcriptionMessage.rawResponse {
        body["rawResponse"] = jsonValueObject(raw)
      }
      self.emit("transcriptionMessage", body)
    }
  }

  nonisolated func callClient(_ callClient: CallClient, transcriptionError error: String) {
    hop {
      self.emit("transcriptionError", ["message": error])
    }
  }

  nonisolated func callClientDidDetectStartOfSystemBroadcast(_ callClient: CallClient) {
    hop {
      self.screenShare = stepScreenShare(self.screenShare, .broadcastStarted).watch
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
      self.screenShare = stepScreenShare(self.screenShare, .broadcastEnded).watch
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
  stringify(callConfigObject(config))
}

private func callConfigObject(_ config: CallConfiguration) -> [String: Any] {
  let permissions = config.permissionsOnJoin
  return [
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
      "canReceive": canReceiveJson(permissions.canReceive),
    ],
  ]
}

private func canReceiveJson(_ permission: CanReceivePermission) -> [String: Any] {
  var body: [String: Any] = ["base": canReceiveMediaJson(permission.base)]
  if let byUserId = permission.byUserId {
    body["byUserId"] = byUserId.mapValues { canReceivePartialJson($0) }
  }
  if let byParticipantId = permission.byParticipantId {
    var mapped: [String: Any] = [:]
    byParticipantId.forEach { mapped[normalizeParticipantId($0.key)] = canReceivePartialJson($0.value) }
    body["byParticipantId"] = mapped
  }
  return body
}

private func canReceiveMediaJson(_ media: CanReceiveMediaPermissionFull) -> [String: Any] {
  [
    "camera": media.camera,
    "microphone": media.microphone,
    "screenVideo": media.screenVideo,
    "screenAudio": media.screenAudio,
    "customVideo": media.customVideo,
    "customAudio": media.customAudio,
  ]
}

private func canReceivePartialJson(_ media: CanReceiveMediaPermissionPartial) -> [String: Any] {
  var body: [String: Any] = [:]
  if let camera = media.camera { body["camera"] = camera }
  if let microphone = media.microphone { body["microphone"] = microphone }
  if let screenVideo = media.screenVideo { body["screenVideo"] = screenVideo }
  if let screenAudio = media.screenAudio { body["screenAudio"] = screenAudio }
  if let customVideo = media.customVideo { body["customVideo"] = customVideo }
  if let customAudio = media.customAudio { body["customAudio"] = customAudio }
  return body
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

private func mediaSubscriptionJson(_ media: MediaSubscriptionSettings) -> [String: Any] {
  [
    "camera": media.camera.subscriptionState.rawValue,
    "microphone": media.microphone.subscriptionState.rawValue,
    "screenVideo": media.screenVideo.subscriptionState.rawValue,
    "screenAudio": media.screenAudio.subscriptionState.rawValue,
    "customVideo": media.customVideo.mapValues { $0.subscriptionState.rawValue },
    "customAudio": media.customAudio.mapValues { $0.subscriptionState.rawValue },
    "receiveSettings": [
      "camera": ["maxQuality": media.camera.receiveSettings.maxQuality.rawValue],
      "screenVideo": ["maxQuality": media.screenVideo.receiveSettings.maxQuality.rawValue],
      "customVideo": media.customVideo.mapValues { ["maxQuality": $0.receiveSettings.maxQuality.rawValue] },
    ],
  ]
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
  let canAdmin = (json["canAdmin"] as? [String])?.compactMap { CanAdminPermission(rawValue: $0) }
  return ParticipantPermissionsUpdate(
    hasPresence: json["hasPresence"] as? Bool,
    canSend: canSend.map { Set($0) },
    canAdmin: canAdmin.map { Set($0) },
    canReceive: (json["canReceive"] as? [String: Any]).flatMap { canReceiveUpdate($0) }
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
    redact: payload["redact"] as? [String],
    punctuate: payload["punctuate"] as? Bool,
    endpointing: endpointing(payload["endpointing"]),
    includeRawResponse: payload["includeRawResponse"] as? Bool,
    extra: (payload["extra"] as? [String: Any]).map { jsonValues($0) }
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

private func trackJson(_ info: ParticipantVideoInfo) -> [String: Any] {
  trackBody(info.state, info.subscribed.rawValue)
}

private func trackJson(_ info: ParticipantAudioInfo) -> [String: Any] {
  trackBody(info.state, info.subscribed.rawValue)
}

private func trackBody(_ state: MediaState, _ subscribed: String) -> [String: Any] {
  var body: [String: Any] = ["state": mediaState(state), "subscribed": subscribed]
  if case .off(let reasons) = state {
    body["offReasons"] = reasons.map(\.rawValue).sorted()
  }
  return body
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
    "camera": [
      "isEnabled": inputs.camera.isEnabled,
      "settings": cameraSettingsJson(inputs.camera.settings),
    ],
    "microphone": [
      "isEnabled": inputs.microphone.isEnabled,
      "settings": ["deviceId": (inputs.microphone.settings.deviceID as Any?) ?? NSNull()],
    ],
    "screenVideo": ["isEnabled": inputs.screenVideo.isEnabled],
    "customVideo": inputs.customVideo.mapValues { ["isEnabled": $0.isEnabled] },
    "customAudio": inputs.customAudio.mapValues { ["isEnabled": $0.isEnabled] },
  ]
}

private func cameraSettingsJson(_ settings: VideoMediaTrackSettings) -> [String: Any] {
  [
    "deviceId": settings.deviceID ?? NSNull(),
    "width": NSNumber(value: settings.width),
    "height": NSNumber(value: settings.height),
    "frameRate": NSNumber(value: settings.frameRate),
    "facingMode": settings.facingMode.rawValue,
    "torch": settings.torch,
    "zoom": NSNumber(value: settings.zoom),
  ]
}

private func publishingJson(_ publishing: PublishingSettings) -> [String: Any] {
  [
    "camera": [
      "isPublishing": publishing.camera.isPublishing,
      "sendSettings": videoSendJson(publishing.camera.sendSettings),
    ],
    "microphone": [
      "isPublishing": publishing.microphone.isPublishing,
      "sendSettings": audioSendJson(publishing.microphone.sendSettings),
    ],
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
    "customAudio": publishing.customAudio.mapValues { settings in
      [
        "isPublishing": settings.isPublishing,
        "sendSettings": audioSendJson(settings.sendSettings),
      ]
    },
  ]
}

private func videoSendJson(_ settings: VideoSendSettings) -> [String: Any] {
  [
    "allowAdaptiveLayers": settings.allowAdaptiveLayers,
    "preferredCodec": settings.preferredCodec.rawValue,
    "startBitrate": NSNumber(value: settings.startBitrate),
    "adaptiveLayerMaxBitrate": settings.adaptiveLayerMaxBitrate.map { NSNumber(value: $0) } ?? NSNull(),
    "maxQuality": settings.maxQuality.rawValue,
    "encodings": encodingsJson(settings.encodings),
  ]
}

private func encodingsJson(_ encodings: VideoEncodingSettings) -> [String: Any] {
  switch encodings {
  case .mode(let mode):
    return ["mode": mode.rawValue]
  case .config(let config):
    var ladder: [String: Any] = ["low": encodingLayerJson(config.low)]
    if let medium = config.medium {
      ladder["medium"] = encodingLayerJson(medium)
    }
    if let high = config.high {
      ladder["high"] = encodingLayerJson(high)
    }
    return ladder
  }
}

private func encodingLayerJson(_ layer: VideoEncodingSettingsConfig) -> [String: Any] {
  [
    "maxBitrate": NSNumber(value: layer.maxBitrate),
    "maxFramerate": NSNumber(value: layer.maxFramerate),
    "scaleResolutionDownBy": NSNumber(value: layer.scaleResolutionDownBy),
  ]
}

private func audioSendJson(_ settings: AudioSendSettings) -> [String: Any] {
  [
    "channelConfig": settings.channelConfig.rawValue,
    "bitrate": settings.bitrate.map { NSNumber(value: $0) } ?? NSNull(),
  ]
}

private func networkStatsBody(_ stats: NetworkStats) -> [String: Any] {
  let latest = stats.stats.latest
  return [
    "quality": stats.quality,
    "threshold": stats.threshold.rawValue,
    "previousThreshold": stats.previousThreshold?.rawValue ?? NSNull(),
    "stats": [
      "latest": [
        "receiveBitsPerSecond": numberOrNull(latest.receiveBitsPerSecond),
        "sendBitsPerSecond": numberOrNull(latest.sendBitsPerSecond),
        "timestamp": latest.timestamp.map { NSNumber(value: $0) } ?? NSNull(),
        "videoRecvBitsPerSecond": numberOrNull(latest.videoRecvBitsPerSecond),
        "videoSendBitsPerSecond": numberOrNull(latest.videoSendBitsPerSecond),
        "videoRecvPacketLoss": numberOrNull(latest.videoRecvPacketLoss),
        "videoSendPacketLoss": numberOrNull(latest.videoSendPacketLoss),
        "totalRecvPacketLoss": numberOrNull(latest.totalRecvPacketLoss),
        "totalSendPacketLoss": numberOrNull(latest.totalSendPacketLoss),
      ],
      "worstVideoReceivePacketLoss": numberOrNull(stats.stats.worstVideoReceivePacketLoss),
      "worstVideoSendPacketLoss": numberOrNull(stats.stats.worstVideoSendPacketLoss),
    ],
  ]
}

private func numberOrNull(_ value: Double?) -> Any {
  value.map { NSNumber(value: $0) } ?? NSNull()
}

private func networkStatusText(_ status: NetworkConnectionStatusUpdate) -> String {
  let mirror = Mirror(reflecting: status)
  var connection: String?
  var event: String?
  for child in mirror.children {
    if child.label == "connection" {
      connection = enumCaseName(String(describing: child.value))
    }
    if child.label == "event" {
      event = enumCaseName(String(describing: child.value))
    }
  }
  if let connection, let event {
    return connectionStatusText(connection: connection, event: event)
  }
  return String(describing: status)
}

private func recordingStatusJson(_ status: RecordingStatus) -> [String: Any] {
  [
    "streamId": status.streamID.uuidString,
    "recordingId": status.recordingID?.uuidString ?? NSNull(),
    "startedBy": status.startedBy.map { normalizeParticipantId($0.uuidString) } ?? NSNull(),
    "layout": status.layout.map { layoutJson($0) } ?? NSNull(),
  ]
}

private func liveStreamStatusJson(_ status: LiveStreamStatus) -> [String: Any] {
  [
    "streamId": status.streamID.uuidString,
    "startedBy": status.startedBy.map { normalizeParticipantId($0.uuidString) } ?? NSNull(),
    "layout": status.layout.map { layoutJson($0) } ?? NSNull(),
  ]
}

private func layoutJson(_ layout: StreamingLayout) -> [String: Any] {
  switch layout {
  case .default(let value):
    var body: [String: Any] = ["preset": "default"]
    if let maxCamStreams = value.maxCamStreams {
      body["maxCamStreams"] = maxCamStreams
    }
    return body
  case .audioOnly:
    return ["preset": "audioOnly"]
  case .rawTracksAudioOnly:
    return ["preset": "rawTracksAudioOnly"]
  case .activeParticipant:
    return ["preset": "activeParticipant"]
  case .singleParticipant(let value):
    return [
      "preset": "singleParticipant",
      "sessionId": normalizeParticipantId(value.sessionID.uuidString),
    ]
  case .portrait(let value):
    var body: [String: Any] = ["preset": "portrait", "variant": value.variant.rawValue]
    if let maxCamStreams = value.maxCamStreams {
      body["maxCamStreams"] = maxCamStreams
    }
    return body
  case .custom(let value):
    var params: [String: Any] = [:]
    for (key, param) in value.compositionParams {
      params[key.stringValue] = compositionParamJson(param)
    }
    var body: [String: Any] = [
      "preset": "custom",
      "compositionId": value.compositionID.stringValue,
      "compositionParams": params,
    ]
    if let assets = value.sessionAssets {
      var mapped: [String: String] = [:]
      for (key, url) in assets {
        mapped[key.stringValue] = url.absoluteString
      }
      body["sessionAssets"] = mapped
    }
    return body
  }
}

private func compositionParamJson(_ param: CustomStreamingCompositionParam) -> Any {
  switch param {
  case .boolean(let value): return value
  case .float(let value): return value
  case .integer(let value): return value
  case .string(let value): return value
  }
}

private func jsonValueObject(_ object: [String: JSONValue]) -> [String: Any] {
  object.mapValues { jsonValue($0) }
}

private func jsonValue(_ value: JSONValue) -> Any {
  switch value {
  case .null: return NSNull()
  case .bool(let flag): return flag
  case .number(let number): return NSDecimalNumber(decimal: number)
  case .string(let text): return text
  case .array(let values): return values.map { jsonValue($0) }
  case .object(let object): return jsonValueObject(object)
  }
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
  if let microphone = payload["microphone"] as? [String: Any] {
    switch audioPublishingUpdate(microphone) {
    case .success(let update): publishing.microphone = .set(update)
    case .failure(let message): return .failure(message)
    }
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
      switch customAudioPublishingUpdate(track) {
      case .success(let update): publishing.customAudio[name] = update
      case .failure(let message): return .failure(message)
      }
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
  if let quality = payload["maxQuality"] as? String {
    guard let maxQuality = VideoSendSettingsMaxQuality(rawValue: quality) else {
      return .failure(wireError(code: "daily", message: "Unknown maxQuality \(quality)"))
    }
    update.maxQuality = .set(maxQuality)
  }
  if let encodings = payload["encodings"] as? [String: Any] {
    switch encodingsUpdate(encodings) {
    case .success(let value): update.encodings = .set(value)
    case .failure(let message): return .failure(message)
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

private struct PreparedVideoSettings {
  var update = VideoMediaTrackSettingsUpdate()
  var changed = false
}

private func videoTrackSettings(_ camera: [String: Any]) -> PreparedVideoSettings {
  var prepared = PreparedVideoSettings()
  if camera.keys.contains("deviceId") {
    prepared.changed = true
    if camera["deviceId"] is NSNull {
      prepared.update.deviceID = .fromDefaults
    } else if let id = camera["deviceId"] as? String {
      prepared.update.deviceID = .set(id)
    }
  }
  if let width = camera["width"] as? NSNumber {
    prepared.changed = true
    prepared.update.width = .set(width.uint32Value)
  }
  if let height = camera["height"] as? NSNumber {
    prepared.changed = true
    prepared.update.height = .set(height.uint32Value)
  }
  if let frameRate = camera["frameRate"] as? NSNumber {
    prepared.changed = true
    prepared.update.frameRate = .set(frameRate.doubleValue)
  }
  if let facing = camera["facingMode"] as? String, let mode = MediaTrackFacingMode(rawValue: facing) {
    prepared.changed = true
    prepared.update.facingMode = .set(mode)
  }
  if let torch = camera["torch"] as? Bool {
    prepared.changed = true
    prepared.update.torch = .set(torch)
  }
  if let zoom = camera["zoom"] as? NSNumber {
    prepared.changed = true
    prepared.update.zoom = .set(zoom.doubleValue)
  }
  return prepared
}

private func audioPublishingUpdate(_ json: [String: Any]) -> Result<MicrophonePublishingSettingsUpdate, String> {
  var update = MicrophonePublishingSettingsUpdate()
  if let enabled = json["isPublishing"] as? Bool {
    update.isPublishing = .set(enabled)
  }
  if let send = json["sendSettings"] as? [String: Any] {
    switch audioSendUpdate(send) {
    case .success(let settings): update.sendSettings = .set(settings)
    case .failure(let message): return .failure(message)
    }
  }
  return .success(update)
}

private func customAudioPublishingUpdate(_ json: [String: Any]) -> Result<CustomAudioPublishingSettingsUpdate, String> {
  var update = CustomAudioPublishingSettingsUpdate()
  if let enabled = json["isPublishing"] as? Bool {
    update.isPublishing = .set(enabled)
  }
  if let send = json["sendSettings"] as? [String: Any] {
    switch audioSendUpdate(send) {
    case .success(let settings): update.sendSettings = .set(settings)
    case .failure(let message): return .failure(message)
    }
  }
  return .success(update)
}

private func audioSendUpdate(_ json: [String: Any]) -> Result<AudioSendSettingsUpdate, String> {
  if let quality = json["quality"] as? String {
    guard let preset = AudioSendQuality(rawValue: quality) else {
      return .failure(wireError(code: "daily", message: "Unknown audio quality \(quality)"))
    }
    return .success(.quality(preset))
  }
  var config = AudioSendSettingsConfigUpdate()
  if let channel = json["channelConfig"] as? String {
    guard let value = AudioSendSettingsChannelConfig(rawValue: channel) else {
      return .failure(wireError(code: "daily", message: "Unknown audio channel \(channel)"))
    }
    config.channelConfig = .set(value)
  }
  if json.keys.contains("bitrate") {
    if json["bitrate"] is NSNull {
      config.bitrate = .fromDefaults
    } else if let bits = json["bitrate"] as? NSNumber {
      config.bitrate = .set(bits.uint32Value)
    }
  }
  return .success(.config(config))
}

private func encodingsUpdate(_ json: [String: Any]) -> Result<VideoEncodingSettingsUpdate, String> {
  if let mode = json["mode"] as? String {
    guard mode == "adaptiveHEVC" else {
      return .failure(wireError(code: "unsupportedEncoding", message: "Unknown encodings mode \(mode)"))
    }
    return .success(.mode(.adaptiveHEVC))
  }
  let order = ["low", "medium", "high"]
  let present = order.filter { json[$0] != nil }
  let allowed = [["low"], ["low", "medium"], ["low", "medium", "high"]]
  guard allowed.contains(present) else {
    return .failure(wireError(
      code: "unsupportedEncoding",
      message: "An encodings ladder is low, low and medium, or low, medium, and high"
    ))
  }
  var ladder = VideoEncodingSettingsByQualityUpdate()
  switch encodingLayer(json["low"]) {
  case .success(let layer): ladder.low = .set(layer)
  case .failure(let message): return .failure(message)
  }
  if json["medium"] != nil {
    switch encodingLayer(json["medium"]) {
    case .success(let layer): ladder.medium = .set(layer)
    case .failure(let message): return .failure(message)
    }
  }
  if json["high"] != nil {
    switch encodingLayer(json["high"]) {
    case .success(let layer): ladder.high = .set(layer)
    case .failure(let message): return .failure(message)
    }
  }
  return .success(.config(ladder))
}

private func encodingLayer(_ value: Any?) -> Result<VideoEncodingSettingsConfigUpdate, String> {
  guard let json = value as? [String: Any],
        let bitrate = json["maxBitrate"] as? NSNumber,
        let framerate = json["maxFramerate"] as? NSNumber,
        let scale = json["scaleResolutionDownBy"] as? NSNumber else {
    return .failure(wireError(
      code: "unsupportedEncoding",
      message: "An encoding layer needs maxBitrate, maxFramerate, and scaleResolutionDownBy"
    ))
  }
  return .success(VideoEncodingSettingsConfigUpdate(
    maxBitrate: .set(bitrate.uint32Value),
    maxFramerate: .set(framerate.doubleValue),
    scaleResolutionDownBy: .set(scale.doubleValue)
  ))
}

private func mediaSubscriptionUpdate(_ json: [String: Any]) -> Result<MediaSubscriptionSettingsUpdate, String> {
  var update = MediaSubscriptionSettingsUpdate()
  if let camera = json["camera"] {
    switch videoSubscriptionUpdate(camera) {
    case .success(let value): update.camera = .set(value)
    case .failure(let message): return .failure(message)
    }
  }
  if let microphone = json["microphone"] {
    switch audioSubscriptionUpdate(microphone) {
    case .success(let value): update.microphone = .set(value)
    case .failure(let message): return .failure(message)
    }
  }
  if let screenVideo = json["screenVideo"] {
    switch videoSubscriptionUpdate(screenVideo) {
    case .success(let value): update.screenVideo = .set(value)
    case .failure(let message): return .failure(message)
    }
  }
  if let screenAudio = json["screenAudio"] {
    switch audioSubscriptionUpdate(screenAudio) {
    case .success(let value): update.screenAudio = .set(value)
    case .failure(let message): return .failure(message)
    }
  }
  if let custom = json["customVideo"] as? [String: Any] {
    for (name, value) in custom {
      switch videoSubscriptionUpdate(value) {
      case .success(let track): update.customVideo[name] = .set(track)
      case .failure(let message): return .failure(message)
      }
    }
  }
  if let custom = json["customAudio"] as? [String: Any] {
    for (name, value) in custom {
      switch audioSubscriptionUpdate(value) {
      case .success(let track): update.customAudio[name] = .set(track)
      case .failure(let message): return .failure(message)
      }
    }
  }
  return .success(update)
}

private func videoSubscriptionUpdate(_ value: Any) -> Result<CameraSubscriptionSettingsUpdate, String> {
  if let name = value as? String {
    guard let state = SubscriptionState(rawValue: name) else {
      return .failure(wireError(code: "daily", message: "Unknown subscription state \(name)"))
    }
    return .success(CameraSubscriptionSettingsUpdate(subscriptionState: .set(state)))
  }
  guard let json = value as? [String: Any] else {
    return .failure(wireError(code: "daily", message: "A video subscription must be a state or an object"))
  }
  var update = CameraSubscriptionSettingsUpdate()
  if let name = json["subscriptionState"] as? String {
    guard let state = SubscriptionState(rawValue: name) else {
      return .failure(wireError(code: "daily", message: "Unknown subscription state \(name)"))
    }
    update.subscriptionState = .set(state)
  }
  if let receive = json["receiveSettings"] as? [String: Any] {
    if receive["maxQuality"] is NSNull {
      update.receiveSettings = .set(VideoReceiveSettingsUpdate(maxQuality: .fromDefaults))
    } else if let name = receive["maxQuality"] as? String, let quality = VideoReceiveSettingsMaxQuality(rawValue: name) {
      update.receiveSettings = .set(VideoReceiveSettingsUpdate(maxQuality: .set(quality)))
    } else if receive["maxQuality"] != nil {
      return .failure(wireError(code: "daily", message: "maxQuality is low, medium, or high"))
    }
  }
  return .success(update)
}

private func audioSubscriptionUpdate(_ value: Any) -> Result<MicrophoneSubscriptionSettingsUpdate, String> {
  guard let name = value as? String, let state = SubscriptionState(rawValue: name) else {
    return .failure(wireError(code: "daily", message: "An audio subscription state must be subscribed, staged, or unsubscribed"))
  }
  return .success(MicrophoneSubscriptionSettingsUpdate(subscriptionState: .set(state)))
}

private func subscriptionUpdatesById(_ json: [String: Any]?) -> Result<SubscriptionSettingsUpdatesByID?, String> {
  guard let json else { return .success(nil) }
  var updates = SubscriptionSettingsUpdatesByID()
  for (rawId, value) in json {
    guard let id = ParticipantID(uuidString: rawId), let body = value as? [String: Any] else {
      return .failure(wireError(code: "daily", message: "A participant subscription needs an id"))
    }
    switch subscriptionSettingsUpdate(body) {
    case .failure(let message): return .failure(message)
    case .success(let update): updates[id] = .set(update)
    }
  }
  return .success(updates)
}

private func subscriptionUpdatesByProfile(_ json: [String: Any]?) -> Result<SubscriptionSettingsUpdatesByProfile?, String> {
  guard let json else { return .success(nil) }
  var updates = SubscriptionSettingsUpdatesByProfile()
  for (name, value) in json {
    guard let profile = subscriptionProfile(name), let body = value as? [String: Any] else {
      return .failure(wireError(code: "daily", message: "Unknown subscription profile \(name)"))
    }
    switch subscriptionSettingsUpdate(body) {
    case .failure(let message): return .failure(message)
    case .success(let update): updates[profile] = .set(update)
    }
  }
  return .success(updates)
}

private func profileSettingsUpdates(_ json: [String: Any]?) -> Result<SubscriptionProfileSettingsUpdatesByProfile, String> {
  guard let json else {
    return .failure(wireError(code: "daily", message: "updateSubscriptionProfiles requires profiles"))
  }
  var updates = SubscriptionProfileSettingsUpdatesByProfile()
  for (name, value) in json {
    guard let profile = subscriptionProfile(name), let body = value as? [String: Any] else {
      return .failure(wireError(code: "daily", message: "Unknown subscription profile \(name)"))
    }
    switch mediaSubscriptionUpdate(body) {
    case .failure(let message): return .failure(message)
    case .success(let media): updates[profile] = .set(media)
    }
  }
  return .success(updates)
}

private func subscriptionSettingsUpdate(_ json: [String: Any]) -> Result<SubscriptionSettingsUpdate, String> {
  var update = SubscriptionSettingsUpdate()
  if json.keys.contains("profile") {
    if json["profile"] is NSNull {
      update.profile = .fromDefaults
    } else if let name = json["profile"] as? String, let profile = subscriptionProfile(name) {
      update.profile = .set(profile)
    } else {
      return .failure(wireError(code: "daily", message: "Unknown subscription profile"))
    }
  }
  if let media = json["media"] as? [String: Any] {
    switch mediaSubscriptionUpdate(media) {
    case .failure(let message): return .failure(message)
    case .success(let value): update.media = .set(value)
    }
  }
  return .success(update)
}

private func subscriptionProfile(_ name: String) -> SubscriptionProfile? {
  guard let data = "\"\(name)\"".data(using: .utf8) else { return nil }
  return try? JSONDecoder().decode(SubscriptionProfile.self, from: data)
}

private func canReceiveUpdate(_ json: [String: Any]) -> CanReceivePermissionUpdate? {
  CanReceivePermissionUpdate(
    base: (json["base"] as? [String: Any]).flatMap { canReceiveFull($0) },
    byUserId: partialReceiveMap(json["byUserId"] as? [String: Any]),
    byParticipantId: partialReceiveMap(json["byParticipantId"] as? [String: Any])
  )
}

private func canReceiveFull(_ json: [String: Any]) -> CanReceiveMediaPermissionFull? {
  guard let camera = json["camera"] as? Bool,
        let microphone = json["microphone"] as? Bool,
        let screenVideo = json["screenVideo"] as? Bool,
        let screenAudio = json["screenAudio"] as? Bool else { return nil }
  return CanReceiveMediaPermissionFull(
    camera: camera,
    microphone: microphone,
    screenVideo: screenVideo,
    screenAudio: screenAudio,
    customVideo: boolMap(json["customVideo"]),
    customAudio: boolMap(json["customAudio"])
  )
}

private func partialReceiveMap(_ json: [String: Any]?) -> [String: CanReceiveMediaPermissionPartial]? {
  guard let json else { return nil }
  var mapped: [String: CanReceiveMediaPermissionPartial] = [:]
  for (key, value) in json {
    guard let body = value as? [String: Any] else { continue }
    mapped[key] = canReceivePartial(body)
  }
  return mapped
}

private func canReceivePartial(_ json: [String: Any]) -> CanReceiveMediaPermissionPartial {
  CanReceiveMediaPermissionPartial(
    camera: json["camera"] as? Bool,
    microphone: json["microphone"] as? Bool,
    screenVideo: json["screenVideo"] as? Bool,
    screenAudio: json["screenAudio"] as? Bool,
    customVideo: json["customVideo"] == nil ? nil : boolMap(json["customVideo"]),
    customAudio: json["customAudio"] == nil ? nil : boolMap(json["customAudio"])
  )
}

private func boolMap(_ value: Any?) -> [String: Bool] {
  guard let object = value as? [String: Any] else { return [:] }
  var mapped: [String: Bool] = [:]
  for (key, item) in object {
    if let flag = item as? Bool {
      mapped[key] = flag
    }
  }
  return mapped
}

private func endpointing(_ value: Any?) -> TranscriptionEndpointingSetting? {
  if let enabled = value as? Bool {
    return .enabled(enabled)
  }
  if let object = value as? [String: Any], let period = object["silencePeriodMs"] as? NSNumber {
    return .enabledWithCustomSilencePeriodMs(period.intValue)
  }
  return nil
}

private func jsonValues(_ object: [String: Any]) -> [String: JSONValue] {
  var mapped: [String: JSONValue] = [:]
  for (key, value) in object {
    if let converted = jsonValueFromAny(value) {
      mapped[key] = converted
    }
  }
  return mapped
}

private func jsonValueFromAny(_ value: Any) -> JSONValue? {
  if value is NSNull { return .null }
  if let number = value as? NSNumber {
    if CFGetTypeID(number) == CFBooleanGetTypeID() {
      return .bool(number.boolValue)
    }
    return .number(number.decimalValue)
  }
  if let text = value as? String { return .string(text) }
  if let array = value as? [Any] { return .array(array.compactMap { jsonValueFromAny($0) }) }
  if let object = value as? [String: Any] { return .object(jsonValues(object)) }
  return nil
}

private func streamingSettingsResult(_ json: [String: Any]?) -> Result<StreamingSettings?, String> {
  guard let json else { return .success(nil) }
  let video = (json["video"] as? [String: Any]).map { videoJson in
    VideoStreamingSettings(
      width: (videoJson["width"] as? NSNumber)?.intValue,
      height: (videoJson["height"] as? NSNumber)?.intValue,
      fps: (videoJson["fps"] as? NSNumber)?.doubleValue,
      bitrate: (videoJson["bitrate"] as? NSNumber)?.intValue,
      backgroundColor: videoJson["backgroundColor"] as? String
    )
  }
  switch streamingLayout(json["layout"] as? [String: Any]) {
  case .failure(let message): return .failure(message)
  case .success(let layout): return .success(StreamingSettings(video: video, layout: layout))
  }
}

private func streamingLayout(_ json: [String: Any]?) -> Result<StreamingLayout?, String> {
  guard let json else { return .success(nil) }
  guard let preset = json["preset"] as? String else {
    return .failure(wireError(code: "daily", message: "A streaming layout needs a preset"))
  }
  switch preset {
  case "default":
    return .success(.default(DefaultStreamingLayout(maxCamStreams: (json["maxCamStreams"] as? NSNumber)?.intValue)))
  case "audioOnly":
    return .success(.audioOnly)
  case "rawTracksAudioOnly":
    return .success(.rawTracksAudioOnly)
  case "activeParticipant":
    return .success(.activeParticipant)
  case "singleParticipant":
    guard let session = json["sessionId"] as? String, let id = ParticipantID(uuidString: session) else {
      return .failure(wireError(code: "daily", message: "singleParticipant needs a sessionId"))
    }
    return .success(.singleParticipant(SingleParticipantStreamingLayout(sessionID: id)))
  case "portrait":
    guard let name = json["variant"] as? String, let variant = PortraitStreamingLayoutVariant(rawValue: name) else {
      return .failure(wireError(code: "daily", message: "portrait variant is vertical or inset"))
    }
    return .success(.portrait(PortraitStreamingLayout(
      variant: variant,
      maxCamStreams: (json["maxCamStreams"] as? NSNumber)?.intValue
    )))
  case "custom":
    guard let compositionId = json["compositionId"] as? String else {
      return .failure(wireError(code: "daily", message: "A custom layout needs a compositionId"))
    }
    var params: [CustomStreamingCompositionParamID: CustomStreamingCompositionParam] = [:]
    if let raw = json["compositionParams"] as? [String: Any] {
      for (key, value) in raw {
        guard let param = compositionParam(value) else {
          return .failure(wireError(code: "daily", message: "Composition param \(key) must be a boolean, number, or string"))
        }
        params[CustomStreamingCompositionParamID(stringValue: key)] = param
      }
    }
    var assets: KeyedSettings<CustomStreamingSessionAssetID, URL>?
    if let raw = json["sessionAssets"] as? [String: String] {
      var mapped: [CustomStreamingSessionAssetID: URL] = [:]
      for (key, value) in raw {
        if let url = URL(string: value) {
          mapped[CustomStreamingSessionAssetID(stringValue: key)] = url
        }
      }
      assets = KeyedSettings(mapped)
    }
    return .success(.custom(CustomStreamingLayout(
      compositionID: StreamCompositionID(stringValue: compositionId),
      compositionParams: KeyedSettings(params),
      sessionAssets: assets
    )))
  default:
    return .failure(wireError(code: "daily", message: "Unknown streaming layout \(preset)"))
  }
}

private func compositionParam(_ value: Any) -> CustomStreamingCompositionParam? {
  if let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() {
    return .boolean(number.boolValue)
  }
  if let text = value as? String { return .string(text) }
  if let number = value as? NSNumber {
    let double = number.doubleValue
    if double.rounded() == double && abs(double) < Double(Int.max) {
      return .integer(number.intValue)
    }
    return .float(double)
  }
  return nil
}
