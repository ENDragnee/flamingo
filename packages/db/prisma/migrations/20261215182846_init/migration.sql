-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "citext";

-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('admin', 'waiter', 'cashier', 'kitchen', 'bartender', 'front_desk', 'housekeeping');

-- CreateEnum
CREATE TYPE "Station" AS ENUM ('bar', 'kitchen');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('cash', 'card', 'telebirr', 'cbe_birr', 'mpesa', 'room');

-- CreateEnum
CREATE TYPE "AdjustmentKind" AS ENUM ('discount_percent', 'discount_amount', 'comp');

-- CreateEnum
CREATE TYPE "AdjustmentStatus" AS ENUM ('pending_approval', 'applied', 'declined', 'removed');

-- CreateEnum
CREATE TYPE "SplitMode" AS ENUM ('whole', 'even', 'by_item');

-- CreateEnum
CREATE TYPE "BillPartStatus" AS ENUM ('due', 'paid');

-- CreateEnum
CREATE TYPE "PaymentEntry" AS ENUM ('counter', 'gateway', 'pos', 'manual', 'room_charge');

-- CreateEnum
CREATE TYPE "PaymentProvider" AS ENUM ('chapa', 'yagout', 'simulated');

-- CreateEnum
CREATE TYPE "ChargeStatus" AS ENUM ('pending', 'succeeded', 'declined', 'failed', 'expired', 'cancelled');

-- CreateEnum
CREATE TYPE "TableShape" AS ENUM ('round', 'square', 'booth');

-- CreateEnum
CREATE TYPE "BillKind" AS ENUM ('table', 'tab');

-- CreateEnum
CREATE TYPE "BillStatus" AS ENUM ('open', 'paid', 'voided');

-- CreateEnum
CREATE TYPE "RoundStatus" AS ENUM ('draft', 'pending', 'rejected', 'approved', 'served');

-- CreateEnum
CREATE TYPE "RejectReason" AS ENUM ('item_unavailable', 'wrong_table', 'needs_clarification', 'other');

-- CreateEnum
CREATE TYPE "TicketStatus" AS ENUM ('queued', 'preparing', 'on_hold', 'ready', 'served', 'cancelled');

-- CreateEnum
CREATE TYPE "HoldReason" AS ENUM ('course_timing', 'waiting_ingredient', 'guest_asked_wait', 'remake');

-- CreateEnum
CREATE TYPE "TableCallStatus" AS ENUM ('open', 'attended', 'cancelled');

-- CreateEnum
CREATE TYPE "RoomStatus" AS ENUM ('ready', 'occupied', 'dirty', 'cleaning', 'out_of_order');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('booked', 'checked_in', 'checked_out', 'cancelled', 'no_show');

-- CreateEnum
CREATE TYPE "FolioStatus" AS ENUM ('open', 'closed');

-- CreateEnum
CREATE TYPE "FolioLineKind" AS ENUM ('night', 'room_charge', 'payment', 'reversal');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('booked', 'seated', 'completed', 'cancelled', 'no_show');

-- CreateEnum
CREATE TYPE "RequestKind" AS ENUM ('room', 'lounge');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('open', 'confirmed', 'declined');

-- CreateEnum
CREATE TYPE "SoldOutReason" AS ENUM ('manual', 'out_of_stock');

-- CreateEnum
CREATE TYPE "BusinessDayStatus" AS ENUM ('open', 'closed');

-- CreateEnum
CREATE TYPE "NotificationKind" AS ENUM ('round_rejected', 'ticket_ready', 'ticket_on_hold', 'ticket_chased', 'table_call', 'discount_needs_approval', 'overpayment', 'low_stock');

-- CreateEnum
CREATE TYPE "StockUnit" AS ENUM ('ml', 'g', 'piece');

-- CreateEnum
CREATE TYPE "StockMovementKind" AS ENUM ('receive', 'consume', 'waste', 'count_adjust', 'reverse');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" CITEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "role" "StaffRole" NOT NULL,
    "banned" BOOLEAN NOT NULL DEFAULT false,
    "banReason" TEXT,
    "banExpires" TIMESTAMPTZ(3),
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "impersonatedBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Account" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "accountId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "idToken" TEXT,
    "accessTokenExpiresAt" TIMESTAMPTZ(3),
    "refreshTokenExpiresAt" TIMESTAMPTZ(3),
    "scope" TEXT,
    "password" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Verification" (
    "id" UUID NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Verification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Adjustment" (
    "id" UUID NOT NULL,
    "billId" UUID NOT NULL,
    "roundItemId" UUID,
    "kind" "AdjustmentKind" NOT NULL,
    "value" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "AdjustmentStatus" NOT NULL,
    "requestedById" UUID NOT NULL,
    "requestedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" UUID,
    "decidedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Adjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillPart" (
    "id" UUID NOT NULL,
    "billId" UUID NOT NULL,
    "index" INTEGER NOT NULL,
    "mode" "SplitMode" NOT NULL,
    "amountDue" INTEGER NOT NULL,
    "status" "BillPartStatus" NOT NULL DEFAULT 'due',
    "paidAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "BillPart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillPartLine" (
    "partId" UUID NOT NULL,
    "roundItemId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "BillPartLine_pkey" PRIMARY KEY ("partId","roundItemId")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" UUID NOT NULL,
    "billPartId" UUID,
    "folioId" UUID,
    "method" "PaymentMethod" NOT NULL,
    "entry" "PaymentEntry" NOT NULL,
    "amount" INTEGER NOT NULL,
    "tip" INTEGER NOT NULL DEFAULT 0,
    "reference" TEXT,
    "manualReason" TEXT,
    "reviewedAt" TIMESTAMPTZ(3),
    "reviewedById" UUID,
    "isOverpayment" BOOLEAN NOT NULL DEFAULT false,
    "chargeId" UUID,
    "takenById" UUID NOT NULL,
    "businessDayId" UUID NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GatewayCharge" (
    "id" UUID NOT NULL,
    "provider" "PaymentProvider" NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "billPartId" UUID,
    "folioId" UUID,
    "amount" INTEGER NOT NULL,
    "phoneMasked" TEXT NOT NULL,
    "txRef" TEXT NOT NULL,
    "providerRef" TEXT,
    "status" "ChargeStatus" NOT NULL DEFAULT 'pending',
    "failureReason" TEXT,
    "requestedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "settledAt" TIMESTAMPTZ(3),
    "lastCheckedAt" TIMESTAMPTZ(3),

    CONSTRAINT "GatewayCharge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GatewayEvent" (
    "id" UUID NOT NULL,
    "provider" "PaymentProvider" NOT NULL,
    "eventKey" TEXT NOT NULL,
    "chargeId" UUID,
    "payload" JSONB NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMPTZ(3),
    "error" TEXT,

    CONSTRAINT "GatewayEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Section" (
    "id" UUID NOT NULL,
    "name" CITEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Section_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiningTable" (
    "id" UUID NOT NULL,
    "label" CITEXT NOT NULL,
    "sectionId" UUID NOT NULL,
    "seats" INTEGER NOT NULL,
    "waiterId" UUID,
    "shape" "TableShape" NOT NULL DEFAULT 'square',
    "posX" INTEGER NOT NULL DEFAULT 0,
    "posY" INTEGER NOT NULL DEFAULT 0,
    "width" INTEGER NOT NULL DEFAULT 15,
    "height" INTEGER NOT NULL DEFAULT 30,
    "qrCode" TEXT NOT NULL,
    "qrIssuedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DiningTable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bill" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "kind" "BillKind" NOT NULL,
    "status" "BillStatus" NOT NULL DEFAULT 'open',
    "tableId" UUID,
    "tabName" TEXT,
    "ownerId" UUID NOT NULL,
    "businessDayId" UUID NOT NULL,
    "openedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(3),
    "voidedById" UUID,
    "voidReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Bill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Round" (
    "id" UUID NOT NULL,
    "billId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "status" "RoundStatus" NOT NULL DEFAULT 'draft',
    "createdById" UUID NOT NULL,
    "sentAt" TIMESTAMPTZ(3),
    "decidedAt" TIMESTAMPTZ(3),
    "decidedById" UUID,
    "rejectReason" "RejectReason",
    "rejectNote" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Round_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoundItem" (
    "id" UUID NOT NULL,
    "roundId" UUID NOT NULL,
    "menuItemId" UUID NOT NULL,
    "serveId" UUID NOT NULL,
    "ticketId" UUID,
    "itemName" TEXT NOT NULL,
    "serveName" TEXT NOT NULL,
    "station" "Station" NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "note" TEXT,

    CONSTRAINT "RoundItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ticket" (
    "id" UUID NOT NULL,
    "roundId" UUID NOT NULL,
    "station" "Station" NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "TicketStatus" NOT NULL DEFAULT 'queued',
    "holdReason" "HoldReason",
    "chasedAt" TIMESTAMPTZ(3),
    "remakeOfId" UUID,
    "approvedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMPTZ(3),
    "readyAt" TIMESTAMPTZ(3),
    "servedAt" TIMESTAMPTZ(3),
    "servedById" UUID,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Ticket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketCounter" (
    "station" "Station" NOT NULL,
    "last" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "TicketCounter_pkey" PRIMARY KEY ("station")
);

-- CreateTable
CREATE TABLE "TableCall" (
    "id" UUID NOT NULL,
    "tableId" UUID NOT NULL,
    "status" "TableCallStatus" NOT NULL DEFAULT 'open',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attendedAt" TIMESTAMPTZ(3),
    "attendedById" UUID,

    CONSTRAINT "TableCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomType" (
    "id" UUID NOT NULL,
    "name" CITEXT NOT NULL,
    "maxGuests" INTEGER NOT NULL,
    "nightlyRate" INTEGER NOT NULL,
    "description" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoomType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Room" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "floor" INTEGER NOT NULL,
    "roomTypeId" UUID NOT NULL,
    "status" "RoomStatus" NOT NULL DEFAULT 'ready',
    "outOfOrderNote" TEXT,
    "removedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomStatusLog" (
    "id" BIGSERIAL NOT NULL,
    "roomId" UUID NOT NULL,
    "from" "RoomStatus" NOT NULL,
    "to" "RoomStatus" NOT NULL,
    "note" TEXT,
    "actorId" UUID NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoomStatusLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Guest" (
    "id" UUID NOT NULL,
    "fullName" TEXT NOT NULL,
    "surname" CITEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "idDocumentType" TEXT,
    "idNumber" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Guest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Booking" (
    "id" UUID NOT NULL,
    "guestId" UUID NOT NULL,
    "roomTypeId" UUID NOT NULL,
    "roomId" UUID,
    "guests" INTEGER NOT NULL,
    "checkInDate" DATE NOT NULL,
    "checkOutDate" DATE NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'booked',
    "checkedInAt" TIMESTAMPTZ(3),
    "checkedOutAt" TIMESTAMPTZ(3),
    "note" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomMove" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "fromRoomId" UUID NOT NULL,
    "toRoomId" UUID NOT NULL,
    "reason" TEXT,
    "actorId" UUID NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoomMove_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Folio" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "status" "FolioStatus" NOT NULL DEFAULT 'open',
    "openedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Folio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FolioLine" (
    "id" UUID NOT NULL,
    "folioId" UUID NOT NULL,
    "kind" "FolioLineKind" NOT NULL,
    "description" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "nightDate" DATE,
    "paymentId" UUID,
    "reversesId" UUID,
    "reason" TEXT,
    "postedById" UUID NOT NULL,
    "businessDayId" UUID,
    "postedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FolioLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reservation" (
    "id" UUID NOT NULL,
    "guestName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "partySize" INTEGER NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "sectionId" UUID,
    "tableId" UUID,
    "status" "ReservationStatus" NOT NULL DEFAULT 'booked',
    "overCapacityOk" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "billId" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Reservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingRequest" (
    "id" UUID NOT NULL,
    "kind" "RequestKind" NOT NULL,
    "guestName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "partySize" INTEGER NOT NULL,
    "note" TEXT,
    "checkInDate" DATE,
    "checkOutDate" DATE,
    "roomTypeId" UUID,
    "startsAt" TIMESTAMPTZ(3),
    "sectionId" UUID,
    "status" "RequestStatus" NOT NULL DEFAULT 'open',
    "declineReason" TEXT,
    "decidedById" UUID,
    "decidedAt" TIMESTAMPTZ(3),
    "bookingId" UUID,
    "reservationId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "BookingRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MenuCategory" (
    "id" UUID NOT NULL,
    "name" CITEXT NOT NULL,
    "parentId" UUID,
    "sortOrder" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MenuCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MenuItem" (
    "id" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "station" "Station" NOT NULL,
    "tags" TEXT[],
    "imageKey" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "soldOutReason" "SoldOutReason",
    "hiddenAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MenuItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MenuServe" (
    "id" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "retiredAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "MenuServe_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServeComponent" (
    "serveId" UUID NOT NULL,
    "stockItemId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "ServeComponent_pkey" PRIMARY KEY ("serveId","stockItemId")
);

-- CreateTable
CREATE TABLE "VenueSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "timezone" TEXT NOT NULL DEFAULT 'Africa/Addis_Ababa',
    "discountLimit" INTEGER NOT NULL DEFAULT 20000,
    "lateTicketMinutes" INTEGER NOT NULL DEFAULT 15,
    "reservationDefaultMinutes" INTEGER NOT NULL DEFAULT 120,
    "checkInTime" TEXT NOT NULL DEFAULT '14:00',
    "checkOutTime" TEXT NOT NULL DEFAULT '11:00',
    "publicRequestsPerPhoneDay" INTEGER NOT NULL DEFAULT 5,
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "VenueSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessDay" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "businessDate" DATE NOT NULL,
    "status" "BusinessDayStatus" NOT NULL DEFAULT 'open',
    "openingFloat" INTEGER NOT NULL,
    "openedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openedById" UUID NOT NULL,
    "closedAt" TIMESTAMPTZ(3),
    "closedById" UUID,
    "expectedCash" INTEGER,
    "countedCash" INTEGER,
    "cashDifference" INTEGER,
    "closeNote" TEXT,

    CONSTRAINT "BusinessDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DayMethodTotal" (
    "businessDayId" UUID NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amount" INTEGER NOT NULL,
    "tips" INTEGER NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "DayMethodTotal_pkey" PRIMARY KEY ("businessDayId","method")
);

-- CreateTable
CREATE TABLE "AuditEntry" (
    "id" BIGSERIAL NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" UUID,
    "actorLabel" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "requestId" TEXT,
    "ipAddress" TEXT,

    CONSTRAINT "AuditEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "kind" "NotificationKind" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "href" TEXT,
    "entityType" TEXT,
    "entityId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMPTZ(3),
    "dismissedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockItem" (
    "id" UUID NOT NULL,
    "name" CITEXT NOT NULL,
    "station" "Station" NOT NULL,
    "unit" "StockUnit" NOT NULL,
    "packSize" INTEGER,
    "packLabel" TEXT,
    "onHand" INTEGER NOT NULL DEFAULT 0,
    "lowAt" INTEGER NOT NULL DEFAULT 0,
    "lossBp" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "StockItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" BIGSERIAL NOT NULL,
    "stockItemId" UUID NOT NULL,
    "kind" "StockMovementKind" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reason" TEXT,
    "ticketId" UUID,
    "actorId" UUID NOT NULL,
    "businessDayId" UUID,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_token_key" ON "Session"("token");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Account_userId_idx" ON "Account"("userId");

-- CreateIndex
CREATE INDEX "Verification_identifier_idx" ON "Verification"("identifier");

-- CreateIndex
CREATE INDEX "Adjustment_billId_idx" ON "Adjustment"("billId");

-- CreateIndex
CREATE INDEX "Adjustment_status_requestedAt_idx" ON "Adjustment"("status", "requestedAt");

-- CreateIndex
CREATE UNIQUE INDEX "BillPart_billId_index_key" ON "BillPart"("billId", "index");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_chargeId_key" ON "Payment"("chargeId");

-- CreateIndex
CREATE INDEX "Payment_businessDayId_method_idx" ON "Payment"("businessDayId", "method");

-- CreateIndex
CREATE INDEX "Payment_billPartId_idx" ON "Payment"("billPartId");

-- CreateIndex
CREATE INDEX "Payment_folioId_idx" ON "Payment"("folioId");

-- CreateIndex
CREATE INDEX "Payment_entry_reviewedAt_idx" ON "Payment"("entry", "reviewedAt");

-- CreateIndex
CREATE UNIQUE INDEX "GatewayCharge_txRef_key" ON "GatewayCharge"("txRef");

-- CreateIndex
CREATE UNIQUE INDEX "GatewayCharge_providerRef_key" ON "GatewayCharge"("providerRef");

-- CreateIndex
CREATE INDEX "GatewayCharge_status_expiresAt_idx" ON "GatewayCharge"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "GatewayEvent_provider_eventKey_key" ON "GatewayEvent"("provider", "eventKey");

-- CreateIndex
CREATE UNIQUE INDEX "Section_name_key" ON "Section"("name");

-- CreateIndex
CREATE UNIQUE INDEX "DiningTable_qrCode_key" ON "DiningTable"("qrCode");

-- CreateIndex
CREATE INDEX "DiningTable_sectionId_idx" ON "DiningTable"("sectionId");

-- CreateIndex
CREATE INDEX "DiningTable_waiterId_idx" ON "DiningTable"("waiterId");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_number_key" ON "Bill"("number");

-- CreateIndex
CREATE INDEX "Bill_status_kind_idx" ON "Bill"("status", "kind");

-- CreateIndex
CREATE INDEX "Bill_ownerId_status_idx" ON "Bill"("ownerId", "status");

-- CreateIndex
CREATE INDEX "Bill_businessDayId_idx" ON "Bill"("businessDayId");

-- CreateIndex
CREATE INDEX "Round_status_sentAt_idx" ON "Round"("status", "sentAt");

-- CreateIndex
CREATE UNIQUE INDEX "Round_billId_seq_key" ON "Round"("billId", "seq");

-- CreateIndex
CREATE INDEX "RoundItem_roundId_idx" ON "RoundItem"("roundId");

-- CreateIndex
CREATE INDEX "RoundItem_ticketId_idx" ON "RoundItem"("ticketId");

-- CreateIndex
CREATE INDEX "Ticket_station_status_approvedAt_idx" ON "Ticket"("station", "status", "approvedAt");

-- CreateIndex
CREATE INDEX "Ticket_roundId_idx" ON "Ticket"("roundId");

-- CreateIndex
CREATE UNIQUE INDEX "Ticket_station_number_key" ON "Ticket"("station", "number");

-- CreateIndex
CREATE INDEX "TableCall_status_createdAt_idx" ON "TableCall"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RoomType_name_key" ON "RoomType"("name");

-- CreateIndex
CREATE INDEX "Room_roomTypeId_idx" ON "Room"("roomTypeId");

-- CreateIndex
CREATE INDEX "Room_status_idx" ON "Room"("status");

-- CreateIndex
CREATE INDEX "RoomStatusLog_roomId_at_idx" ON "RoomStatusLog"("roomId", "at");

-- CreateIndex
CREATE INDEX "Guest_phone_idx" ON "Guest"("phone");

-- CreateIndex
CREATE INDEX "Booking_status_checkInDate_idx" ON "Booking"("status", "checkInDate");

-- CreateIndex
CREATE INDEX "Booking_roomTypeId_checkInDate_checkOutDate_idx" ON "Booking"("roomTypeId", "checkInDate", "checkOutDate");

-- CreateIndex
CREATE UNIQUE INDEX "Folio_bookingId_key" ON "Folio"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "FolioLine_paymentId_key" ON "FolioLine"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "FolioLine_reversesId_key" ON "FolioLine"("reversesId");

-- CreateIndex
CREATE INDEX "FolioLine_folioId_postedAt_idx" ON "FolioLine"("folioId", "postedAt");

-- CreateIndex
CREATE UNIQUE INDEX "FolioLine_folioId_nightDate_key" ON "FolioLine"("folioId", "nightDate");

-- CreateIndex
CREATE UNIQUE INDEX "Reservation_billId_key" ON "Reservation"("billId");

-- CreateIndex
CREATE INDEX "Reservation_startsAt_idx" ON "Reservation"("startsAt");

-- CreateIndex
CREATE INDEX "Reservation_tableId_startsAt_idx" ON "Reservation"("tableId", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "BookingRequest_bookingId_key" ON "BookingRequest"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "BookingRequest_reservationId_key" ON "BookingRequest"("reservationId");

-- CreateIndex
CREATE INDEX "BookingRequest_status_createdAt_idx" ON "BookingRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "BookingRequest_phone_createdAt_idx" ON "BookingRequest"("phone", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MenuCategory_name_key" ON "MenuCategory"("name");

-- CreateIndex
CREATE INDEX "MenuCategory_parentId_sortOrder_idx" ON "MenuCategory"("parentId", "sortOrder");

-- CreateIndex
CREATE INDEX "MenuItem_categoryId_sortOrder_idx" ON "MenuItem"("categoryId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "MenuItem_categoryId_name_key" ON "MenuItem"("categoryId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "MenuServe_itemId_name_key" ON "MenuServe"("itemId", "name");

-- CreateIndex
CREATE INDEX "ServeComponent_stockItemId_idx" ON "ServeComponent"("stockItemId");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessDay_number_key" ON "BusinessDay"("number");

-- CreateIndex
CREATE INDEX "BusinessDay_businessDate_idx" ON "BusinessDay"("businessDate");

-- CreateIndex
CREATE INDEX "AuditEntry_at_idx" ON "AuditEntry"("at");

-- CreateIndex
CREATE INDEX "AuditEntry_actorId_at_idx" ON "AuditEntry"("actorId", "at");

-- CreateIndex
CREATE INDEX "AuditEntry_action_at_idx" ON "AuditEntry"("action", "at");

-- CreateIndex
CREATE INDEX "AuditEntry_entityType_entityId_idx" ON "AuditEntry"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "Notification_recipientId_dismissedAt_createdAt_idx" ON "Notification"("recipientId", "dismissedAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "StockItem_name_key" ON "StockItem"("name");

-- CreateIndex
CREATE INDEX "StockMovement_stockItemId_at_idx" ON "StockMovement"("stockItemId", "at");

-- CreateIndex
CREATE INDEX "StockMovement_ticketId_idx" ON "StockMovement"("ticketId");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_roundItemId_fkey" FOREIGN KEY ("roundItemId") REFERENCES "RoundItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillPart" ADD CONSTRAINT "BillPart_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillPartLine" ADD CONSTRAINT "BillPartLine_partId_fkey" FOREIGN KEY ("partId") REFERENCES "BillPart"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillPartLine" ADD CONSTRAINT "BillPartLine_roundItemId_fkey" FOREIGN KEY ("roundItemId") REFERENCES "RoundItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_billPartId_fkey" FOREIGN KEY ("billPartId") REFERENCES "BillPart"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_folioId_fkey" FOREIGN KEY ("folioId") REFERENCES "Folio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "GatewayCharge"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_takenById_fkey" FOREIGN KEY ("takenById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GatewayCharge" ADD CONSTRAINT "GatewayCharge_billPartId_fkey" FOREIGN KEY ("billPartId") REFERENCES "BillPart"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GatewayCharge" ADD CONSTRAINT "GatewayCharge_folioId_fkey" FOREIGN KEY ("folioId") REFERENCES "Folio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GatewayCharge" ADD CONSTRAINT "GatewayCharge_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GatewayEvent" ADD CONSTRAINT "GatewayEvent_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "GatewayCharge"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiningTable" ADD CONSTRAINT "DiningTable_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiningTable" ADD CONSTRAINT "DiningTable_waiterId_fkey" FOREIGN KEY ("waiterId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "DiningTable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Round" ADD CONSTRAINT "Round_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Round" ADD CONSTRAINT "Round_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Round" ADD CONSTRAINT "Round_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoundItem" ADD CONSTRAINT "RoundItem_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "Round"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoundItem" ADD CONSTRAINT "RoundItem_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoundItem" ADD CONSTRAINT "RoundItem_serveId_fkey" FOREIGN KEY ("serveId") REFERENCES "MenuServe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoundItem" ADD CONSTRAINT "RoundItem_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "Round"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_remakeOfId_fkey" FOREIGN KEY ("remakeOfId") REFERENCES "Ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_servedById_fkey" FOREIGN KEY ("servedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TableCall" ADD CONSTRAINT "TableCall_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "DiningTable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TableCall" ADD CONSTRAINT "TableCall_attendedById_fkey" FOREIGN KEY ("attendedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Room" ADD CONSTRAINT "Room_roomTypeId_fkey" FOREIGN KEY ("roomTypeId") REFERENCES "RoomType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomStatusLog" ADD CONSTRAINT "RoomStatusLog_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomStatusLog" ADD CONSTRAINT "RoomStatusLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_roomTypeId_fkey" FOREIGN KEY ("roomTypeId") REFERENCES "RoomType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomMove" ADD CONSTRAINT "RoomMove_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomMove" ADD CONSTRAINT "RoomMove_fromRoomId_fkey" FOREIGN KEY ("fromRoomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomMove" ADD CONSTRAINT "RoomMove_toRoomId_fkey" FOREIGN KEY ("toRoomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomMove" ADD CONSTRAINT "RoomMove_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Folio" ADD CONSTRAINT "Folio_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FolioLine" ADD CONSTRAINT "FolioLine_folioId_fkey" FOREIGN KEY ("folioId") REFERENCES "Folio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FolioLine" ADD CONSTRAINT "FolioLine_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FolioLine" ADD CONSTRAINT "FolioLine_reversesId_fkey" FOREIGN KEY ("reversesId") REFERENCES "FolioLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FolioLine" ADD CONSTRAINT "FolioLine_postedById_fkey" FOREIGN KEY ("postedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FolioLine" ADD CONSTRAINT "FolioLine_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "DiningTable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingRequest" ADD CONSTRAINT "BookingRequest_roomTypeId_fkey" FOREIGN KEY ("roomTypeId") REFERENCES "RoomType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingRequest" ADD CONSTRAINT "BookingRequest_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingRequest" ADD CONSTRAINT "BookingRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingRequest" ADD CONSTRAINT "BookingRequest_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingRequest" ADD CONSTRAINT "BookingRequest_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuCategory" ADD CONSTRAINT "MenuCategory_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "MenuCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "MenuCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuServe" ADD CONSTRAINT "MenuServe_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServeComponent" ADD CONSTRAINT "ServeComponent_serveId_fkey" FOREIGN KEY ("serveId") REFERENCES "MenuServe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServeComponent" ADD CONSTRAINT "ServeComponent_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "StockItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessDay" ADD CONSTRAINT "BusinessDay_openedById_fkey" FOREIGN KEY ("openedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessDay" ADD CONSTRAINT "BusinessDay_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DayMethodTotal" ADD CONSTRAINT "DayMethodTotal_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEntry" ADD CONSTRAINT "AuditEntry_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "StockItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ════════════════════════════════════════════════════════════════════════
-- Hand-written: docs/architecture/prisma/constraints.sql, appended after
-- `prisma migrate dev --create-only`. Prisma cannot express these.
-- ════════════════════════════════════════════════════════════════════════

-- ── Settings ─────────────────────────────────────────────────────────────
ALTER TABLE "VenueSettings"
  ADD CONSTRAINT venue_settings_singleton CHECK (id = 1);

-- ── Business day ─────────────────────────────────────────────────────────
-- At most one open business day.
CREATE UNIQUE INDEX business_day_one_open
  ON "BusinessDay" ((true)) WHERE status = 'open';

ALTER TABLE "BusinessDay"
  ADD CONSTRAINT business_day_note_on_difference
  CHECK (status = 'open' OR "cashDifference" = 0 OR "closeNote" IS NOT NULL);

-- ── Menu ─────────────────────────────────────────────────────────────────
ALTER TABLE "MenuServe" ADD CONSTRAINT menu_serve_price_positive CHECK (price > 0);
ALTER TABLE "ServeComponent" ADD CONSTRAINT serve_component_positive CHECK (quantity > 0);

-- ── Venue ────────────────────────────────────────────────────────────────
CREATE UNIQUE INDEX dining_table_label_live
  ON "DiningTable" (label) WHERE "removedAt" IS NULL;
ALTER TABLE "DiningTable" ADD CONSTRAINT dining_table_seats CHECK (seats > 0);

-- ── Table service ────────────────────────────────────────────────────────
-- One open bill per table.
CREATE UNIQUE INDEX bill_one_open_per_table
  ON "Bill" ("tableId") WHERE status = 'open' AND "tableId" IS NOT NULL;

ALTER TABLE "Bill" ADD CONSTRAINT bill_kind_shape CHECK (
  (kind = 'table' AND "tableId" IS NOT NULL) OR
  (kind = 'tab' AND "tableId" IS NULL AND "tabName" IS NOT NULL)
);
ALTER TABLE "Bill" ADD CONSTRAINT bill_void_reason
  CHECK (status <> 'voided' OR "voidReason" IS NOT NULL);

ALTER TABLE "Round" ADD CONSTRAINT round_reject_note CHECK (
  "rejectReason" IS DISTINCT FROM 'other' OR "rejectNote" IS NOT NULL
);
ALTER TABLE "RoundItem" ADD CONSTRAINT round_item_quantity CHECK (quantity > 0);
ALTER TABLE "RoundItem" ADD CONSTRAINT round_item_price CHECK ("unitPrice" > 0);

-- One open guest call per table.
CREATE UNIQUE INDEX table_call_one_open
  ON "TableCall" ("tableId") WHERE status = 'open';

-- ── Billing ──────────────────────────────────────────────────────────────
ALTER TABLE "Adjustment" ADD CONSTRAINT adjustment_amount CHECK (amount >= 0);
ALTER TABLE "BillPartLine" ADD CONSTRAINT bill_part_line_quantity CHECK (quantity > 0);
ALTER TABLE "BillPart" ADD CONSTRAINT bill_part_amount CHECK ("amountDue" >= 0);

ALTER TABLE "Payment" ADD CONSTRAINT payment_one_target CHECK (
  num_nonnulls("billPartId", "folioId") = 1
);
ALTER TABLE "Payment" ADD CONSTRAINT payment_amounts CHECK (amount > 0 AND tip >= 0);
ALTER TABLE "Payment" ADD CONSTRAINT payment_reference_rules CHECK (
  (entry <> 'pos' OR reference IS NOT NULL) AND
  (entry <> 'gateway' OR reference IS NOT NULL) AND
  (entry <> 'manual' OR (reference IS NOT NULL AND "manualReason" IS NOT NULL)) AND
  (entry <> 'room_charge' OR ("billPartId" IS NOT NULL AND method = 'room'))
);

ALTER TABLE "GatewayCharge" ADD CONSTRAINT gateway_charge_one_target CHECK (
  num_nonnulls("billPartId", "folioId") = 1
);
-- One waiting charge per bill part, and per folio.
CREATE UNIQUE INDEX gateway_charge_one_pending_part
  ON "GatewayCharge" ("billPartId") WHERE status = 'pending';
CREATE UNIQUE INDEX gateway_charge_one_pending_folio
  ON "GatewayCharge" ("folioId") WHERE status = 'pending';

-- ── Lounge ───────────────────────────────────────────────────────────────
ALTER TABLE "Reservation" ADD CONSTRAINT reservation_times CHECK ("endsAt" > "startsAt");
ALTER TABLE "Reservation" ADD CONSTRAINT reservation_party CHECK ("partySize" > 0);
ALTER TABLE "Reservation" ADD CONSTRAINT reservation_place CHECK (
  "sectionId" IS NOT NULL OR "tableId" IS NOT NULL
);
-- No two live reservations overlap on one table. Needs btree_gist.
ALTER TABLE "Reservation" ADD CONSTRAINT reservation_no_overlap
  EXCLUDE USING gist (
    "tableId" WITH =,
    tstzrange("startsAt", "endsAt", '[)') WITH &&
  ) WHERE (status IN ('booked', 'seated') AND "tableId" IS NOT NULL);

ALTER TABLE "BookingRequest" ADD CONSTRAINT booking_request_shape CHECK (
  (kind = 'room' AND "checkInDate" IS NOT NULL AND "checkOutDate" > "checkInDate") OR
  (kind = 'lounge' AND "startsAt" IS NOT NULL)
);
ALTER TABLE "BookingRequest" ADD CONSTRAINT booking_request_decline_reason CHECK (
  status <> 'declined' OR "declineReason" IS NOT NULL
);

-- ── Inn ──────────────────────────────────────────────────────────────────
CREATE UNIQUE INDEX room_number_live
  ON "Room" (number) WHERE "removedAt" IS NULL;
ALTER TABLE "RoomType" ADD CONSTRAINT room_type_rate CHECK ("nightlyRate" > 0 AND "maxGuests" > 0);
ALTER TABLE "Room" ADD CONSTRAINT room_ooo_note CHECK (
  status <> 'out_of_order' OR "outOfOrderNote" IS NOT NULL
);

ALTER TABLE "Booking" ADD CONSTRAINT booking_dates CHECK ("checkOutDate" > "checkInDate");
-- A room is never in two live bookings on the same night.
ALTER TABLE "Booking" ADD CONSTRAINT booking_room_no_overlap
  EXCLUDE USING gist (
    "roomId" WITH =,
    daterange("checkInDate", "checkOutDate", '[)') WITH &&
  ) WHERE (status IN ('booked', 'checked_in') AND "roomId" IS NOT NULL);

ALTER TABLE "FolioLine" ADD CONSTRAINT folio_line_shape CHECK (
  (kind = 'night' AND "nightDate" IS NOT NULL AND amount > 0) OR
  (kind = 'room_charge' AND "paymentId" IS NOT NULL AND amount > 0) OR
  (kind = 'payment' AND "paymentId" IS NOT NULL AND amount < 0) OR
  (kind = 'reversal' AND "reversesId" IS NOT NULL AND reason IS NOT NULL)
);

-- ── Stock ────────────────────────────────────────────────────────────────
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_reason CHECK (
  kind NOT IN ('waste', 'count_adjust') OR reason IS NOT NULL
);

-- ── Append-only tables ───────────────────────────────────────────────────
-- Rejects UPDATE and DELETE for every role, the table owner included.
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER audit_entry_append_only
  BEFORE UPDATE OR DELETE ON "AuditEntry"
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER folio_line_append_only
  BEFORE UPDATE OR DELETE ON "FolioLine"
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER stock_movement_append_only
  BEFORE UPDATE OR DELETE ON "StockMovement"
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER room_status_log_append_only
  BEFORE UPDATE OR DELETE ON "RoomStatusLog"
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
-- TRUNCATE skips row triggers, so block it too.
CREATE TRIGGER audit_entry_no_truncate
  BEFORE TRUNCATE ON "AuditEntry"
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
