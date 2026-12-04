CREATE TABLE IF NOT EXISTS assignment_file_transcriptions (
 file_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
 attempt_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 state VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 model_text MEDIUMTEXT NOT NULL,
 current_text MEDIUMTEXT NOT NULL,
 revision BIGINT UNSIGNED NOT NULL,
 started_at DATETIME(3) NOT NULL,
 reason VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 CONSTRAINT fk_transcription_file FOREIGN KEY(file_id) REFERENCES assignment_files(id) ON DELETE CASCADE,
 CONSTRAINT ck_transcription_state CHECK(state IN ('running','succeeded','unreadable','failed','edited')),
 CONSTRAINT ck_transcription_revision CHECK(revision>0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
