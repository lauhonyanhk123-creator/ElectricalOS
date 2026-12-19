import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";

export const auditLogsTable = sqliteTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action").notNull(),
    changes: text("changes", { mode: "json" }).$type<Record<
      string,
      unknown
    > | null>(),
    userId: text("user_id"),
    userName: text("user_name"),
    userEmail: text("user_email"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("audit_logs_created_at_idx").on(table.createdAt),
    index("audit_logs_entity_idx").on(table.entityType, table.entityId),
    index("audit_logs_entity_id_idx").on(table.entityId),
    index("audit_logs_user_id_idx").on(table.userId),
  ],
);

export type AuditLog = typeof auditLogsTable.$inferSelect;
