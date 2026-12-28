-- The realtime outbox: the live-update signals of each committed write,
-- written in that write's transaction, published once it commits, and
-- republished by the `outbox` job when a publish was lost. Made with
-- `prisma migrate dev --create-only`, then edited: the partial index below
-- is one Prisma cannot express. The app role gets its grants from the
-- default privileges in `app_database_role`.

-- CreateTable
CREATE TABLE "OutboxMessage" (
    "id" UUID NOT NULL,
    "signals" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "sentAt" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastAttemptAt" TIMESTAMPTZ(3),

    CONSTRAINT "OutboxMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OutboxMessage_sentAt_idx" ON "OutboxMessage"("sentAt");

-- What the `outbox` job looks for: rows not yet sent, oldest first.
CREATE INDEX outbox_unsent ON "OutboxMessage" ("createdAt") WHERE "sentAt" IS NULL;
