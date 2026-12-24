-- Strictly additive migration: AdminAuditLog for moderation history & 1-click rollback

CREATE TABLE IF NOT EXISTS "AdminAuditLog" (
  "id" TEXT NOT NULL,
  "actorName" TEXT NOT NULL DEFAULT 'Admin',
  "actorRole" TEXT NOT NULL DEFAULT 'mod',
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "beforeSnapshot" JSONB,
  "afterSnapshot" JSONB,
  "isReverted" BOOLEAN NOT NULL DEFAULT false,
  "revertedAt" TIMESTAMP(3),
  "revertedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AdminAuditLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AdminAuditLog_createdAt_idx" ON "AdminAuditLog"("createdAt" DESC);
CREATE INDEX IF NOT EXISTS "AdminAuditLog_entityType_createdAt_idx" ON "AdminAuditLog"("entityType", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "AdminAuditLog_isReverted_idx" ON "AdminAuditLog"("isReverted");
