import('./utils/db.js').then((m) => {
  const db = m.getDb();

  // Helper function to execute SQL
  function exec(sql) {
    db.exec(sql);
  }

  function prepare(sql) {
    return db.prepare(sql);
  }

  // Iniciar transacción
  const tx = db.transaction(() => {
    // 1. Crear tabla de recuerdos de IA
    exec(`
      CREATE TABLE IF NOT EXISTS ai_memories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_jid TEXT NOT NULL,
        type TEXT NOT NULL,
        value TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 1,
        first_seen TEXT NOT NULL,
        last_seen TEXT NOT NULL,
        relevance_score REAL NOT NULL DEFAULT 1.0,
        UNIQUE(chat_jid, type, value)
      );
      CREATE INDEX IF NOT EXISTS idx_ai_memories_chat ON ai_memories(chat_jid);
      CREATE INDEX IF NOT EXISTS idx_ai_memories_relevance ON ai_memories(relevance_score DESC);
      CREATE INDEX IF NOT EXISTS idx_ai_memories_type ON ai_memories(type);
    `);

    // 2. Crear tabla de preferencias
    exec(`
      CREATE TABLE IF NOT EXISTS ai_preferences (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_jid TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        weight REAL NOT NULL DEFAULT 1.0,
        first_seen TEXT NOT NULL,
        last_seen TEXT NOT NULL,
        UNIQUE(chat_jid, key)
      );
      CREATE INDEX IF NOT EXISTS idx_ai_preferences_chat ON ai_preferences(chat_jid);
      CREATE INDEX IF NOT EXISTS idx_ai_preferences_key ON ai_preferences(key);
    `);

    // 3. Crear tabla de snapshots de contexto
    exec(`
      CREATE TABLE IF NOT EXISTS ai_context_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_jid TEXT NOT NULL,
        topic_tag TEXT,
        relevance_score REAL NOT NULL DEFAULT 1.0,
        usage_count INTEGER NOT NULL DEFAULT 0,
        last_used TEXT,
        snapshot_data TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ai_context_chat ON ai_context_snapshots(chat_jid);
      CREATE INDEX IF NOT EXISTS idx_ai_context_relevance ON ai_context_snapshots(relevance_score DESC);
      CREATE INDEX IF NOT EXISTS idx_ai_context_topic ON ai_context_snapshots(topic_tag);
    `);

    // 4. Crear tabla de estadísticas de aprendizaje
    exec(`
      CREATE TABLE IF NOT EXISTS ai_learning_stats (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_jid TEXT NOT NULL,
        total_messages INTEGER NOT NULL DEFAULT 0,
        unique_expressions INTEGER NOT NULL DEFAULT 0,
        unique_preferences INTEGER NOT NULL DEFAULT 0,
        last_learned_at TEXT,
        learning_rate REAL NOT NULL DEFAULT 1.0,
        UNIQUE(chat_jid)
      );
    `);

    // 5. Migrar style profile existente
    const styleRow = db
      .prepare("SELECT value FROM kv WHERE key = ?")
      .get("style_profile");
    if (styleRow && styleRow.value) {
      try {
        const styleData = JSON.parse(styleRow.value);
        if (styleData && typeof styleData === "object") {
          const now = new Date().toISOString();
          const chatJid = styleData._chat_jid || "global";

          // Migrar expresiones
          const expressions = styleData.commonExpressions || [];
          for (const expr of expressions) {
            prepare(
              "INSERT OR IGNORE INTO ai_memories (chat_jid, type, value, count, first_seen, last_seen, relevance_score) VALUES (?, ?, ?, ?, ?, ?, ?)"
            ).run(chatJid, "expression", expr.value || expr, expr.count || 1, now, now, 1.0);
          }

          // Migrar emojis
          const emojis = styleData.commonEmojis || [];
          for (const emoji of emojis) {
            prepare(
              "INSERT OR IGNORE INTO ai_memories (chat_jid, type, value, count, first_seen, last_seen, relevance_score) VALUES (?, ?, ?, ?, ?, ?, ?)"
            ).run(chatJid, "emoji", emoji.value || emoji, emoji.count || 1, now, now, 1.0);
          }

          // Migrar notas como preferencias
          const notes = styleData.notes || [];
          for (const note of notes) {
            prepare(
              "INSERT OR IGNORE INTO ai_preferences (chat_jid, key, value, weight, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?)"
            ).run(chatJid, "note", note, 1.0, now, now);
          }
        }
      } catch (e) {
        console.log("Error migrando style profile:", e.message);
      }
    }

    // 6. Migrar member_stats a ai_learning_stats
    const memberStats = db.prepare("SELECT * FROM member_stats").all();
    const now = new Date().toISOString();
    for (const stats of memberStats) {
      prepare(
        "INSERT OR REPLACE INTO ai_learning_stats (chat_jid, total_messages, unique_expressions, unique_preferences, last_learned_at, learning_rate) VALUES (?, ?, ?, ?, ?, ?)"
      ).run(
        stats.chat,
        stats.messages,
        0,
        0,
        now,
        1.0
      );
    }

    // 7. Actualizar versión de esquema
    prepare("INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)").run(
      "ai_memory_schema_version",
      "2.0"
    );

    console.log("Migración completada exitosamente");
  });

  tx();
});