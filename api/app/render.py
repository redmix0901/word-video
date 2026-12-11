"""Draws the word card frames and joins them with the audio into an MP4."""
import io
import math
import os
import re
import subprocess
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

WIDTH, HEIGHT, FPS = 1080, 1920, 30

INTRO_KANA = "あいうえお"
INTRO_END = 2.7
TEXT_FADE = (3.2, 3.7)
BOX_FADE = (3.7, 4.2)
VOICE_START = 4.2
MIN_DURATION = 8.0

INK = (17, 17, 17)
BOX_COLOR = (210, 231, 232, 255)
BOX_SIZE = 610
INTRO_BOX_TOP = 640
REVEAL_BOX_TOP = 420
TEXT_WIDTH = 940

FONT_CANDIDATES = {
    "FONT_JP": (
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/System/Library/Fonts/ヒラギノ角ゴシック W3.ttc",
        "C:/Windows/Fonts/YuGothM.ttc",
    ),
    "FONT_VI": (
        "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
        "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
        "C:/Windows/Fonts/arial.ttf",
    ),
}

_KANJI = re.compile(r"[㐀-䶿一-鿿豈-﫿々]")


class RenderError(Exception):
    pass


@dataclass
class Card:
    word: str
    han_viet: str = ""
    reading: str = ""
    meaning: str = ""

    @property
    def shown_han_viet(self) -> str:
        text = self.han_viet.strip().strip("()").strip()
        return f"({text})" if text and _KANJI.search(self.word) else ""

    @property
    def shown_reading(self) -> str:
        text = self.reading.strip()
        return "" if text == self.word.strip() else text


def _find_font(name: str) -> str:
    for path in (os.environ.get(name), *FONT_CANDIDATES[name]):
        if path and Path(path).exists():
            return path
    raise RenderError(f"No font found. Set {name} to a font file.")


def font_jp() -> str:
    return _find_font("FONT_JP")


def font_vi() -> str:
    return _find_font("FONT_VI")


@lru_cache(maxsize=256)
def _font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def _wrap(text, font, max_width):
    """Breaks on spaces; a piece with no spaces that is too wide breaks between characters."""
    lines, line = [], ""
    for word in text.split():
        joined = f"{line} {word}" if line else word
        if font.getlength(joined) <= max_width:
            line = joined
            continue
        if line:
            lines.append(line)
        line = ""
        for char in word:
            if line and font.getlength(line + char) > max_width:
                lines.append(line)
                line = ""
            line += char
    if line:
        lines.append(line)
    return lines


def fit_text(text, font_path, max_size, max_width, max_lines):
    """Largest font (down to 24px) that shows the text in max_lines. Cuts with … if even that is too long."""
    text = " ".join(text.split())
    # A single-line field shrinks as a whole before it is allowed to break mid-word.
    for size in range(max_size, 23, -4):
        font = _font(font_path, size)
        words_fit = all(font.getlength(w) <= max_width for w in text.split())
        lines = _wrap(text, font, max_width)
        if len(lines) <= max_lines and (words_fit or size <= max_size // 2):
            return font, lines
    font = _font(font_path, 24)
    lines = _wrap(text, font, max_width)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        last = lines[-1]
        while last and font.getlength(last + "…") > max_width:
            last = last[:-1]
        lines[-1] = last + "…"
    return font, lines


def _default_background() -> Image.Image:
    image = Image.new("RGB", (WIDTH, HEIGHT), (250, 237, 217))
    draw = ImageDraw.Draw(image)

    def wave(y, color, width, amplitude, phase):
        points = [(x, y + amplitude * math.sin(x / 120 + phase)) for x in range(-20, WIDTH + 21, 10)]
        draw.line(points, fill=color, width=width, joint="curve")

    for i, y in enumerate((70, 140, 205)):
        wave(y, (188, 197, 208), 12, 38, i * 0.9)
    for i, y in enumerate((1690, 1765, 1840)):
        wave(y, (176, 158, 100), 11, 34, i * 1.3)

    star = []
    for i in range(10):
        radius = 105 if i % 2 == 0 else 48
        angle = -math.pi / 2 + i * math.pi / 5
        star.append((935 + radius * math.cos(angle), 135 + radius * math.sin(angle)))
    draw.polygon(star, fill=(133, 148, 181))

    # donut
    draw.ellipse((60, 1650, 310, 1890), fill=(214, 160, 100))
    draw.ellipse((78, 1662, 292, 1850), fill=(99, 60, 45))
    for offset in (0, 55, 110):
        draw.line((110 + offset, 1700, 150 + offset, 1815), fill=(247, 236, 222), width=14)
    draw.ellipse((148, 1725, 222, 1795), fill=(250, 237, 217))

    # drink
    draw.line((620, 1600, 690, 1730), fill=(236, 150, 150), width=22)
    draw.polygon([(555, 1670), (785, 1670), (755, 1890), (585, 1890)], fill=(214, 86, 74))
    draw.line([(555, 1670), (585, 1890), (755, 1890), (785, 1670), (555, 1670)], fill=(150, 150, 150), width=8)
    draw.ellipse((742, 1632, 822, 1712), fill=(196, 52, 62))
    draw.polygon([(782, 1642), (747, 1610), (782, 1618), (796, 1596), (806, 1621), (838, 1618)], fill=(120, 150, 70))
    return image


def _load_background(data):
    if data is None:
        return _default_background()
    try:
        image = Image.open(io.BytesIO(data))
        image = ImageOps.exif_transpose(image).convert("RGB")
    except (OSError, ValueError, Image.DecompressionBombError) as error:
        raise RenderError("The background file is not a readable image.") from error
    return ImageOps.fit(image, (WIDTH, HEIGHT))


def _draw_box(draw, top):
    left = (WIDTH - BOX_SIZE) // 2
    draw.rounded_rectangle((left, top, left + BOX_SIZE, top + BOX_SIZE), radius=140, fill=BOX_COLOR)


def _intro_frame(background, kana):
    image = background.copy()
    draw = ImageDraw.Draw(image)
    _draw_box(draw, INTRO_BOX_TOP)
    draw.text((WIDTH / 2, INTRO_BOX_TOP + BOX_SIZE / 2), kana, font=_font(font_jp(), 360), fill=INK, anchor="mm")
    return image


def _text_frame(background, card):
    """Everything under the kanji: Han Viet, reading, meaning."""
    image = background.copy()
    draw = ImageDraw.Draw(image)
    if card.shown_han_viet:
        font, lines = fit_text(card.shown_han_viet, font_vi(), 88, BOX_SIZE - 40, 1)
        draw.text((WIDTH / 2, 945), lines[0], font=font, fill=INK, anchor="mm")
    if card.shown_reading:
        font, lines = fit_text(card.shown_reading, font_jp(), 100, TEXT_WIDTH, 1)
        draw.text((WIDTH / 2, 1160), lines[0], font=font, fill=INK, anchor="mm")
    if card.meaning.strip():
        font, lines = fit_text(card.meaning, font_vi(), 88, TEXT_WIDTH, 3)
        for i, line in enumerate(lines):
            draw.text((WIDTH / 2, 1300 + i * font.size * 1.3), line, font=font, fill=INK, anchor="mm")
    return image


def _full_frame(background, card):
    # The box goes under the Han Viet line, so it is drawn before the text.
    base = background.copy()
    draw = ImageDraw.Draw(base)
    _draw_box(draw, REVEAL_BOX_TOP)
    font, lines = fit_text(card.word, font_jp(), 340, BOX_SIZE - 60, 1)
    center = 690 if card.shown_han_viet else REVEAL_BOX_TOP + BOX_SIZE / 2
    draw.text((WIDTH / 2, center), lines[0], font=font, fill=INK, anchor="mm")
    return _text_frame(base, card)


def _frames(background, card, duration):
    """Yields raw RGB bytes for every frame. Still pictures are encoded once and repeated."""
    intro = [_intro_frame(background, kana).tobytes() for kana in INTRO_KANA]
    blank = background.tobytes()
    text = _text_frame(background, card)
    full = _full_frame(background, card)
    full_bytes = full.tobytes()
    for n in range(round(duration * FPS)):
        t = n / FPS
        if t < INTRO_END:
            yield intro[min(int(t / INTRO_END * len(intro)), len(intro) - 1)]
        elif t < TEXT_FADE[0]:
            yield blank
        elif t < TEXT_FADE[1]:
            yield Image.blend(background, text, (t - TEXT_FADE[0]) / (TEXT_FADE[1] - TEXT_FADE[0])).tobytes()
        elif t < BOX_FADE[1]:
            yield Image.blend(text, full, (t - BOX_FADE[0]) / (BOX_FADE[1] - BOX_FADE[0])).tobytes()
        else:
            yield full_bytes


def _audio_length(path: Path) -> float:
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)],
        capture_output=True, text=True,
    )
    try:
        return float(result.stdout.strip())
    except ValueError as error:
        raise RenderError("An audio file could not be read.") from error


def render_video(card: Card, out_path: Path, voice: Path = None, background: bytes = None, music: Path = None) -> None:
    picture = _load_background(background)

    duration = MIN_DURATION
    second_start = 0.0
    if voice:
        length = _audio_length(voice)
        second_start = VOICE_START + max(1.6, length + 0.6)
        duration = max(MIN_DURATION, second_start + length + 0.5)
    if music:
        _audio_length(music)

    command = [
        "ffmpeg", "-v", "error", "-y",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{WIDTH}x{HEIGHT}", "-r", str(FPS), "-i", "-",
        "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
    ]
    # The silent track is cut to the video length and comes first in the mix, so it sets where the mix ends.
    filters, mix = [f"[1:a]atrim=duration={duration:.3f}[silence]"], ["[silence]"]
    next_input = 2
    if voice:
        command += ["-i", str(voice)]
        first, second = int(VOICE_START * 1000), int(second_start * 1000)
        filters.append(f"[{next_input}:a]aformat=sample_rates=44100:channel_layouts=stereo,asplit=2[v1][v2]")
        filters.append(f"[v1]adelay={first}:all=1[d1]")
        filters.append(f"[v2]adelay={second}:all=1[d2]")
        mix += ["[d1]", "[d2]"]
        next_input += 1
    if music:
        command += ["-stream_loop", "-1", "-i", str(music)]
        filters.append(f"[{next_input}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=0.25[bg]")
        mix.append("[bg]")
    filters.append(f"{''.join(mix)}amix=inputs={len(mix)}:duration=first:normalize=0[a]")

    command += [
        "-filter_complex", ";".join(filters), "-map", "0:v", "-map", "[a]",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k", "-t", f"{duration:.3f}", "-movflags", "+faststart", str(out_path),
    ]

    log = Path(f"{out_path}.log")
    with log.open("wb") as errors:
        process = subprocess.Popen(command, stdin=subprocess.PIPE, stderr=errors)
        try:
            for frame in _frames(picture, card, duration):
                process.stdin.write(frame)
            process.stdin.close()
        except BrokenPipeError:
            pass  # ffmpeg stopped early; its exit code and log say why
        except BaseException:
            process.kill()
            raise
        finally:
            code = process.wait()
    message = log.read_text(errors="replace")[-500:]
    log.unlink()
    if code != 0:
        raise RenderError(f"ffmpeg failed: {message}")
