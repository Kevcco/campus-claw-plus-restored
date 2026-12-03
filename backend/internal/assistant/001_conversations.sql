CREATE TABLE IF NOT EXISTS assistant_conversations (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 CONSTRAINT fk_assistant_conversation_user FOREIGN KEY(user_id) REFERENCES users(id),
 CONSTRAINT fk_assistant_conversation_class FOREIGN KEY(class_id) REFERENCES classes(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS assistant_turns (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 conversation_id BIGINT UNSIGNED NOT NULL,
 client_message_id VARBINARY(64) NOT NULL,
 message_digest BINARY(32) NOT NULL,
 attempt_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 status ENUM('generating','completed','partial','failed','cancelled') NOT NULL,
 body MEDIUMTEXT NOT NULL,
 last_seq INT UNSIGNED NOT NULL DEFAULT 0,
 version INT UNSIGNED NOT NULL DEFAULT 1,
 error_code VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
 deadline_at DATETIME(3) NOT NULL,
 updated_at DATETIME(3) NOT NULL,
 UNIQUE KEY uq_assistant_client (conversation_id,client_message_id),
 UNIQUE KEY uq_assistant_attempt (attempt_id),
 KEY ix_assistant_expiry (status,deadline_at),
 CONSTRAINT fk_assistant_turn_conversation FOREIGN KEY(conversation_id) REFERENCES assistant_conversations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
