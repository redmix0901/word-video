"""ElevenLabs text to speech."""
import json
import urllib.error
import urllib.request

URL = "https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128"


class TtsError(Exception):
    pass


def synthesize(text: str, api_key: str, voice_id: str, model_id: str) -> bytes:
    request = urllib.request.Request(
        URL.format(voice_id=voice_id),
        data=json.dumps({"text": text, "model_id": model_id}).encode(),
        headers={"xi-api-key": api_key, "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=40) as response:
            return response.read()
    except urllib.error.HTTPError as error:
        body = error.read(500).decode(errors="replace")
        raise TtsError(f"ElevenLabs {error.code}: {body}") from error
    except (urllib.error.URLError, TimeoutError, ValueError) as error:
        raise TtsError(f"Could not reach ElevenLabs: {error}") from error
