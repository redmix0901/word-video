import json
import subprocess
import tempfile
import unittest
from pathlib import Path

from app import render
from app.render import Card, RenderError, fit_text, render_video


def probe(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-print_format", "json", "-show_streams", "-show_format", str(path)],
        capture_output=True, check=True,
    ).stdout
    data = json.loads(out)
    streams = {s["codec_type"]: s for s in data["streams"]}
    return streams, float(data["format"]["duration"])


def tone(path, seconds):
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"sine=frequency=440:duration={seconds}", str(path)],
        check=True,
    )
    return path


class RenderTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.tmp = Path(self.dir.name)

    def tearDown(self):
        self.dir.cleanup()

    def test_video_has_expected_format(self):
        out = self.tmp / "v.mp4"
        render_video(Card("命", "Mệnh", "いのち", "Vận mệnh, mạng sống"), out, voice=tone(self.tmp / "a.mp3", 1))
        streams, duration = probe(out)
        self.assertEqual((streams["video"]["width"], streams["video"]["height"]), (1080, 1920))
        self.assertEqual(streams["video"]["codec_name"], "h264")
        self.assertEqual(streams["audio"]["codec_name"], "aac")
        self.assertAlmostEqual(duration, 8.0, delta=0.15)

    def test_long_voice_makes_video_longer(self):
        out = self.tmp / "v.mp4"
        render_video(Card("命", meaning="x"), out, voice=tone(self.tmp / "a.mp3", 4))
        _, duration = probe(out)
        self.assertGreater(duration, 12)

    def test_music_is_mixed_without_voice(self):
        out = self.tmp / "v.mp4"
        render_video(Card("命", meaning="x"), out, music=tone(self.tmp / "m.mp3", 2))
        streams, duration = probe(out)
        self.assertIn("audio", streams)
        self.assertAlmostEqual(duration, 8.0, delta=0.15)

    def test_long_text_stays_inside_limits(self):
        meaning = "Sự cố gắng hết sức mình để vượt qua mọi khó khăn thử thách trong cuộc sống hằng ngày " * 2
        for text, lines_allowed in ((meaning, 3), ("一生懸命一生懸命一生懸命", 1), ("a" * 80, 1)):
            font, lines = fit_text(text, render.font_vi(), 90, 900, lines_allowed)
            self.assertLessEqual(len(lines), lines_allowed)
            for line in lines:
                self.assertLessEqual(font.getlength(line), 900)

    def test_kana_only_word_hides_han_viet_and_repeated_reading(self):
        card = Card("ありがとう", "Cảm", "ありがとう", "Cảm ơn")
        self.assertEqual(card.shown_han_viet, "")
        self.assertEqual(card.shown_reading, "")
        card = Card("命", "Mệnh", "いのち", "x")
        self.assertEqual(card.shown_han_viet, "(Mệnh)")
        self.assertEqual(card.shown_reading, "いのち")

    def test_bad_background_is_reported(self):
        with self.assertRaises(RenderError):
            render_video(Card("命"), self.tmp / "v.mp4", background=b"not an image")


if __name__ == "__main__":
    unittest.main()
