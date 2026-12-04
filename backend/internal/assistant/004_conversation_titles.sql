CREATE TABLE IF NOT EXISTS assistant_conversation_titles (
 conversation_id BIGINT UNSIGNED PRIMARY KEY,
 title VARCHAR(24) NOT NULL,
 FOREIGN KEY(conversation_id) REFERENCES assistant_conversations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
