export const WHISPER_PYTHON_RUNNER = String.raw`#!/usr/bin/env python3
import json
import sys
import traceback


def emit(payload, exit_code=0):
    sys.stdout.write(json.dumps(payload, ensure_ascii=False))
    sys.stdout.flush()
    raise SystemExit(exit_code)


try:
    request = json.load(sys.stdin)
except Exception as exc:
    emit({"ok": False, "code": "invalid-request", "message": str(exc)}, 2)

try:
    import torch
    import whisper
except ModuleNotFoundError as exc:
    emit(
        {
            "ok": False,
            "code": "missing-runtime",
            "message": "The openai-whisper Python runtime is not installed",
            "details": str(exc),
        },
        3,
    )


try:
    model_name = request["model"]
    audio_path = request["audioPath"]
    device = request.get("device")
    if device == "auto":
        device = None

    threads = request.get("threads")
    if isinstance(threads, int) and threads > 0:
        torch.set_num_threads(threads)

    model = whisper.load_model(
        model_name,
        device=device,
        download_root=request.get("modelDir"),
    )

    options = {
        "task": request.get("task", "transcribe"),
        "fp16": bool(request.get("fp16", False)),
        "word_timestamps": bool(request.get("wordTimestamps", False)),
        "condition_on_previous_text": bool(request.get("conditionOnPreviousText", False)),
    }

    optional_map = {
        "language": "language",
        "temperature": "temperature",
        "beamSize": "beam_size",
        "bestOf": "best_of",
        "initialPrompt": "initial_prompt",
        "clipTimestamps": "clip_timestamps",
    }
    for source, target in optional_map.items():
        value = request.get(source)
        if value is not None:
            options[target] = value

    result = model.transcribe(audio_path, **options)

    segments = []
    for index, segment in enumerate(result.get("segments", [])):
        segments.append(
            {
                "id": str(segment.get("id", index)),
                "startMs": int(round(float(segment.get("start", 0)) * 1000)),
                "endMs": int(round(float(segment.get("end", 0)) * 1000)),
                "speaker": None,
                "text": str(segment.get("text", "")).strip(),
                "confidence": None,
            }
        )

    emit(
        {
            "ok": True,
            "text": str(result.get("text", "")).strip(),
            "language": result.get("language"),
            "segments": segments,
        }
    )
except Exception as exc:
    emit(
        {
            "ok": False,
            "code": "process-failed",
            "message": str(exc),
            "details": traceback.format_exc(),
        },
        4,
    )
`
