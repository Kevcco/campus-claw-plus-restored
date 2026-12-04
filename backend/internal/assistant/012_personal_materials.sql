CREATE TABLE IF NOT EXISTS assistant_personal_materials (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 name VARCHAR(160) NOT NULL,
 body MEDIUMTEXT NOT NULL,
 upload_digest BINARY(32) NOT NULL,
 UNIQUE KEY uq_personal_upload(user_id,class_id,upload_digest),
 KEY ix_personal_materials(user_id,class_id,id),
 FOREIGN KEY(user_id) REFERENCES users(id),
 FOREIGN KEY(class_id) REFERENCES classes(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
