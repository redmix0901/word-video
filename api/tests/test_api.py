import base64
import os
import unittest
from pathlib import Path
from unittest import mock

from fastapi.testclient import TestClient

from app import main
from app.tts import TtsError

AUTH = {"Authorization": "Bearer secret"}
BODY = {"word": "命", "han_viet": "Mệnh", "reading": "いのち", "meaning": "Mạng sống",
        "eleven_api_key": "k", "voice_id": "abc123"}


def fake_render(card, out_path, voice=None, background=None, music=None):
    Path(out_path).write_bytes(b"mp4")


class ApiTest(unittest.TestCase):
    def setUp(self):
        env = mock.patch.dict(os.environ, {"API_TOKEN": "secret"})
        env.start()
        self.addCleanup(env.stop)
        self.client = TestClient(main.app)

    def test_health_needs_no_token(self):
        self.assertEqual(self.client.get("/health").json(), {"ok": True})

    def test_wrong_or_missing_token_is_rejected(self):
        self.assertEqual(self.client.post("/videos", json=BODY).status_code, 401)
        wrong = {"Authorization": "Bearer nope"}
        self.assertEqual(self.client.post("/videos", json=BODY, headers=wrong).status_code, 401)

    def test_server_without_token_refuses_everything(self):
        with mock.patch.dict(os.environ, {"API_TOKEN": ""}):
            response = self.client.post("/videos", json=BODY, headers={"Authorization": "Bearer "})
        self.assertEqual(response.status_code, 500)

    def test_returns_video_and_speaks_the_reading(self):
        with mock.patch.object(main, "synthesize", return_value=b"mp3") as tts, \
             mock.patch.object(main, "render_video", side_effect=fake_render):
            response = self.client.post("/videos", json=BODY, headers=AUTH)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "video/mp4")
        self.assertEqual(response.content, b"mp4")
        self.assertEqual(tts.call_args.args[0], "いのち")

    def test_speaks_the_word_when_there_is_no_reading(self):
        with mock.patch.object(main, "synthesize", return_value=b"mp3") as tts, \
             mock.patch.object(main, "render_video", side_effect=fake_render):
            self.client.post("/videos", json={**BODY, "reading": " "}, headers=AUTH)
        self.assertEqual(tts.call_args.args[0], "命")

    def test_images_and_music_reach_the_renderer(self):
        body = {**BODY, "background_base64": base64.b64encode(b"img").decode(),
                "music_base64": base64.b64encode(b"song").decode()}
        seen = {}

        def spy(card, out_path, voice=None, background=None, music=None):
            seen.update(background=background, music=music.read_bytes(), voice=voice.read_bytes())
            Path(out_path).write_bytes(b"mp4")

        with mock.patch.object(main, "synthesize", return_value=b"mp3"), \
             mock.patch.object(main, "render_video", side_effect=spy):
            self.client.post("/videos", json=body, headers=AUTH)
        self.assertEqual(seen, {"background": b"img", "music": b"song", "voice": b"mp3"})

    def test_elevenlabs_error_is_readable(self):
        with mock.patch.object(main, "synthesize", side_effect=TtsError("ElevenLabs: Invalid API key")):
            response = self.client.post("/videos", json=BODY, headers=AUTH)
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json(), {"detail": "ElevenLabs: Invalid API key"})

    def test_bad_input_is_a_422_with_a_text_message(self):
        for body in ({**BODY, "background_base64": "%%%"}, {**BODY, "word": "  "},
                     {**BODY, "voice_id": "../../x"}):
            response = self.client.post("/videos", json=body, headers=AUTH)
            self.assertEqual(response.status_code, 422, body)

    def test_unreadable_background_is_a_422(self):
        body = {**BODY, "background_base64": base64.b64encode(b"junk").decode()}
        with mock.patch.object(main, "synthesize", return_value=b"mp3"):
            response = self.client.post("/videos", json=body, headers=AUTH)
        self.assertEqual(response.status_code, 422)
        self.assertIn("background", response.json()["detail"])

    def test_tiktok_callback_shows_the_code_escaped(self):
        page = self.client.get("/tiktok/callback", params={"code": "<script>x</script>"}).text
        self.assertIn("&lt;script&gt;", page)
        self.assertNotIn("<script>x", page)


if __name__ == "__main__":
    unittest.main()
