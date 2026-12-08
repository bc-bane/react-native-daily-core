import Foundation

struct TrackPublishing: Equatable {
  var camera: Bool
  var microphone: Bool
}

struct HoldLatch: Equatable {
  var holding = false
  var paused: TrackPublishing?
}

struct HoldStep: Equatable {
  var latch: HoldLatch
  var publish: TrackPublishing?
}

func pauseForHold(_ latch: HoldLatch, current: TrackPublishing) -> HoldStep {
  let saved = latch.holding ? latch : HoldLatch(holding: true, paused: current)
  return HoldStep(latch: saved, publish: TrackPublishing(camera: false, microphone: false))
}

func resumeFromHold(_ latch: HoldLatch, current: TrackPublishing) -> HoldStep {
  guard latch.holding else {
    return HoldStep(latch: latch, publish: nil)
  }
  return HoldStep(latch: HoldLatch(), publish: latch.paused ?? current)
}

let screenShareHardTimeoutSeconds = 90.0
let screenShareReturnGraceSeconds = 8.0

struct ScreenShareWatch: Equatable {
  var awaiting = false
  var pickerDidResign = false
  var broadcastLive = false
  var token = 0
}

enum ScreenShareSignal: Equatable {
  case present
  case willResignActive
  case didBecomeActive
  case broadcastStarted
  case broadcastEnded
  case settled
  case watchFired(token: Int)
}

enum ScreenShareCommand: Equatable {
  case schedule(delaySeconds: Double, token: Int)
  case failCanceled(code: String, message: String)
}

struct ScreenShareStep: Equatable {
  var watch: ScreenShareWatch
  var command: ScreenShareCommand?
}

func stepScreenShare(_ watch: ScreenShareWatch, _ signal: ScreenShareSignal) -> ScreenShareStep {
  switch signal {
  case .present:
    var next = watch
    next.awaiting = true
    next.pickerDidResign = false
    return ScreenShareStep(
      watch: next,
      command: .schedule(delaySeconds: screenShareHardTimeoutSeconds, token: next.token)
    )
  case .willResignActive:
    guard watch.awaiting else {
      return ScreenShareStep(watch: watch, command: nil)
    }
    var next = watch
    next.pickerDidResign = true
    return ScreenShareStep(watch: next, command: nil)
  case .didBecomeActive:
    guard watch.awaiting, watch.pickerDidResign else {
      return ScreenShareStep(watch: watch, command: nil)
    }
    return ScreenShareStep(
      watch: watch,
      command: .schedule(delaySeconds: screenShareReturnGraceSeconds, token: watch.token)
    )
  case .broadcastStarted:
    var next = watch
    next.broadcastLive = true
    next.awaiting = false
    return ScreenShareStep(watch: next, command: nil)
  case .broadcastEnded:
    var next = watch
    next.broadcastLive = false
    return ScreenShareStep(watch: next, command: nil)
  case .settled:
    var next = watch
    next.token += 1
    next.awaiting = false
    next.pickerDidResign = false
    return ScreenShareStep(watch: next, command: nil)
  case .watchFired(let token):
    guard watch.token == token, watch.awaiting, !watch.broadcastLive else {
      return ScreenShareStep(watch: watch, command: nil)
    }
    return ScreenShareStep(
      watch: watch,
      command: .failCanceled(code: "screenShareCanceled", message: "Screen share was canceled")
    )
  }
}

func shouldPushCallKitMute(hasActiveCall: Bool, applyingMute: Bool) -> Bool {
  hasActiveCall && !applyingMute
}

func shouldLeaveOnDestroy(callState: String) -> Bool {
  switch callState {
  case "joining", "joined", "leaving":
    return true
  default:
    return false
  }
}

func parsableRoomURL(_ raw: String?) -> String? {
  guard let raw, URL(string: raw) != nil else {
    return nil
  }
  return raw
}

func systemJoinPayload(url: String, token: String?) -> String {
  var body: [String: Any] = ["url": url]
  if let token {
    body["token"] = token
  }
  return jsonString(body)
}

func connectionStatusText(connection: String, event: String) -> String {
  "\(connection):\(event)"
}

func enumCaseName(_ described: String) -> String {
  described.split(separator: ".").last.map(String.init) ?? described
}

func withCommandSnapshotFields(
  _ body: [String: Any],
  subscriptions: Any,
  subscriptionProfiles: Any
) -> [String: Any] {
  var next = body
  next["subscriptions"] = subscriptions
  next["subscriptionProfiles"] = subscriptionProfiles
  next.removeValue(forKey: "localAudioLevel")
  next.removeValue(forKey: "remoteParticipantsAudioLevel")
  return next
}
