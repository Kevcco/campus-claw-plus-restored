CREATE TABLE IF NOT EXISTS practice_generation_attempts (
 draft_id BIGINT UNSIGNED NOT NULL,
 expected_version BIGINT UNSIGNED NOT NULL,
 request_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 attempt_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 state ENUM('unknown','failed','ready') NOT NULL,
 suggestion JSON NULL,
 PRIMARY KEY(draft_id,request_id),
 UNIQUE KEY(attempt_id),
 KEY(draft_id,expected_version,state),
 FOREIGN KEY(draft_id) REFERENCES practice_drafts(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
