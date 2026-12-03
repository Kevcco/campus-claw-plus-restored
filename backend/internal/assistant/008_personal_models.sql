CREATE TABLE IF NOT EXISTS personal_model_configs (
 user_id BIGINT UNSIGNED NOT NULL,
 purpose VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 version INT UNSIGNED NOT NULL,
 endpoint VARCHAR(2048) NOT NULL,
 model VARCHAR(200) NOT NULL,
 credential VARBINARY(8192) NOT NULL,
 enabled BOOLEAN NOT NULL DEFAULT FALSE,
 test_state VARCHAR(24) NOT NULL DEFAULT 'untested',
 dimensions INT UNSIGNED NOT NULL DEFAULT 0,
 PRIMARY KEY(user_id,purpose),
 CHECK(purpose IN ('chat','vision','embedding')),
 CHECK(version>=1),
 CHECK(test_state IN ('untested','ready','auth_failed','unsupported','unavailable','unknown','deleted'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS personal_model_job_bindings (
 job_kind VARCHAR(12) NOT NULL,
 job_id BIGINT UNSIGNED NOT NULL,
 user_id BIGINT UNSIGNED NOT NULL,
 purpose VARCHAR(12) NOT NULL,
 config_version INT UNSIGNED NOT NULL,
 PRIMARY KEY(job_kind,job_id,purpose),
 CHECK(job_kind IN ('grading','embedding')),
 CHECK(purpose IN ('chat','vision','embedding'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS personal_model_attempts (
 user_id BIGINT UNSIGNED NOT NULL,
 attempt_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 purpose VARCHAR(12) NOT NULL,
 config_version INT UNSIGNED NOT NULL,
 model VARCHAR(200) NOT NULL,
 operation VARCHAR(40) NOT NULL,
 state VARCHAR(24) NOT NULL,
 input_tokens BIGINT UNSIGNED NULL,
 output_tokens BIGINT UNSIGNED NULL,
 provider_usage JSON NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY(user_id,attempt_id),
 CHECK(state IN ('prepared','unknown','completed','failed','rejected')),
 CHECK(purpose IN ('chat','vision','embedding'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
