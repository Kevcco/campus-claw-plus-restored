CREATE TABLE IF NOT EXISTS assistant_external_connections (
 user_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 connection_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 version INT UNSIGNED NOT NULL,
 name VARCHAR(60) NOT NULL,
 endpoint VARCHAR(2048) NOT NULL,
 credential VARBINARY(8192) NOT NULL,
 auth_mode VARCHAR(12) NOT NULL,
 state VARCHAR(24) NOT NULL,
 enabled BOOLEAN NOT NULL DEFAULT FALSE,
 catalogue JSON NOT NULL,
 catalogue_digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 selected_tools JSON NOT NULL,
 PRIMARY KEY(user_id,class_id,connection_id),
 CHECK(version>=1),
 CHECK(auth_mode IN ('none','bearer','api_key')),
 CHECK(state IN ('untested','ready','auth_failed','unavailable','unsupported','catalogue_changed','deleted')),
 CHECK(JSON_TYPE(catalogue)='ARRAY' AND JSON_TYPE(selected_tools)='ARRAY')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS assistant_memory_corrections (
 user_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 original_topic VARCHAR(120) NOT NULL,
 topic VARCHAR(120) NOT NULL,
 evidence VARCHAR(320) NOT NULL,
 version INT UNSIGNED NOT NULL DEFAULT 1,
 PRIMARY KEY(user_id,class_id,original_topic),
 CHECK(version>=1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS assistant_agent_steps (
 turn_id BIGINT UNSIGNED NOT NULL,
 step_number INT UNSIGNED NOT NULL,
 kind VARCHAR(12) NOT NULL,
 name VARCHAR(120) NOT NULL,
 state VARCHAR(24) NOT NULL,
 summary VARCHAR(1200) NOT NULL,
 duration_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
 PRIMARY KEY(turn_id,step_number),
 FOREIGN KEY(turn_id) REFERENCES assistant_turns(id) ON DELETE CASCADE,
 CHECK(step_number BETWEEN 1 AND 20),
 CHECK(kind IN ('model','tool','boundary')),
 CHECK(state IN ('running','completed','failed','interrupted','needs_confirmation','cancelled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS assistant_external_consents (
 conversation_id BIGINT UNSIGNED NOT NULL,
 connection_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 connection_version INT UNSIGNED NOT NULL,
 catalogue_digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 argument_digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 tool_name VARCHAR(64) NOT NULL,
 arguments JSON NOT NULL,
 approved BOOLEAN NOT NULL DEFAULT FALSE,
 PRIMARY KEY(conversation_id,connection_id,connection_version,argument_digest),
 FOREIGN KEY(conversation_id) REFERENCES assistant_conversations(id) ON DELETE CASCADE,
 CHECK(connection_version>=1 AND JSON_TYPE(arguments)='OBJECT')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
