import Foundation

@objc(MaekNoteRecordingXPCProtocol)
protocol MaekNoteRecordingXPCProtocol {
  func microphonePermission(
    action: String,
    eventLogPath: String?,
    withReply reply: @escaping (Int32) -> Void
  )

  func runRecording(
    arguments: [String: String],
    withReply reply: @escaping (Int32) -> Void
  )
}
