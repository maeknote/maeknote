import Foundation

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

func handleCommandLine(_ line: String, recorder: Recorder) {
  guard let data = line.data(using: .utf8),
        let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
        let type = json["type"] as? String
  else { return }
  applyRecorderCommand(type, recorder: recorder)
}

/// Available when the recorder is spawned directly with a pipe. Launching
/// through LaunchServices gives the process no usable stdin, which is why the
/// command file below is the primary control channel.
func startStandardInputCommandReader(for recorder: Recorder) {
  DispatchQueue.global(qos: .userInitiated).async {
    while let line = readLine() {
      handleCommandLine(line, recorder: recorder)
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
          handleCommandLine(String(line), recorder: recorder)
        }
      } catch {
        try? handle.close()
      }
    }
  }
}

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
    default:
      throw RecorderError.missingArgument("--microphone-permission status|request")
    }
    exit(0)
  }

  guard case .record(let args) = command else {
    throw RecorderError.missingArgument("--record-folder")
  }

  let recorder = Recorder(args: args)
  try recorder.start()

  startStandardInputCommandReader(for: recorder)
  if let commandFile = args.commandFile {
    startCommandFileReader(commandFile: commandFile, recorder: recorder)
  }

  RunLoop.main.run()
} catch {
  let code: String
  switch error {
  case RecorderError.permissionDenied:
    code = "permission_denied"
  case RecorderError.systemAudioUnavailable:
    code = "system_audio_unavailable"
  default:
    code = "startup_failed"
  }
  emit([
    "type": "error",
    "code": code,
    "message": error.localizedDescription
  ])
  exit(1)
}
