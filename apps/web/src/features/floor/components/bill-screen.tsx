import type { ComponentType } from "react";
import { requireBillScreen } from "@/server/staff";
import { wayBack } from "../view-models/bills";
import { BillDetails, type Ordering } from "./bill-details.client";

interface BillScreenProps {
  params: Promise<{ id: string }>;
  /** The menu slice's `OrderableMenu`, from the route: slices don't import each other. */
  Menu: ComponentType<Ordering>;
}

/** One bill, for whoever opens bills or tabs: only its owner may change it, so it matters who looks. */
export async function BillScreen({ params, Menu }: BillScreenProps) {
  const staff = await requireBillScreen();
  const { id } = await params;
  return <BillDetails billId={id} staffId={staff.id} back={wayBack(staff.screens)} Menu={Menu} />;
}
