export const MEETING_NOTES_IPC_CHANNELS = {
  GET_RECORDING_WINDOW_CONTEXT: 'meetingNotes:recording:getWindowContext',
  OPEN_RECORDING_WINDOW: 'meetingNotes:recording:openWindow',
  SET_RECORDING_WINDOW_MODE: 'meetingNotes:recording:setWindowMode',
  GET_RECORDING_PERMISSIONS: 'meetingNotes:recording:getPermissions',
  REQUEST_RECORDING_PERMISSIONS: 'meetingNotes:recording:requestPermissions',
  OPEN_RECORDING_PERMISSION_SETTINGS: 'meetingNotes:recording:openPermissionSettings',
  IMPORT_AUDIO: 'meetingNotes:recording:importAudio',
  START_RECORDING: 'meetingNotes:recording:start',
  PAUSE_RECORDING: 'meetingNotes:recording:pause',
  RESUME_RECORDING: 'meetingNotes:recording:resume',
  STOP_RECORDING: 'meetingNotes:recording:stop',
  SAVE_RECORDING: 'meetingNotes:recording:save',
  FAIL_RECORDING: 'meetingNotes:recording:fail',
  GET_RECORDING_STATUS: 'meetingNotes:recording:getStatus',
  GET_RECORDING_AUDIO_SOURCE: 'meetingNotes:recording:getAudioSource',
  RECORDING_STATUS_CHANGED: 'meetingNotes:recording:statusChanged',
  UPDATE_RECORD_NAME: 'meetingNotes:recording:updateRecordName',
  DELETE_RECORD: 'meetingNotes:recording:deleteRecord',
  GET_ARTIFACT_SUMMARY: 'meetingNotes:artifacts:getSummary',
  GET_TRANSCRIPT_TEXT: 'meetingNotes:artifacts:getTranscriptText',
  COPY_TRANSCRIPT_TEXT: 'meetingNotes:artifacts:copyTranscriptText',
  GET_TRANSCRIPTION_STATUS: 'meetingNotes:transcription:getStatus',
  START_TRANSCRIPTION: 'meetingNotes:transcription:start',
  CANCEL_TRANSCRIPTION: 'meetingNotes:transcription:cancel',
  TRANSCRIPTION_STATUS_CHANGED: 'meetingNotes:transcription:statusChanged'
} as const

export type MeetingNotesIpcChannel =
  (typeof MEETING_NOTES_IPC_CHANNELS)[keyof typeof MEETING_NOTES_IPC_CHANNELS]
