/**
 * The floor: guest calls, the table board, the open tabs and one bill's
 * screen (EPIC-03/D4, D7, D8, D10). Routes import the slice from here; its
 * components, hooks and view models stay internal (ARCH-007 §1).
 */
export { BillScreen } from "./components/bill-screen";
export { FloorScreen } from "./components/floor-screen";
export { OpenTabsSection } from "./components/open-tabs-section";
