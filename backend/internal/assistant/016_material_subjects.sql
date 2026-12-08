CREATE TABLE IF NOT EXISTS learning_material_subjects (
 class_id BIGINT UNSIGNED NOT NULL,
 kind ENUM('text','document') NOT NULL,
 resource_id BIGINT UNSIGNED NOT NULL,
 subject VARCHAR(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL,
 PRIMARY KEY(class_id,kind,resource_id),
 INDEX ix_class_material_subject(class_id,subject),
 FOREIGN KEY(class_id) REFERENCES classes(id),
 CHECK(CHAR_LENGTH(subject) BETWEEN 1 AND 40)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
