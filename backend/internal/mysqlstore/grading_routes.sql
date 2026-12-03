CREATE TABLE IF NOT EXISTS assignment_grading_routes (
 task_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
 route JSON NOT NULL,
 FOREIGN KEY(task_id) REFERENCES assignment_grading_jobs(task_id),
 CHECK(JSON_TYPE(route)='OBJECT')
) ENGINE=InnoDB;
