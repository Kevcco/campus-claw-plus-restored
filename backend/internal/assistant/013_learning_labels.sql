CREATE TABLE IF NOT EXISTS learning_assignment_subjects (
 assignment_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 subject VARCHAR(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL,
 PRIMARY KEY(assignment_id,class_id),
 FOREIGN KEY(assignment_id,class_id) REFERENCES assignments(id,class_id),
 CHECK(CHAR_LENGTH(subject) BETWEEN 1 AND 40)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS learning_criterion_topics (
 assignment_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 assignment_version BIGINT UNSIGNED NOT NULL,
 rubric_version BIGINT UNSIGNED NOT NULL,
 criterion_id BIGINT UNSIGNED NOT NULL,
 topic VARCHAR(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL,
 PRIMARY KEY(assignment_id,class_id,assignment_version,rubric_version,criterion_id),
 FOREIGN KEY(assignment_id,class_id,assignment_version) REFERENCES assignments(id,class_id,version),
 CHECK(CHAR_LENGTH(topic) BETWEEN 1 AND 60)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
