import Foundation

final class RecordingService: NSObject, MaekNoteRecordingXPCProtocol {
  private var recorder: Recorder?

  func microphonePermission(
    action: String,
    eventLogPath: String?,
    withReply reply: @escaping (Int32) -> Void
  ) {
    eventLogURL = eventLogPath.map { URL(fileURLWithPath: $0) }
    if let eventLogURL {
      FileManager.default.createFile(atPath: eventLogURL.path, contents: nil)
    }

    do {
      switch action {
      case "status":
        emitMicrophonePermissionStatus()
      case "request":
        try ensureMicrophonePermission()
        emitMicrophonePermissionStatus()
      default:
        throw RecorderError.missingArgument("--microphone-permission status|request")
      }
      reply(0)
    } catch {
      emitError(error)
      reply(1)
    }
  }

  func runRecording(arguments: [String: String], withReply reply: @escaping (Int32) -> Void) {
    do {
      let args = try recordingArguments(from: arguments)
      eventLogURL = args.eventLog
      if let eventLog = args.eventLog {
        FileManager.default.createFile(atPath: eventLog.path, contents: nil)
      }

      let nextRecorder = Recorder(args: args, exitsOnCompletion: false) { code in
        reply(code)
      }
      recorder = nextRecorder
      try nextRecorder.start()
      startStandardInputCommandReader(for: nextRecorder)
      if let commandFile = args.commandFile {
        startCommandFileReader(commandFile: commandFile, recorder: nextRecorder)
      }
    } catch {
      emitError(error)
      reply(1)
    }
  }
}

final class RecordingServiceDelegate: NSObject, NSXPCListenerDelegate {
  func listener(
    _ listener: NSXPCListener,
    shouldAcceptNewConnection connection: NSXPCConnection
  ) -> Bool {
    connection.exportedInterface = NSXPCInterface(with: MaekNoteRecordingXPCProtocol.self)
    connection.exportedObject = RecordingService()
    connection.resume()
    return true
  }
}

func recordingArguments(from values: [String: String]) throws -> Arguments {
  guard let folder = values["recordFolder"] else {
    throw RecorderError.missingArgument("--record-folder")
  }
  guard let sourceValue = values["source"] else {
    throw RecorderError.missingArgument("--source")
  }
  guard let source = RecorderSource(rawValue: sourceValue) else {
    throw RecorderError.invalidSource(sourceValue)
  }

  return Arguments(
    recordFolder: URL(fileURLWithPath: folder),
    source: source,
    format: values["format"] ?? "m4a",
    eventLog: values["eventLog"].map { URL(fileURLWithPath: $0) },
    commandFile: values["commandFile"].map { URL(fileURLWithPath: $0) }
  )
}

func startStandardInputCommandReader(for recorder: Recorder) {
  DispatchQueue.global(qos: .userInitiated).async {
    while let line = readLine() {
      guard let data = line.data(using: .utf8),
            let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let type = json["type"] as? String
      else { continue }

      applyRecorderCommand(type, recorder: recorder)
    }
  }
}

func startCommandFileReader(commandFile: URL, recorder: Recorder) {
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

          applyRecorderCommand(type, recorder: recorder)
        }
      } catch {
        try? handle.close()
      }
    }
  }
}

func applyRecorderCommand(_ type: String, recorder: Recorder) {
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

func emitError(_ error: Error) {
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
}

@main
struct RecordingServiceMain {
  static func main() {
    let delegate = RecordingServiceDelegate()
    let listener = NSXPCListener.service()
    listener.delegate = delegate
    listener.resume()
  }
}
