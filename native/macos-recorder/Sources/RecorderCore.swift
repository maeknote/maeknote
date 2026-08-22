import AVFoundation
import CoreAudio
import Foundation

enum RecorderError: Error {
  case missingArgument(String)
  case invalidSource(String)
  case permissionDenied(String)
  case systemAudioUnavailable(String)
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
    case .systemAudioUnavailable(let message):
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

/// System audio is only reported as unavailable after this much wall clock time
/// has passed without a single frame arriving from the process tap.
let systemAudioStartupGraceMs = 3_000

/// A tap that delivers frames but only digital silence is reported after this
/// much wall clock time. Real silence is legitimate, so this stays a warning.
let systemAudioSilenceGraceMs = 6_000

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

final class AtomicCounter {
  private let lock = NSLock()
  private var value: Int = 0

  func increment(by amount: Int = 1) {
    lock.lock()
    value += amount
    lock.unlock()
  }

  func get() -> Int {
    lock.lock()
    defer { lock.unlock() }
    return value
  }
}

/// Sums every capture source into a single timeline instead of appending each
/// source's buffers to the output file one after another.
///
/// Each source owns a write cursor into a shared ring buffer and adds its
/// samples on top of whatever is already there. The read cursor only advances
/// past frames that every live source has had a chance to contribute to, so a
/// microphone and a system tap running on independent clocks land on the same
/// output frames rather than being concatenated.
final class AudioMixer {
  enum Source: Int, CaseIterable {
    case microphone = 0
    case system = 1
  }

  private let lock = NSLock()
  private let format: AVAudioFormat
  private let channelCount: Int
  private let capacity: Int
  private let stallNanoseconds: UInt64
  private var ring: [[Float]]
  private var flushFrame: Int64 = 0
  private var writeFrame: [Int64]
  private var enabled: [Bool]
  private var produced: [Bool]
  private var lastAppendAt: [UInt64]

  init(
    format: AVAudioFormat,
    sources: [Source],
    capacitySeconds: Double = 5,
    stallSeconds: Double = 1.5
  ) {
    self.format = format
    self.channelCount = Int(format.channelCount)
    self.capacity = max(1, Int(format.sampleRate * capacitySeconds))
    self.stallNanoseconds = UInt64(stallSeconds * 1_000_000_000)
    self.ring = Array(
      repeating: Array(repeating: 0, count: capacity),
      count: max(1, Int(format.channelCount))
    )
    self.writeFrame = Array(repeating: 0, count: Source.allCases.count)
    self.enabled = Array(repeating: false, count: Source.allCases.count)
    self.produced = Array(repeating: false, count: Source.allCases.count)
    self.lastAppendAt = Array(repeating: 0, count: Source.allCases.count)
    for source in sources {
      enabled[source.rawValue] = true
    }
  }

  /// Stops waiting on a source. Frames it already contributed stay in the mix.
  func disable(_ source: Source) {
    lock.lock()
    enabled[source.rawValue] = false
    lock.unlock()
  }

  func append(_ buffer: AVAudioPCMBuffer, from source: Source) {
    guard let data = buffer.floatChannelData else { return }
    let frames = Int(buffer.frameLength)
    guard frames > 0, frames < capacity else { return }
    let bufferChannels = max(1, Int(buffer.format.channelCount))

    lock.lock()
    defer { lock.unlock() }

    let index = source.rawValue
    guard enabled[index] else { return }
    produced[index] = true
    lastAppendAt[index] = DispatchTime.now().uptimeNanoseconds

    // Never write further ahead than the ring can hold. Slots at or beyond the
    // flush cursor were zeroed on the previous lap, so this stays additive.
    let maxLead = Int64(capacity - frames)
    if writeFrame[index] - flushFrame > maxLead {
      writeFrame[index] = flushFrame + maxLead
    }
    if writeFrame[index] < flushFrame {
      writeFrame[index] = flushFrame
    }

    let start = writeFrame[index]
    for channel in 0..<channelCount {
      let samples = data[min(channel, bufferChannels - 1)]
      for frame in 0..<frames {
        let slot = Int((start + Int64(frame)) % Int64(capacity))
        ring[channel][slot] += samples[frame]
      }
    }
    writeFrame[index] = start + Int64(frames)
  }

  /// Returns every frame all live sources have finished writing.
  /// `flushRemaining` drains everything, for use when the recording stops.
  func drain(flushRemaining: Bool = false) -> AVAudioPCMBuffer? {
    lock.lock()

    let now = DispatchTime.now().uptimeNanoseconds
    var target: Int64?
    for index in 0..<writeFrame.count where produced[index] {
      // A source that stopped delivering must not hold back the ones that did
      // not: an unauthorized system tap would otherwise stall the whole file.
      let stalled = now &- lastAppendAt[index] > stallNanoseconds
      if !flushRemaining && (!enabled[index] || stalled) { continue }
      target = flushRemaining
        ? max(target ?? 0, writeFrame[index])
        : min(target ?? Int64.max, writeFrame[index])
    }

    guard let resolved = target, resolved > flushFrame else {
      lock.unlock()
      return nil
    }

    let count = Int(min(resolved - flushFrame, Int64(capacity)))
    guard count > 0,
          let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(count)),
          let output = buffer.floatChannelData
    else {
      lock.unlock()
      return nil
    }
    buffer.frameLength = AVAudioFrameCount(count)

    let start = flushFrame
    for channel in 0..<channelCount {
      for frame in 0..<count {
        let slot = Int((start + Int64(frame)) % Int64(capacity))
        output[channel][frame] = max(-1, min(1, ring[channel][slot]))
        ring[channel][slot] = 0
      }
    }
    flushFrame = start + Int64(count)
    lock.unlock()
    return buffer
  }
}

final class Recorder {
  private let args: Arguments
  private let exitsOnCompletion: Bool
  private let onCompletion: ((Int32) -> Void)?
  private let engine = AVAudioEngine()
  private let writeQueue = DispatchQueue(label: "com.maeknote.recorder.write")
  private let stateQueue = DispatchQueue(label: "com.maeknote.recorder.state")
  private let converterLock = NSLock()
  private let audioPath: URL
  private let outputFormat = AVAudioFormat(
    commonFormat: .pcmFormatFloat32,
    sampleRate: 48_000,
    channels: 2,
    interleaved: false
  )!
  private var file: AVAudioFile?
  private var mixer: AudioMixer?
  private var converters: [Int: AVAudioConverter] = [:]
  private var startedAt = DispatchTime.now()
  private var pauseStartedAt: DispatchTime?
  private var pausedDurationNs: UInt64 = 0
  private var flushTimer: DispatchSourceTimer?
  private var levelTimer: DispatchSourceTimer?
  private var systemTap: SystemTapRecorder?
  private var micLevel: Double = 0
  private var systemLevel: Double = 0
  private let writtenFrames = AtomicCounter()
  private let micFrames = AtomicCounter()
  private let systemFrames = AtomicCounter()
  private let systemAudibleFrames = AtomicCounter()
  private var systemStartupChecked = false
  private var systemSilenceWarned = false
  private let isPaused = AtomicFlag(false)
  private let isStopped = AtomicFlag(false)

  init(args: Arguments, exitsOnCompletion: Bool = true, onCompletion: ((Int32) -> Void)? = nil) {
    self.args = args
    self.exitsOnCompletion = exitsOnCompletion
    self.onCompletion = onCompletion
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

    var mixerSources: [AudioMixer.Source] = []
    if args.source.needsMicrophone { mixerSources.append(.microphone) }
    if args.source.needsSystemAudio { mixerSources.append(.system) }
    let nextMixer = AudioMixer(format: outputFormat, sources: mixerSources)
    mixer = nextMixer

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
        self?.ingest(buffer, from: .microphone)
      }
      try engine.start()
      emit(["type": "diagnostic", "stage": "microphone_engine_started"])
    }

    if args.source.needsSystemAudio {
      let tap = SystemTapRecorder { [weak self] buffer in
        self?.ingest(buffer, from: .system)
      }
      try tap.start()
      systemTap = tap
    }

    startFlushTimer()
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
    let wallClockMs = elapsedMs()
    teardownCapture()

    writeQueue.sync {
      self.flushMixedAudio(flushRemaining: true)
      self.file = nil
    }

    // Capture devices need a moment to spin up, so the wall clock runs ahead of
    // the audio that was actually written. Transcript timestamps are relative to
    // the file, so report what the file holds.
    let writtenMs = Int(Double(writtenFrames.get()) / outputFormat.sampleRate * 1000)
    let durationMs = writtenMs > 0 ? writtenMs : wallClockMs

    emit([
      "type": "diagnostic",
      "stage": "capture_summary",
      "microphoneFrames": micFrames.get(),
      "systemFrames": systemFrames.get(),
      "systemAudibleFrames": systemAudibleFrames.get(),
      "writtenFrames": writtenFrames.get(),
      "wallClockMs": wallClockMs
    ])
    emit([
      "type": "stopped",
      "audioPath": audioPath.path,
      "durationMs": durationMs,
      "mimeType": "audio/wav"
    ])
    fflush(stdout)
    complete(0)
  }

  func cancel() {
    guard !isStopped.get() else { return }
    teardownCapture()
    writeQueue.sync { self.file = nil }
    try? FileManager.default.removeItem(at: audioPath)
    complete(0)
  }

  /// Ends the recording because capture cannot produce a usable file.
  private func fail(code: String, message: String) {
    guard !isStopped.get() else { return }
    teardownCapture()
    writeQueue.sync { self.file = nil }
    try? FileManager.default.removeItem(at: audioPath)
    emit(["type": "error", "code": code, "message": message])
    fflush(stdout)
    complete(1)
  }

  private func teardownCapture() {
    isStopped.set(true)
    flushTimer?.cancel()
    levelTimer?.cancel()
    systemTap?.stop()
    systemTap = nil
    if args.source.needsMicrophone {
      engine.inputNode.removeTap(onBus: 0)
      engine.stop()
    }
  }

  private func complete(_ exitCode: Int32) {
    if exitsOnCompletion {
      exit(exitCode)
    }
    onCompletion?(exitCode)
  }

  private func ingest(_ buffer: AVAudioPCMBuffer, from source: AudioMixer.Source) {
    guard !isStopped.get() else { return }

    let converted: AVAudioPCMBuffer
    do {
      converted = try convert(buffer, for: source)
    } catch {
      emit([
        "type": "error",
        "code": "audio_convert_failed",
        "message": error.localizedDescription
      ])
      return
    }
    guard converted.frameLength > 0 else { return }

    let level = rms(converted)
    switch source {
    case .microphone:
      micLevel = level
      micFrames.increment(by: Int(converted.frameLength))
    case .system:
      systemLevel = level
      systemFrames.increment(by: Int(converted.frameLength))
      if level > 0 { systemAudibleFrames.increment(by: Int(converted.frameLength)) }
    }

    // Paused recordings keep metering but contribute no frames to the mix.
    guard !isPaused.get() else { return }
    mixer?.append(converted, from: source)
  }

  private func convert(
    _ buffer: AVAudioPCMBuffer,
    for source: AudioMixer.Source
  ) throws -> AVAudioPCMBuffer {
    if buffer.format == outputFormat {
      return buffer
    }

    converterLock.lock()
    var converter = converters[source.rawValue]
    if converter == nil || converter?.inputFormat != buffer.format {
      converter = AVAudioConverter(from: buffer.format, to: outputFormat)
      converters[source.rawValue] = converter
    }
    converterLock.unlock()

    guard let converter else {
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
    return converted
  }

  private func startFlushTimer() {
    let timer = DispatchSource.makeTimerSource(queue: writeQueue)
    timer.schedule(deadline: .now() + .milliseconds(100), repeating: .milliseconds(100))
    timer.setEventHandler { [weak self] in
      self?.flushMixedAudio()
    }
    flushTimer = timer
    timer.resume()
  }

  /// Must run on `writeQueue`.
  private func flushMixedAudio(flushRemaining: Bool = false) {
    guard let file, let mixer else { return }
    while let buffer = mixer.drain(flushRemaining: flushRemaining) {
      do {
        try file.write(from: buffer)
        writtenFrames.increment(by: Int(buffer.frameLength))
      } catch {
        emit([
          "type": "error",
          "code": "audio_write_failed",
          "message": error.localizedDescription
        ])
        return
      }
      if !flushRemaining { break }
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
      self.checkSystemAudioHealth()
    }
    levelTimer = timer
    timer.resume()
  }

  /// A process tap that the user has not authorized still reports success and
  /// then delivers nothing, so the only signal available is the frame counts.
  private func checkSystemAudioHealth() {
    guard args.source.needsSystemAudio, !isStopped.get() else { return }
    let elapsed = elapsedMs()

    if !systemStartupChecked, elapsed > systemAudioStartupGraceMs {
      systemStartupChecked = true
      if systemFrames.get() == 0 {
        let message = [
          "System audio capture produced no audio.",
          "Allow Maek Note Recorder under System Settings >",
          "Privacy & Security > Screen & System Audio Recording, then record again."
        ].joined(separator: " ")
        if args.source == .system {
          fail(code: "system_audio_unavailable", message: message)
          return
        }
        // Microphone is still usable, so keep recording without the tap.
        emit(["type": "warning", "code": "system_audio_unavailable", "message": message])
        mixer?.disable(.system)
        systemTap?.stop()
        systemTap = nil
      }
    }

    if !systemSilenceWarned,
       elapsed > systemAudioSilenceGraceMs,
       systemFrames.get() > 0,
       systemAudibleFrames.get() == 0 {
      systemSilenceWarned = true
      emit([
        "type": "warning",
        "code": "system_audio_silent",
        "message": [
          "System audio is running but silent.",
          "Check that audio is playing and that Maek Note Recorder is allowed under",
          "System Settings > Privacy & Security > Screen & System Audio Recording."
        ].joined(separator: " ")
      ])
    }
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
      throw RecorderError.systemAudioUnavailable(
        "System audio recording requires macOS 14.4 or later"
      )
    }

    let tapDescription = CATapDescription()
    let tapUUID = UUID()
    tapDescription.name = "Maek Note System Audio"
    tapDescription.setValue(tapUUID, forKey: "UUID")
    // An empty process list combined with exclusive mode taps every process.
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

    // The aggregate needs a real output device as its main sub-device to supply
    // the clock. Without one the IO proc can run without ever delivering audio.
    let outputDeviceUID = try defaultOutputDeviceUID()
    emit([
      "type": "diagnostic",
      "stage": "system_aggregate_main_device",
      "deviceUID": outputDeviceUID
    ])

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
      kAudioAggregateDeviceMainSubDeviceKey: outputDeviceUID,
      kAudioAggregateDeviceIsPrivateKey: true,
      kAudioAggregateDeviceIsStackedKey: false,
      kAudioAggregateDeviceTapAutoStartKey: true,
      kAudioAggregateDeviceSubDeviceListKey: [[String: Any]](),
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
        self.ioProcID = nil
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
    throw RecorderError.permissionDenied(
      [
        "Microphone permission is denied for Maek Note Recorder.",
        "Allow it under System Settings > Privacy & Security > Microphone."
      ].joined(separator: " ")
    )
  }

  let semaphore = DispatchSemaphore(value: 0)
  var granted = false
  AVCaptureDevice.requestAccess(for: .audio) { didGrant in
    granted = didGrant
    semaphore.signal()
  }
  semaphore.wait()
  emit([
    "type": "diagnostic",
    "stage": "microphone_permission_status",
    "status": microphonePermissionStatusString(AVCaptureDevice.authorizationStatus(for: .audio))
  ])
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
  var value: Unmanaged<CFString>?
  var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
  try withUnsafeMutablePointer(to: &value) { pointer in
    try check(
      AudioObjectGetPropertyData(objectID, &address, 0, nil, &size, pointer),
      "audio_property_failed"
    )
  }
  guard let resolved = value?.takeRetainedValue() else {
    throw NSError(
      domain: "MaeknoteRecorder",
      code: -1,
      userInfo: [NSLocalizedDescriptionKey: "audio_property_empty"]
    )
  }
  return resolved as String
}

func defaultOutputDeviceUID() throws -> String {
  var address = AudioObjectPropertyAddress(
    mSelector: kAudioHardwarePropertyDefaultOutputDevice,
    mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain
  )
  var deviceID = AudioObjectID(kAudioObjectUnknown)
  var size = UInt32(MemoryLayout<AudioObjectID>.size)
  try check(
    AudioObjectGetPropertyData(
      AudioObjectID(kAudioObjectSystemObject),
      &address,
      0,
      nil,
      &size,
      &deviceID
    ),
    "system_audio_default_output_failed"
  )
  guard deviceID != kAudioObjectUnknown else {
    throw RecorderError.systemAudioUnavailable("No default output device is available to tap")
  }
  return try readStringProperty(
    objectID: deviceID,
    selector: kAudioDevicePropertyDeviceUID,
    scope: kAudioObjectPropertyScopeGlobal,
    element: kAudioObjectPropertyElementMain
  )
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
      _ = try? handle.seekToEnd()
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
