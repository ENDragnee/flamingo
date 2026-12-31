import { PublicFrame } from "@/features/public-site";

/** The guests' pages sit in the public site's frame (EPIC-08/D22). */
export default function PublicLayout({ children }: LayoutProps<"/">) {
  return <PublicFrame>{children}</PublicFrame>;
}
