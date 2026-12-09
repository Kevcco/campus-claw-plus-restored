CREATE TABLE IF NOT EXISTS practice_drafts (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 teacher_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 version BIGINT UNSIGNED NOT NULL DEFAULT 1,
 body JSON NOT NULL,
 assignment_id BIGINT UNSIGNED NULL,
 publish_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
 UNIQUE KEY(teacher_id,class_id,publish_key),
 KEY(teacher_id,class_id,id),
 FOREIGN KEY(teacher_id,class_id) REFERENCES class_memberships(user_id,class_id),
 FOREIGN KEY(assignment_id,class_id) REFERENCES assignments(id,class_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS practice_assignments (
 assignment_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
 class_id BIGINT UNSIGNED NOT NULL,
 UNIQUE KEY(assignment_id,class_id),
 FOREIGN KEY(assignment_id,class_id) REFERENCES assignments(id,class_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS practice_recipients (
 assignment_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 student_id BIGINT UNSIGNED NOT NULL,
 PRIMARY KEY(assignment_id,class_id,student_id),
 KEY(student_id,class_id,assignment_id),
 FOREIGN KEY(assignment_id,class_id) REFERENCES practice_assignments(assignment_id,class_id),
 FOREIGN KEY(student_id,class_id) REFERENCES class_memberships(user_id,class_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS practice_origins (
 assignment_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 student_id BIGINT UNSIGNED NOT NULL,
 submission_id BIGINT UNSIGNED NOT NULL,
 publication_version BIGINT UNSIGNED NOT NULL,
 criterion_id BIGINT UNSIGNED NOT NULL,
 rubric_version BIGINT UNSIGNED NOT NULL,
 PRIMARY KEY(assignment_id,class_id,student_id,submission_id,publication_version,criterion_id),
 KEY(class_id,student_id,submission_id,publication_version,criterion_id),
 FOREIGN KEY(assignment_id,class_id,student_id) REFERENCES practice_recipients(assignment_id,class_id,student_id)
) ENGINE=InnoDB;
