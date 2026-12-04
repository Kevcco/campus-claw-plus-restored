CREATE TABLE IF NOT EXISTS assistant_skill_versions (
 user_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 skill_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 version INT UNSIGNED NOT NULL,
 body JSON NOT NULL,
 PRIMARY KEY(user_id,class_id,skill_id,version),
 CHECK(version>=1 AND JSON_TYPE(body)='OBJECT')
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS assistant_skill_trials (
 user_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 request_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 state VARCHAR(16) NOT NULL,
 answer MEDIUMTEXT NOT NULL,
 created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY(user_id,class_id,request_id),
 CHECK(state IN ('running','completed','failed'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS assistant_feedback_reads (
 user_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 submission_id BIGINT UNSIGNED NOT NULL,
 publication_version BIGINT UNSIGNED NOT NULL,
 PRIMARY KEY(user_id,class_id,submission_id),
 CHECK(publication_version>=2)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS assistant_turn_skills (
 turn_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
 selection JSON NOT NULL,
 FOREIGN KEY(turn_id) REFERENCES assistant_turns(id) ON DELETE CASCADE,
 CHECK(JSON_TYPE(selection)='ARRAY')
) ENGINE=InnoDB;
