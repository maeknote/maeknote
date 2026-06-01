import Foundation

do {
  let command = try parseArguments()
  let commandEventLog: URL?
  switch command {
  case .record(let args):
    commandEventLog = args.eventLog
  case .microphonePermission(_, let eventLog):
    commandEventLog = eventLog
  }
  eventLogURL = commandEventLog
  if let eventLog = commandEventLog {
    FileManager.default.createFile(atPath: eventLog.path, contents: nil)
  }

  if case .microphonePermission(let action, _) = command {
    switch action {
    case "status":
      emitMicrophonePermissionStatus()
    case "request":
      try ensureMicrophonePermission()
      emitMicrophonePermissionStatus()
    default:
      throw RecorderError.missingArgument("--microphone-permission status|request")
    }
    exit(0)
  }

  guard case .record(let args) = command else {
    throw RecorderError.missingArgument("--record-folder")
  }

  let recorder = try Recorder(args: args)
  try recorder.start()

  DispatchQueue.global(qos: .userInitiated).async {
    while let line = readLine() {
      guard let data = line.data(using: .utf8),
            let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let type = json["type"] as? String
      else { continue }

      switch type {
      case "pause":
        recorder.pause()
      case "resume":
        recorder.resume()
      case "stop":
        recorder.stop()
      case "cancel":
        recorder.cancel()
      default:
        break
      }
    }
  }

  if let commandFile = args.commandFile {
    DispatchQueue.global(qos: .userInitiated).async {
      var offset: UInt64 = 0
      while true {
        usleep(100_000)
        guard let handle = try? FileHandle(forReadingFrom: commandFile) else { continue }
        do {
          try handle.seek(toOffset: offset)
          let data = try handle.readToEnd() ?? Data()
          offset += UInt64(data.count)
          try handle.close()
          guard !data.isEmpty, let text = String(data: data, encoding: .utf8) else { continue }
          for line in text.split(whereSeparator: \.isNewline) {
            guard let commandData = String(line).data(using: .utf8),
                  let json = try? JSONSerialization.jsonObject(with: commandData) as? [String: Any],
                  let type = json["type"] as? String
            else { continue }

            switch type {
            case "pause":
              recorder.pause()
            case "resume":
              recorder.resume()
            case "stop":
              recorder.stop()
            case "cancel":
              recorder.cancel()
            default:
              break
            }
          }
        } catch {
          try? handle.close()
        }
      }
    }
  }

  RunLoop.main.run()
} catch {
  let code: String
  if case RecorderError.permissionDenied = error {
    code = "permission_denied"
  } else {
    code = "startup_failed"
  }
  emit([
    "type": "error",
    "code": code,
    "message": error.localizedDescription
  ])
  exit(1)
}
