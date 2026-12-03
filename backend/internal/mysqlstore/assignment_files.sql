CREATE TABLE IF NOT EXISTS assignment_files (
 id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 assignment_id BIGINT UNSIGNED NOT NULL,
 assignment_version BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 student_id BIGINT UNSIGNED NOT NULL,
 submission_id BIGINT UNSIGNED NULL,
 name VARCHAR(160) NOT NULL,
 media_type VARCHAR(100) NOT NULL,
 size_bytes INT UNSIGNED NOT NULL,
 sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 original MEDIUMBLOB NOT NULL,
 extracted MEDIUMTEXT NOT NULL,
 created_at DATETIME(3) NOT NULL,
 INDEX assignment_files_owner (class_id,student_id,assignment_id,submission_id),
 INDEX assignment_files_submission (submission_id),
 FOREIGN KEY(assignment_id) REFERENCES assignments(id),
 FOREIGN KEY(submission_id) REFERENCES submissions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
