import AVFoundation
import CoreAudio
import Foundation

enum RecorderError: Error {
  case missingArgument(String)
  case invalidSource(String)
  case permissionDenied(String)
}

extension RecorderError: LocalizedError {
  var errorDescription: String? {
    switch self {
    case .missingArgument(let argument):
      return "Missing required argument: \(argument)"
    case .invalidSource(let source):
      return "Unsupported recording source: \(source)"
    case .permissionDenied(let message):
      return message
    }
  }
}

enum RecorderSource: String {
  case microphone
  case system
  case microphoneSystem = "microphone-system"

  var needsMicrophone: Bool {
    self == .microphone || self == .microphoneSystem
  }

  var needsSystemAudio: Bool {
    self == .system || self == .microphoneSystem
  }
}

struct Arguments {
  let recordFolder: URL
  let source: RecorderSource
  let format: String
  let eventLog: URL?
  let commandFile: URL?
}

enum Command {
  case record(Arguments)
  case microphonePermission(action: String, eventLog: URL?)
}

var eventLogURL: URL?

final class AtomicFlag {
  private let lock = NSLock()
  private var value: Bool

  init(_ value: Bool) {
    self.value = value
  }

  func get() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return value
  }

  func set(_ next: Bool) {
    lock.lock()
    value = next
    lock.unlock()
  }
}

final class Recorder {
  private let args: Arguments
  private let engine = AVAudioEngine()
  private let writeQueue = DispatchQueue(label: "com.maeknote.recorder.write")
  private let stateQueue = DispatchQueue(label: "com.maeknote.recorder.state")
  private let audioPath: URL
  private let outputFormat = AVAudioFormat(
    commonFormat: .pcmFormatFloat32,
    sampleRate: 48_000,
    channels: 2,
    interleaved: false
  )!
  private var file: AVAudioFile?
  private var startedAt = DispatchTime.now()
  private var pauseStartedAt: DispatchTime?
  private var pausedDurationNs: UInt64 = 0
  private var silenceTimer: DispatchSourceTimer?
  private var levelTimer: DispatchSourceTimer?
  private var systemTap: SystemTapRecorder?
  private var micLevel: Double = 0
  private var systemLevel: Double = 0
  private let isPaused = AtomicFlag(false)
  private let isStopped = AtomicFlag(false)

  init(args: Arguments) {
    self.args = args
    self.audioPath = args.recordFolder.appendingPathComponent("audio.wav")
  }

  func start() throws {
    try FileManager.default.createDirectory(at: args.recordFolder, withIntermediateDirectories: true)
    emit([
      "type": "diagnostic",
      "stage": "startup",
      "source": args.source.rawValue,
      "recordFolder": args.recordFolder.path
    ])

    file = try AVAudioFile(
      forWriting: audioPath,
      settings: outputFormat.settings,
      commonFormat: outputFormat.commonFormat,
      interleaved: false
    )

    if args.source.needsMicrophone {
      try ensureMicrophonePermission()
      emit(["type": "diagnostic", "stage": "microphone_permission_granted"])
      let input = engine.inputNode
      let inputFormat = input.outputFormat(forBus: 0)
      emit([
        "type": "diagnostic",
        "stage": "microphone_input_format",
        "sampleRate": inputFormat.sampleRate,
        "channels": inputFormat.channelCount
      ])
      input.installTap(onBus: 0, bufferSize: 1024, format: inputFormat) { [weak self] buffer, _ in
        self?.writeMicrophoneBuffer(buffer)
      }
      try engine.start()
      emit(["type": "diagnostic", "stage": "microphone_engine_started"])
    }

    if args.source.needsSystemAudio {
      let tap = SystemTapRecorder { [weak self] buffer in
        self?.writeSystemBuffer(buffer)
      }
      try tap.start()
      systemTap = tap
    }

    startLevelTimer()
    startedAt = DispatchTime.now()
    emit(["type": "ready", "sampleRate": 48_000, "channels": 2])
  }

  func pause() {
    guard !isPaused.get(), !isStopped.get() else { return }
    isPaused.set(true)
    pauseStartedAt = DispatchTime.now()
  }

  func resume() {
    guard isPaused.get(), !isStopped.get() else { return }
    if let pauseStartedAt {
      pausedDurationNs += DispatchTime.now().uptimeNanoseconds - pauseStartedAt.uptimeNanoseconds
    }
    self.pauseStartedAt = nil
    isPaused.set(false)
  }

  func stop() {
    guard !isStopped.get() else { return }
    isStopped.set(true)
    silenceTimer?.cancel()
    levelTimer?.cancel()
    systemTap?.stop()
    engine.inputNode.removeTap(onBus: 0)
    engine.stop()
    writeQueue.sync {}
    file = nil

    emit([
      "type": "stopped",
      "audioPath": audioPath.path,
      "durationMs": elapsedMs(),
      "mimeType": "audio/wav"
    ])
    fflush(stdout)
    exit(0)
  }

  func cancel() {
    isStopped.set(true)
    silenceTimer?.cancel()
    levelTimer?.cancel()
    systemTap?.stop()
    engine.inputNode.removeTap(onBus: 0)
    engine.stop()
    try? FileManager.default.removeItem(at: audioPath)
    exit(0)
  }

  private func writeMicrophoneBuffer(_ buffer: AVAudioPCMBuffer) {
    guard !isPaused.get(), !isStopped.get() else { return }
    micLevel = rms(buffer)
    writeQueue.async { [weak self] in
      guard let self, let file = self.file else { return }
      do {
        try self.writeConvertedBuffer(buffer, to: file)
      } catch {
        emit([
          "type": "error",
          "code": "audio_write_failed",
          "message": error.localizedDescription
        ])
      }
    }
  }

  private func writeSystemBuffer(_ buffer: AVAudioPCMBuffer) {
    guard !isPaused.get(), !isStopped.get() else { return }
    systemLevel = rms(buffer)
    writeQueue.async { [weak self] in
      guard let self, let file = self.file else { return }
      do {
        try self.writeConvertedBuffer(buffer, to: file)
      } catch {
        emit([
          "type": "error",
          "code": "audio_write_failed",
          "message": error.localizedDescription
        ])
      }
    }
  }

  private func startSilenceWriter(format: AVAudioFormat) {
    let timer = DispatchSource.makeTimerSource(queue: writeQueue)
    timer.schedule(deadline: .now(), repeating: .milliseconds(100))
    timer.setEventHandler { [weak self] in
      guard let self, let file = self.file, !self.isPaused.get(), !self.isStopped.get() else {
        return
      }
      guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 4_800) else { return }
      buffer.frameLength = 4_800
      do {
        try file.write(from: buffer)
      } catch {
        emit([
          "type": "error",
          "code": "audio_write_failed",
          "message": error.localizedDescription
        ])
      }
    }
    silenceTimer = timer
    timer.resume()
  }

  private func writeConvertedBuffer(_ buffer: AVAudioPCMBuffer, to file: AVAudioFile) throws {
    if buffer.format == outputFormat {
      try file.write(from: buffer)
      return
    }

    guard let converter = AVAudioConverter(from: buffer.format, to: outputFormat) else {
      throw NSError(
        domain: "MaeknoteRecorder",
        code: -1,
        userInfo: [NSLocalizedDescriptionKey: "audio_converter_unavailable"]
      )
    }

    let ratio = outputFormat.sampleRate / buffer.format.sampleRate
    let capacity = AVAudioFrameCount(max(1, Int(Double(buffer.frameLength) * ratio) + 16))
    guard let converted = AVAudioPCMBuffer(pcmFormat: outputFormat, frameCapacity: capacity) else {
      throw NSError(
        domain: "MaeknoteRecorder",
        code: -1,
        userInfo: [NSLocalizedDescriptionKey: "audio_converter_buffer_failed"]
      )
    }

    var didProvideInput = false
    var conversionError: NSError?
    converter.convert(to: converted, error: &conversionError) { _, outStatus in
      if didProvideInput {
        outStatus.pointee = .noDataNow
        return nil
      }
      didProvideInput = true
      outStatus.pointee = .haveData
      return buffer
    }

    if let conversionError {
      throw conversionError
    }
    if converted.frameLength > 0 {
      try file.write(from: converted)
    }
  }

  private func startLevelTimer() {
    let timer = DispatchSource.makeTimerSource(queue: stateQueue)
    timer.schedule(deadline: .now(), repeating: .milliseconds(250))
    timer.setEventHandler { [weak self] in
      guard let self, !self.isStopped.get() else { return }
      emit([
        "type": "levels",
        "mic": self.args.source.needsMicrophone ? self.micLevel : 0,
        "system": self.args.source.needsSystemAudio ? self.systemLevel : 0
      ])
      emit(["type": "recording", "elapsedMs": self.elapsedMs()])
      if self.args.source.needsSystemAudio && self.elapsedMs() > 5_000 && self.systemLevel == 0 {
        emit([
          "type": "warning",
          "code": "system_silent",
          "message": "System audio is silent"
        ])
      }
    }
    levelTimer = timer
    timer.resume()
  }

  private func elapsedMs() -> Int {
    let now = DispatchTime.now().uptimeNanoseconds
    let pausedNow = isPaused.get() ? (now - (pauseStartedAt?.uptimeNanoseconds ?? now)) : 0
    let activeNs = now - startedAt.uptimeNanoseconds - pausedDurationNs - pausedNow
    return Int(activeNs / 1_000_000)
  }
}

final class SystemTapRecorder {
  private let queue = DispatchQueue(label: "com.maeknote.recorder.system-tap")
  private let onBuffer: (AVAudioPCMBuffer) -> Void
  private var tapID = AudioObjectID(kAudioObjectUnknown)
  private var aggregateDeviceID = AudioObjectID(kAudioObjectUnknown)
  private var ioProcID: AudioDeviceIOProcID?
  private var format: AVAudioFormat?

  init(onBuffer: @escaping (AVAudioPCMBuffer) -> Void) {
    self.onBuffer = onBuffer
  }

  func start() throws {
    guard #available(macOS 14.2, *) else {
      throw NSError(
        domain: "MaeknoteRecorder",
        code: -1,
        userInfo: [NSLocalizedDescriptionKey: "System audio recording requires macOS 14.4 or later"]
      )
    }

    let tapDescription = CATapDescription()
    let tapUUID = UUID()
    tapDescription.name = "Maek Note System Audio"
    tapDescription.setValue(tapUUID, forKey: "UUID")
    tapDescription.processes = []
    tapDescription.isPrivate = true
    tapDescription.isMixdown = true
    tapDescription.isMono = false
    tapDescription.isExclusive = true
    tapDescription.muteBehavior = .unmuted

    var tap = AudioObjectID(kAudioObjectUnknown)
    emit(["type": "diagnostic", "stage": "system_tap_create_begin"])
    try check(AudioHardwareCreateProcessTap(tapDescription, &tap), "system_audio_permission_denied")
    tapID = tap
    emit(["type": "diagnostic", "stage": "system_tap_created", "tapID": tapID])
    format = try readTapFormat(tapID: tapID)
    if let format {
      emit([
        "type": "diagnostic",
        "stage": "system_tap_format",
        "sampleRate": format.sampleRate,
        "channels": format.channelCount
      ])
    }

    let tapUID = tapUUID.uuidString
    let aggregateUID = "com.maeknote.recorder.aggregate.\(UUID().uuidString)"
    let tapList: [[String: Any]] = [
      [
        kAudioSubTapUIDKey: tapUID,
        kAudioSubTapDriftCompensationKey: true,
        kAudioSubTapDriftCompensationQualityKey: kAudioAggregateDriftCompensationHighQuality
      ]
    ]
    let aggregateDescription: [String: Any] = [
      kAudioAggregateDeviceNameKey: "Maek Note Recorder Aggregate",
      kAudioAggregateDeviceUIDKey: aggregateUID,
      kAudioAggregateDeviceIsPrivateKey: true,
      kAudioAggregateDeviceTapAutoStartKey: false,
      kAudioAggregateDeviceTapListKey: tapList
    ]

    var aggregate = AudioObjectID(kAudioObjectUnknown)
    emit(["type": "diagnostic", "stage": "system_aggregate_create_begin", "tapUID": tapUID])
    try check(
      AudioHardwareCreateAggregateDevice(aggregateDescription as CFDictionary, &aggregate),
      "system_audio_aggregate_failed"
    )
    aggregateDeviceID = aggregate
    emit(["type": "diagnostic", "stage": "system_aggregate_created", "deviceID": aggregateDeviceID])
    emit(["type": "diagnostic", "stage": "system_aggregate_tap_list_configured"])

    var nextIOProcID: AudioDeviceIOProcID?
    try check(
      AudioDeviceCreateIOProcIDWithBlock(&nextIOProcID, aggregateDeviceID, queue) {
        [weak self] _, inputData, _, _, _ in
        self?.handleInput(inputData)
      },
      "system_audio_ioproc_failed"
    )
    ioProcID = nextIOProcID
    try check(AudioDeviceStart(aggregateDeviceID, ioProcID), "system_audio_start_failed")
    emit(["type": "diagnostic", "stage": "system_audio_started"])
  }

  func stop() {
    if aggregateDeviceID != kAudioObjectUnknown {
      if let ioProcID {
        AudioDeviceStop(aggregateDeviceID, ioProcID)
        AudioDeviceDestroyIOProcID(aggregateDeviceID, ioProcID)
      }
      AudioHardwareDestroyAggregateDevice(aggregateDeviceID)
      aggregateDeviceID = AudioObjectID(kAudioObjectUnknown)
    }

    if tapID != kAudioObjectUnknown {
      if #available(macOS 14.2, *) {
        AudioHardwareDestroyProcessTap(tapID)
      }
      tapID = AudioObjectID(kAudioObjectUnknown)
    }
  }

  private func handleInput(_ inputData: UnsafePointer<AudioBufferList>) {
    guard let format else { return }
    let sourceBuffers = UnsafeMutableAudioBufferListPointer(
      UnsafeMutablePointer<AudioBufferList>(mutating: inputData)
    )
    guard let firstBuffer = sourceBuffers.first else { return }
    let bytesPerFrame = max(Int(format.streamDescription.pointee.mBytesPerFrame), 1)
    let frameLength = AVAudioFrameCount(Int(firstBuffer.mDataByteSize) / bytesPerFrame)
    guard frameLength > 0,
          let copy = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frameLength)
    else { return }
    copy.frameLength = frameLength

    let destinationBuffers = UnsafeMutableAudioBufferListPointer(copy.mutableAudioBufferList)
    for index in 0..<min(sourceBuffers.count, destinationBuffers.count) {
      guard let source = sourceBuffers[index].mData,
            let destination = destinationBuffers[index].mData
      else { continue }
      let byteCount = min(Int(sourceBuffers[index].mDataByteSize), Int(destinationBuffers[index].mDataByteSize))
      memcpy(destination, source, byteCount)
      destinationBuffers[index].mDataByteSize = UInt32(byteCount)
    }

    onBuffer(copy)
  }
}

func ensureMicrophonePermission() throws {
  let status = AVCaptureDevice.authorizationStatus(for: .audio)
  emit(["type": "diagnostic", "stage": "microphone_permission_status", "status": microphonePermissionStatusString(status)])
  if status == .authorized {
    return
  }
  if status == .denied || status == .restricted {
    throw RecorderError.permissionDenied("Microphone permission is denied for Maek Note Recorder")
  }

  let semaphore = DispatchSemaphore(value: 0)
  var granted = false
  AVCaptureDevice.requestAccess(for: .audio) { didGrant in
    granted = didGrant
    semaphore.signal()
  }
  semaphore.wait()
  if !granted {
    throw RecorderError.permissionDenied("Microphone permission is required for Maek Note Recorder")
  }
}

func emitMicrophonePermissionStatus() {
  let status = AVCaptureDevice.authorizationStatus(for: .audio)
  emit(["type": "diagnostic", "stage": "microphone_permission_status", "status": microphonePermissionStatusString(status)])
}

func microphonePermissionStatusString(_ status: AVAuthorizationStatus) -> String {
  switch status {
  case .authorized:
    return "authorized"
  case .notDetermined:
    return "notDetermined"
  case .denied:
    return "denied"
  case .restricted:
    return "restricted"
  @unknown default:
    return "unknown"
  }
}

func setAggregateTapList(deviceID: AudioObjectID, tapUID: String) throws {
  var tapList = [tapUID as CFString] as CFArray
  var address = AudioObjectPropertyAddress(
    mSelector: kAudioAggregateDevicePropertyTapList,
    mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain
  )
  var size = UInt32(MemoryLayout<CFArray>.size)
  try check(
    AudioObjectSetPropertyData(deviceID, &address, 0, nil, size, &tapList),
    "system_audio_tap_list_failed"
  )
}

func check(_ status: OSStatus, _ code: String) throws {
  if status == noErr { return }
  throw NSError(
    domain: "MaeknoteRecorder",
    code: Int(status),
    userInfo: [NSLocalizedDescriptionKey: "\(code) (\(status))"]
  )
}

func readStringProperty(
  objectID: AudioObjectID,
  selector: AudioObjectPropertySelector,
  scope: AudioObjectPropertyScope,
  element: AudioObjectPropertyElement
) throws -> String {
  var address = AudioObjectPropertyAddress(
    mSelector: selector,
    mScope: scope,
    mElement: element
  )
  var value: CFString = "" as CFString
  var size = UInt32(MemoryLayout<CFString>.size)
  try check(AudioObjectGetPropertyData(objectID, &address, 0, nil, &size, &value), "audio_property_failed")
  return value as String
}

func readTapFormat(tapID: AudioObjectID) throws -> AVAudioFormat {
  var address = AudioObjectPropertyAddress(
    mSelector: kAudioTapPropertyFormat,
    mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain
  )
  var streamDescription = AudioStreamBasicDescription()
  var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
  try check(
    AudioObjectGetPropertyData(tapID, &address, 0, nil, &size, &streamDescription),
    "system_audio_format_failed"
  )
  guard let format = AVAudioFormat(streamDescription: &streamDescription) else {
    throw NSError(
      domain: "MaeknoteRecorder",
      code: -1,
      userInfo: [NSLocalizedDescriptionKey: "system_audio_format_invalid"]
    )
  }
  return format
}

func rms(_ buffer: AVAudioPCMBuffer) -> Double {
  guard let channelData = buffer.floatChannelData else { return 0 }
  let channelCount = Int(buffer.format.channelCount)
  let frameLength = Int(buffer.frameLength)
  guard channelCount > 0, frameLength > 0 else { return 0 }

  var sum: Float = 0
  for channel in 0..<channelCount {
    let samples = channelData[channel]
    for frame in 0..<frameLength {
      let value = samples[frame]
      sum += value * value
    }
  }
  let mean = sum / Float(channelCount * frameLength)
  return min(1, Double(sqrt(mean) * 8))
}

func emit(_ object: [String: Any]) {
  guard JSONSerialization.isValidJSONObject(object),
        let data = try? JSONSerialization.data(withJSONObject: object),
        let line = String(data: data, encoding: .utf8)
  else {
    return
  }
  print(line)
  fflush(stdout)
  if let eventLogURL {
    if let data = "\(line)\n".data(using: .utf8),
       let handle = try? FileHandle(forWritingTo: eventLogURL) {
      defer { try? handle.close() }
      try? handle.seekToEnd()
      try? handle.write(contentsOf: data)
    }
  }
}

func parseArguments() throws -> Command {
  let raw = CommandLine.arguments.dropFirst()
  var values: [String: String] = [:]
  var iterator = raw.makeIterator()
  while let key = iterator.next() {
    guard key.hasPrefix("--"), let value = iterator.next() else { continue }
    values[key] = value
  }

  if let action = values["--microphone-permission"] {
    return .microphonePermission(
      action: action,
      eventLog: values["--event-log"].map { URL(fileURLWithPath: $0) }
    )
  }

  guard let folder = values["--record-folder"] else {
    throw RecorderError.missingArgument("--record-folder")
  }
  guard let sourceValue = values["--source"] else {
    throw RecorderError.missingArgument("--source")
  }
  guard let source = RecorderSource(rawValue: sourceValue) else {
    throw RecorderError.invalidSource(sourceValue)
  }

  return .record(
    Arguments(
      recordFolder: URL(fileURLWithPath: folder),
      source: source,
      format: values["--format"] ?? "m4a",
      eventLog: values["--event-log"].map { URL(fileURLWithPath: $0) },
      commandFile: values["--command-file"].map { URL(fileURLWithPath: $0) }
    )
  )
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
