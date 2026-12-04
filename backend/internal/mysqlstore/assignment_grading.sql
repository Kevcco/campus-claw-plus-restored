CREATE TABLE IF NOT EXISTS assignment_rubrics (
 assignment_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 assignment_version BIGINT UNSIGNED NOT NULL,
 rubric_version BIGINT UNSIGNED NOT NULL,
 criteria JSON NOT NULL,
 PRIMARY KEY(assignment_id,class_id,assignment_version,rubric_version),
 CONSTRAINT fk_grading_rubric_assignment FOREIGN KEY(assignment_id,class_id,assignment_version) REFERENCES assignments(id,class_id,version),
 CONSTRAINT ck_grading_rubric_version CHECK(rubric_version=1),
 CONSTRAINT ck_grading_rubric_criteria CHECK(JSON_TYPE(criteria)='ARRAY')
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS assignment_grading_jobs (
 task_id BIGINT UNSIGNED NOT NULL,
 submission_id BIGINT UNSIGNED NOT NULL,
 assignment_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 student_id BIGINT UNSIGNED NOT NULL,
 assignment_version BIGINT UNSIGNED NOT NULL,
 rubric_version BIGINT UNSIGNED NOT NULL,
 attempt_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 dispatch_epoch BIGINT UNSIGNED NULL,
 grade_result JSON NULL,
 PRIMARY KEY(task_id),
 UNIQUE KEY uq_grading_attempt(attempt_id),
 CONSTRAINT fk_grading_task FOREIGN KEY(task_id,submission_id) REFERENCES tasks(id,submission_id),
 CONSTRAINT fk_grading_submission FOREIGN KEY(submission_id,assignment_id,class_id,student_id) REFERENCES submissions(id,assignment_id,class_id,student_id),
 CONSTRAINT fk_grading_rubric FOREIGN KEY(assignment_id,class_id,assignment_version,rubric_version) REFERENCES assignment_rubrics(assignment_id,class_id,assignment_version,rubric_version),
 CONSTRAINT ck_grading_result CHECK(grade_result IS NULL OR (dispatch_epoch IS NOT NULL AND JSON_TYPE(grade_result)='OBJECT'))
) ENGINE=InnoDB;
