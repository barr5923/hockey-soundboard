import json
import os
import sqlite3
import tempfile
import unittest
from contextlib import contextmanager
from unittest.mock import Mock, patch

import server


class LocalSongManagementTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        path = os.path.join(directory.name, 'test.db')

        @contextmanager
        def get_db():
            conn = sqlite3.connect(path)
            conn.row_factory = sqlite3.Row
            try:
                with conn:
                    yield conn
            finally:
                conn.close()

        self.get_db = get_db
        patcher = patch.object(server, 'get_db', get_db)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.song_id = 'a' * 32
        self.track = {
            'name': 'Song', 'description': 'Remove this', 'audioUrl': '/api/shared-audio/' + self.song_id,
            'startTime': 1.234, 'stopTime': 8.765, 'durationSeconds': 12.5
        }
        with get_db() as conn:
            conn.executescript("""
                CREATE TABLE shared_audio (id TEXT PRIMARY KEY, name TEXT, description TEXT);
                CREATE TABLE shared_audio_name_versions (audio_id TEXT PRIMARY KEY, version INTEGER);
                CREATE TABLE shared_categories (id INTEGER PRIMARY KEY, tracks TEXT, updated REAL);
                CREATE TABLE managed_local_categories (category_id INTEGER PRIMARY KEY);
                CREATE TABLE user_data (user_id INTEGER, key TEXT, value TEXT, PRIMARY KEY (user_id, key));
                CREATE TABLE app_config (key TEXT PRIMARY KEY, value TEXT);
            """)
            conn.execute('INSERT INTO shared_audio VALUES (?, ?, ?)', (self.song_id, 'Song', 'Old description'))
            conn.execute('INSERT INTO shared_categories VALUES (1, ?, 1)', (json.dumps([self.track]),))
            conn.execute('INSERT INTO managed_local_categories VALUES (1)')
            playlist = json.dumps({'goals': [self.track]})
            conn.execute('INSERT INTO user_data VALUES (1, ?, ?)', (server.DEFAULT_BOARD_PLAYLISTS_KEY, playlist))
            board = {'data': {server.DEFAULT_BOARD_PLAYLISTS_KEY: playlist}, 'savedBy': 'admin'}
            conn.execute('INSERT INTO app_config VALUES (?, ?)', (server.DEFAULT_BOARD_CONFIG_KEY, json.dumps(board)))

    def handler(self, body):
        handler = server.Handler.__new__(server.Handler)
        handler.require_admin = Mock(return_value={'id': 1})
        handler.current_user = Mock(return_value={'id': 1})
        handler.read_json = Mock(return_value=body)
        handler.send_json = Mock()
        handler.log_error = Mock()
        return handler

    def test_description_migration_preserves_other_data(self):
        with self.get_db() as conn:
            server.remove_saved_descriptions(conn)
            self.assertEqual(conn.execute('SELECT description FROM shared_audio').fetchone()[0], '')
            category = json.loads(conn.execute('SELECT tracks FROM shared_categories').fetchone()[0])[0]
            user = json.loads(conn.execute('SELECT value FROM user_data').fetchone()[0])['goals'][0]
            board = json.loads(conn.execute('SELECT value FROM app_config').fetchone()[0])
            default = json.loads(board['data'][server.DEFAULT_BOARD_PLAYLISTS_KEY])['goals'][0]
            for track in (category, user, default):
                self.assertNotIn('description', track)
                self.assertEqual(track['startTime'], 1.234)
                self.assertEqual(track['audioUrl'], self.track['audioUrl'])
            self.assertGreater(conn.execute('SELECT updated FROM shared_categories').fetchone()[0], 1)

    def test_invalid_migration_rolls_back(self):
        with self.get_db() as conn:
            conn.execute("UPDATE user_data SET value = 'broken'")
        with self.assertRaises(ValueError):
            with self.get_db() as conn:
                server.remove_saved_descriptions(conn)
        with self.get_db() as conn:
            self.assertEqual(conn.execute('SELECT description FROM shared_audio').fetchone()[0], 'Old description')
            self.assertIn('description', json.loads(conn.execute('SELECT tracks FROM shared_categories').fetchone()[0])[0])

    def test_fractional_category_update_and_validation(self):
        handler = self.handler({'id': 1, 'updated': 1, 'tracks': [self.track]})
        handler.api_update_local_category()
        status, result = handler.send_json.call_args.args
        self.assertEqual(status, 200)
        self.assertEqual(result['tracks'][0]['startTime'], 1.234)
        self.assertEqual(result['tracks'][0]['stopTime'], 8.765)
        self.assertNotIn('description', result['tracks'][0])
        for invalid in (-1, float('nan'), True):
            track = {**self.track, 'startTime': invalid}
            handler = self.handler({'id': 1, 'updated': result['updated'], 'tracks': [track]})
            handler.api_update_local_category()
            self.assertEqual(handler.send_json.call_args.args[0], 400)
        handler = self.handler({'id': 1, 'updated': 1, 'tracks': [self.track]})
        handler.api_update_local_category()
        self.assertEqual(handler.send_json.call_args.args[0], 409)

    def test_old_client_sync_cannot_restore_descriptions(self):
        value = json.dumps({'goals': [self.track]})
        handler = self.handler({'changes': {server.DEFAULT_BOARD_PLAYLISTS_KEY: value}})
        handler.api_put_data()
        self.assertEqual(handler.send_json.call_args.args[0], 200)
        with self.get_db() as conn:
            saved = json.loads(conn.execute('SELECT value FROM user_data').fetchone()[0])
        self.assertNotIn('description', saved['goals'][0])
        self.assertEqual(saved['goals'][0]['startTime'], 1.234)


if __name__ == '__main__':
    unittest.main()
