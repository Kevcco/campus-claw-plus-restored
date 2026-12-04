CREATE TABLE IF NOT EXISTS assistant_answer_evidence (
 turn_id BIGINT UNSIGNED PRIMARY KEY,
 sources JSON NOT NULL,
 source_digest BINARY(32) NOT NULL,
 FOREIGN KEY(turn_id) REFERENCES assistant_turns(id) ON DELETE CASCADE,
 CHECK(JSON_TYPE(sources)='ARRAY')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS assistant_answer_corrections (
 turn_id BIGINT UNSIGNED PRIMARY KEY,
 teacher_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 answer_digest BINARY(32) NOT NULL,
 source_digest BINARY(32) NOT NULL,
 reason VARCHAR(1200) NOT NULL,
 correction TEXT NOT NULL,
 version INT UNSIGNED NOT NULL DEFAULT 1,
 state ENUM('pending') NOT NULL DEFAULT 'pending',
 FOREIGN KEY(turn_id) REFERENCES assistant_turns(id) ON DELETE CASCADE,
 FOREIGN KEY(teacher_id) REFERENCES users(id),
 FOREIGN KEY(class_id) REFERENCES classes(id),
 CHECK(version>=1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
