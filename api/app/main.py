"""HTTP API: one word in, one MP4 out. Nothing is stored between requests."""
import base64
import binascii
import hmac
import html
import os
import tempfile
from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import HTMLResponse, Response
from pydantic import BaseModel, Field

from .render import Card, RenderError, render_video
from .tts import TtsError, synthesize

MAX_FILE_BASE64 = 14_000_000  # about 10 MB of file

app = FastAPI(title="word-video", docs_url=None, redoc_url=None, openapi_url=None)


class VideoRequest(BaseModel):
    word: str = Field(max_length=40)
    han_viet: str = Field(default="", max_length=100)
    reading: str = Field(default="", max_length=60)
    meaning: str = Field(default="", max_length=300)
    eleven_api_key: str = Field(min_length=1, max_length=200)
    voice_id: str = Field(pattern=r"^[A-Za-z0-9]{1,64}$")
    model_id: str = Field(default="eleven_multilingual_v2", max_length=64)
    background_base64: str = Field(default="", max_length=MAX_FILE_BASE64)
    music_base64: str = Field(default="", max_length=MAX_FILE_BASE64)


def require_token(authorization: str = Header(default="")):
    token = os.environ.get("API_TOKEN", "")
    if not token:
        raise HTTPException(500, "The server has no API_TOKEN set.")
    if not hmac.compare_digest(authorization.encode(), f"Bearer {token}".encode()):
        raise HTTPException(401, "Wrong API token.")


def _decode(value: str, name: str):
    if not value:
        return None
    try:
        return base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError) as error:
        raise HTTPException(422, f"{name} is not valid base64.") from error


@app.get("/health")
def health():
    return {"ok": True}


@app.post("/videos", dependencies=[Depends(require_token)])
def create_video(body: VideoRequest):
    word = body.word.strip()
    if not word:
        raise HTTPException(422, "word is empty.")
    background = _decode(body.background_base64, "background_base64")
    music_bytes = _decode(body.music_base64, "music_base64")

    with tempfile.TemporaryDirectory() as folder:
        folder = Path(folder)
        try:
            speech = synthesize(body.reading.strip() or word, body.eleven_api_key, body.voice_id, body.model_id)
        except TtsError as error:
            raise HTTPException(502, str(error)) from error

        voice = folder / "voice.mp3"
        voice.write_bytes(speech)
        music = None
        if music_bytes:
            music = folder / "music"
            music.write_bytes(music_bytes)

        out = folder / "video.mp4"
        try:
            render_video(Card(word, body.han_viet, body.reading, body.meaning), out,
                         voice=voice, background=background, music=music)
        except RenderError as error:
            raise HTTPException(422, str(error)) from error
        return Response(out.read_bytes(), media_type="video/mp4")


@app.get("/tiktok/callback", response_class=HTMLResponse)
def tiktok_callback(code: str = "", error: str = "", error_description: str = ""):
    """TikTok sends the user back here after login. The page only shows the code to paste into the sheet."""
    if code:
        title, value = "Copy mã này rồi dán vào Google Sheet:", code
    else:
        title, value = "TikTok không cấp mã:", error_description or error or "không có mã"
    return HTMLResponse(
        "<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width'>"
        "<body style='font-family:sans-serif;max-width:640px;margin:40px auto;padding:0 16px'>"
        f"<p>{title}</p><textarea readonly rows='6' style='width:100%' onclick='this.select()'>"
        f"{html.escape(value)}</textarea>",
        headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"},
    )
