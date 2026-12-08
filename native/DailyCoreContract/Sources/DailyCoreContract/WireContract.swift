import Foundation

func normalizeParticipantId(_ raw: String) -> String {
  raw.lowercased()
}

func normalizeLeaveReason(_ raw: String) -> String {
  let compact = raw.lowercased().replacingOccurrences(of: "_", with: "").replacingOccurrences(of: "-", with: "")
  switch compact {
  case "left", "leftcall":
    return "left"
  case "hidden":
    return "hidden"
  case "ejected", "kicked":
    return "ejected"
  default:
    return "unknown"
  }
}

func wireError(code: String, message: String) -> String {
  let body: [String: String] = ["code": code, "message": message]
  guard let data = try? JSONSerialization.data(withJSONObject: body),
        let text = String(data: data, encoding: .utf8) else {
    return "{\"code\":\"\(code)\",\"message\":\"\"}"
  }
  return text
}

func jsonString(_ object: [String: Any]) -> String {
  guard JSONSerialization.isValidJSONObject(object),
        let data = try? JSONSerialization.data(withJSONObject: object),
        let text = String(data: data, encoding: .utf8) else {
    return "{}"
  }
  return text
}

func subscriptionMediaMap(camera: String, microphone: String, screenVideo: String, screenAudio: String) -> [String: String] {
  [
    "camera": camera,
    "microphone": microphone,
    "screenVideo": screenVideo,
    "screenAudio": screenAudio,
  ]
}

func meetingServiceTypeNames(camera: Bool, microphone: Bool) -> [String] {
  var types: [String] = []
  if camera {
    types.append("camera")
  }
  if microphone {
    types.append("microphone")
  }
  return types
}
