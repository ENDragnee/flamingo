import type { ComponentType } from "react";
import { env } from "@/env";
import { requireBillScreen } from "@/server/staff";
import { wayBack } from "../view-models/bills";
import { BillDetails, type Ordering, type Paying, type Voiding } from "./bill-details.client";

interface BillScreenProps {
  params: Promise<{ id: string }>;
  /** The menu slice's `OrderableMenu`, from the route: slices don't import each other. */
  Menu: ComponentType<Ordering>;
  /** The payments slice's `TakePayment`, from the route too. */
  Payment: ComponentType<Paying>;
  /** And its `VoidBill`. */
  Void: ComponentType<Voiding>;
}

/** One bill, for whoever opens bills or tabs: only its owner may change it, so it matters who looks. */
export async function BillScreen({ params, Menu, Payment, Void }: BillScreenProps) {
  const staff = await requireBillScreen();
  const { id } = await params;
  return (
    <BillDetails
      billId={id}
      staffId={staff.id}
      takesPayment={staff.takesPayment}
      approvesDiscounts={staff.approvesDiscounts}
      chargesRooms={staff.chargesRooms}
      voidsBills={staff.voidsBills}
      timeZone={env.VENUE_TIME_ZONE}
      back={wayBack(staff.screens)}
      Menu={Menu}
      Payment={Payment}
      Void={Void}
    />
  );
}
