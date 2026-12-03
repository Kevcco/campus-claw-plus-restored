CREATE TABLE IF NOT EXISTS session_policies (
 session_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
 mode VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 created_at DATETIME(3) NULL,
 last_rotated_at DATETIME(3) NULL,
 absolute_expires_at DATETIME(3) NOT NULL,
 device VARCHAR(80) CHARACTER SET utf8mb4 NOT NULL,
 CONSTRAINT fk_session_policy FOREIGN KEY(session_id) REFERENCES sessions(id),
 CONSTRAINT ck_session_policy_mode CHECK(mode IN ('session','remember','legacy')),
 CONSTRAINT ck_session_policy_dates CHECK(created_at IS NULL OR created_at<absolute_expires_at)
) ENGINE=InnoDB;
