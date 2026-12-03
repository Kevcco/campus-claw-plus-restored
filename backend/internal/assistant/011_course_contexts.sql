CREATE TABLE IF NOT EXISTS classroom_course_nodes (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 class_id BIGINT UNSIGNED NOT NULL,
 parent_id BIGINT UNSIGNED NULL,
 name VARCHAR(120) NOT NULL,
 version INT UNSIGNED NOT NULL DEFAULT 1,
 active BOOLEAN NOT NULL DEFAULT TRUE,
 FOREIGN KEY(class_id) REFERENCES classes(id),
 FOREIGN KEY(parent_id) REFERENCES classroom_course_nodes(id),
 KEY ix_course_class(class_id,active,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS classroom_course_links (
 class_id BIGINT UNSIGNED NOT NULL,
 kind VARCHAR(12) NOT NULL,
 content_id BIGINT UNSIGNED NOT NULL,
 node_id BIGINT UNSIGNED NULL,
 version INT UNSIGNED NOT NULL DEFAULT 1,
 PRIMARY KEY(class_id,kind,content_id),
 FOREIGN KEY(class_id) REFERENCES classes(id),
 FOREIGN KEY(node_id) REFERENCES classroom_course_nodes(id),
 KEY ix_course_content(class_id,node_id,kind,content_id),
 CHECK(kind IN ('material','document','assignment'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS assistant_context_presets (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 name VARCHAR(120) NOT NULL,
 node_id BIGINT UNSIGNED NULL,
 sources JSON NOT NULL,
 skill_ids JSON NOT NULL,
 version INT UNSIGNED NOT NULL DEFAULT 1,
 active BOOLEAN NOT NULL DEFAULT TRUE,
 FOREIGN KEY(user_id) REFERENCES users(id),
 FOREIGN KEY(class_id) REFERENCES classes(id),
 FOREIGN KEY(node_id) REFERENCES classroom_course_nodes(id),
 KEY ix_context_owner(user_id,class_id,active,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
