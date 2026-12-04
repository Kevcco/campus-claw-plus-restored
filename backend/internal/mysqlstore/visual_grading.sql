CREATE TABLE IF NOT EXISTS assignment_visual_settings (
 assignment_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 assignment_version BIGINT UNSIGNED NOT NULL,
 revision BIGINT UNSIGNED NOT NULL,
 mode VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 PRIMARY KEY(assignment_id,class_id,assignment_version),
 CONSTRAINT fk_visual_assignment FOREIGN KEY(assignment_id,class_id,assignment_version) REFERENCES assignments(id,class_id,version),
 CONSTRAINT ck_visual_mode CHECK(mode IN ('ocr','vision','auto')),
 CONSTRAINT ck_visual_revision CHECK(revision>0)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS assistant_visual_originals (
 file_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
 original MEDIUMBLOB NOT NULL,
 CONSTRAINT fk_assistant_visual_file FOREIGN KEY(file_id) REFERENCES assistant_files(id),
 CONSTRAINT ck_assistant_visual_size CHECK(OCTET_LENGTH(original) BETWEEN 1 AND 4194304)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS assignment_visual_jobs (
 task_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
 mode VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 CONSTRAINT fk_visual_job FOREIGN KEY(task_id) REFERENCES assignment_grading_jobs(task_id),
 CONSTRAINT ck_visual_job_mode CHECK(mode IN ('ocr','vision','auto'))
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS assignment_visual_reports (
 task_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
 report JSON NOT NULL,
 CONSTRAINT fk_visual_report_job FOREIGN KEY(task_id) REFERENCES assignment_visual_jobs(task_id),
 CONSTRAINT ck_visual_report CHECK(JSON_TYPE(report)='OBJECT')
) ENGINE=InnoDB;
