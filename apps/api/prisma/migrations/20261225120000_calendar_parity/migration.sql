-- DropIndex
DROP INDEX "EventReminderDelivery_eventId_notificationId_key";

-- AlterTable
ALTER TABLE "Calendar" ADD COLUMN     "feedToken" TEXT;

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "bookedBy" TEXT,
ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "icalUid" TEXT,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'event',
ADD COLUMN     "scheduleId" TEXT,
ADD COLUMN     "sequence" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "EventAttendee" ADD COLUMN     "hidden" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "EventRecurrenceException" ADD COLUMN     "completedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "EventReminderDelivery" ADD COLUMN     "occurrenceAt" TIMESTAMP(3) NOT NULL DEFAULT '1970-01-01 00:00:00'::timestamp without time zone;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "settings" JSONB;

-- CreateTable
CREATE TABLE "CalendarShare" (
    "id" TEXT NOT NULL,
    "calendarId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CalendarShare_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppointmentSchedule" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "calendarId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "location" TEXT,
    "durationMin" INTEGER NOT NULL,
    "bufferMin" INTEGER NOT NULL DEFAULT 0,
    "minNoticeMin" INTEGER NOT NULL DEFAULT 240,
    "maxDaysAhead" INTEGER NOT NULL DEFAULT 60,
    "timeZone" TEXT NOT NULL,
    "availability" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppointmentSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CalendarShare_email_idx" ON "CalendarShare"("email");

-- CreateIndex
CREATE UNIQUE INDEX "CalendarShare_calendarId_email_key" ON "CalendarShare"("calendarId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "AppointmentSchedule_slug_key" ON "AppointmentSchedule"("slug");

-- CreateIndex
CREATE INDEX "AppointmentSchedule_ownerId_idx" ON "AppointmentSchedule"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "Calendar_feedToken_key" ON "Calendar"("feedToken");

-- CreateIndex
CREATE INDEX "Event_calendarId_icalUid_idx" ON "Event"("calendarId", "icalUid");

-- CreateIndex
CREATE INDEX "Event_deletedAt_idx" ON "Event"("deletedAt");

-- CreateIndex
CREATE INDEX "Event_scheduleId_idx" ON "Event"("scheduleId");

-- CreateIndex
CREATE INDEX "EventAttendee_email_idx" ON "EventAttendee"("email");

-- CreateIndex
CREATE UNIQUE INDEX "EventReminderDelivery_eventId_notificationId_occurrenceAt_key" ON "EventReminderDelivery"("eventId", "notificationId", "occurrenceAt");

-- AddForeignKey
ALTER TABLE "CalendarShare" ADD CONSTRAINT "CalendarShare_calendarId_fkey" FOREIGN KEY ("calendarId") REFERENCES "Calendar"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentSchedule" ADD CONSTRAINT "AppointmentSchedule_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentSchedule" ADD CONSTRAINT "AppointmentSchedule_calendarId_fkey" FOREIGN KEY ("calendarId") REFERENCES "Calendar"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "AppointmentSchedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- As for every other table: deny Supabase's public REST roles (see
-- 20260603000000_enable_rls_all_tables). No policy is added on purpose.
ALTER TABLE "CalendarShare" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AppointmentSchedule" ENABLE ROW LEVEL SECURITY;

-- Guests now see the organizer's own event through their attendee row. The
-- detached copies older versions made for them would show up twice, so a copy
-- whose original is still there goes to the trash (not deleted: it can be
-- restored for 30 days).
UPDATE "Event" AS copy
SET "deletedAt" = now()
WHERE jsonb_typeof(copy."guests") = 'object'
  AND copy."guests" ? 'invitedEmail'
  AND EXISTS (
    SELECT 1
    FROM "Event" original
    JOIN "EventAttendee" a ON a."eventId" = original."id"
    WHERE original."id" <> copy."id"
      AND original."calendarId" <> copy."calendarId"
      AND original."title" = copy."title"
      AND original."startAt" = copy."startAt"
      AND lower(a."email") = lower(copy."guests" ->> 'invitedEmail')
      AND COALESCE(jsonb_typeof(original."guests"), 'array') <> 'object'
  );

-- Addresses are compared in lower case everywhere.
UPDATE "User" u SET "email" = lower("email")
WHERE "email" <> lower("email")
  AND NOT EXISTS (SELECT 1 FROM "User" o WHERE o."id" <> u."id" AND lower(o."email") = lower(u."email"));

-- The same guest written in two ways keeps the newest answer.
DELETE FROM "EventAttendee" a
USING "EventAttendee" b
WHERE a."eventId" = b."eventId"
  AND a."id" <> b."id"
  AND lower(a."email") = lower(b."email")
  AND (a."updatedAt", a."id") < (b."updatedAt", b."id");
UPDATE "EventAttendee" SET "email" = lower("email") WHERE "email" <> lower("email");
UPDATE "Invitation" SET "email" = lower("email") WHERE "email" <> lower("email");

-- Editing the guests of an event only changed its "guests" column. Attendee
-- rows are the one list now, so they are brought in line with it. Rows newer
-- than the last edit (an invitation or an answer after it) are left alone.
CREATE TEMPORARY TABLE "_saved_guests" AS
SELECT e."id" AS "eventId",
       lower(trim(CASE jsonb_typeof(item) WHEN 'string' THEN item #>> '{}' ELSE item ->> 'email' END)) AS "email",
       CASE WHEN jsonb_typeof(item -> 'permissions') = 'array' THEN item -> 'permissions' END AS "permissions"
FROM "Event" e
CROSS JOIN LATERAL jsonb_array_elements(
  CASE jsonb_typeof(e."guests") WHEN 'array' THEN e."guests" ELSE '[]'::jsonb END
) AS item;

DELETE FROM "Invitation" i
USING "Event" e, "EventAttendee" a
WHERE i."eventId" = e."id" AND a."eventId" = e."id" AND a."email" = i."email"
  AND jsonb_typeof(e."guests") = 'array'
  AND a."updatedAt" < e."updatedAt"
  AND NOT EXISTS (SELECT 1 FROM "_saved_guests" g WHERE g."eventId" = e."id" AND g."email" = a."email");
DELETE FROM "EventAttendee" a
USING "Event" e
WHERE a."eventId" = e."id"
  AND jsonb_typeof(e."guests") = 'array'
  AND a."updatedAt" < e."updatedAt"
  AND NOT EXISTS (SELECT 1 FROM "_saved_guests" g WHERE g."eventId" = e."id" AND g."email" = a."email");

INSERT INTO "EventAttendee" ("id", "eventId", "email", "permissions", "updatedAt")
SELECT DISTINCT ON (g."eventId", g."email") gen_random_uuid()::text, g."eventId", g."email", g."permissions", now()
FROM "_saved_guests" g
JOIN "Event" e ON e."id" = g."eventId"
JOIN "Calendar" c ON c."id" = e."calendarId"
JOIN "User" u ON u."id" = c."ownerId"
WHERE g."email" ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  AND g."email" <> lower(u."email")
ON CONFLICT ("eventId", "email") DO NOTHING;

DROP TABLE "_saved_guests";
