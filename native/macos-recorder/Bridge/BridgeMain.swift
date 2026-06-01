import Foundation

let serviceName = "com.maeknote.app.recording-service"

func parseBridgeArguments() -> [String: String] {
  let raw = CommandLine.arguments.dropFirst()
  var values: [String: String] = [:]
  var iterator = raw.makeIterator()
  while let key = iterator.next() {
    guard key.hasPrefix("--"), let value = iterator.next() else { continue }
    values[key] = value
  }
  return values
}

final class CompletionState {
  private let lock = NSLock()
  private var completed = false

  func markCompleted() {
    lock.lock()
    completed = true
    lock.unlock()
  }

  func isCompleted() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return completed
  }
}

func remoteRecorder(completionState: CompletionState) -> (NSXPCConnection, MaekNoteRecordingXPCProtocol) {
  let connection = NSXPCConnection(serviceName: serviceName)
  connection.remoteObjectInterface = NSXPCInterface(with: MaekNoteRecordingXPCProtocol.self)
  connection.resume()
  let proxy = connection.remoteObjectProxyWithErrorHandler { error in
    if completionState.isCompleted() {
      return
    }
    fputs("Maek Note recording service failed: \(error.localizedDescription)\n", stderr)
    exit(1)
  } as! MaekNoteRecordingXPCProtocol
  return (connection, proxy)
}

@main
struct RecordingBridgeMain {
  static func main() {
    let values = parseBridgeArguments()
    let completionState = CompletionState()
    let (connection, recorder) = remoteRecorder(completionState: completionState)
    let semaphore = DispatchSemaphore(value: 0)
    var exitCode: Int32 = 0

    if let action = values["--microphone-permission"] {
      recorder.microphonePermission(action: action, eventLogPath: values["--event-log"]) { code in
        exitCode = code
        completionState.markCompleted()
        semaphore.signal()
      }
    } else {
      recorder.runRecording(
        arguments: [
          "recordFolder": values["--record-folder"] ?? "",
          "source": values["--source"] ?? "",
          "format": values["--format"] ?? "m4a",
          "eventLog": values["--event-log"] ?? "",
          "commandFile": values["--command-file"] ?? ""
        ].filter { !$0.value.isEmpty }
      ) { code in
        exitCode = code
        completionState.markCompleted()
        semaphore.signal()
      }
    }

    semaphore.wait()
    connection.invalidate()
    exit(exitCode)
  }
}
