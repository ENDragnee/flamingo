import { configureApiClient } from "@waldo/api-client";
import type { NotificationView } from "@waldo/contracts";
import { http, HttpResponse } from "msw";
import { changed } from "@/shared/testing/refusals";

let made = 0;

/** A notification with an id of its own: which ones were dismissed is remembered for the whole page. */
export const notice = (
  title: string,
  createdAt: string,
  rest: Partial<NotificationView> = {},
): NotificationView => ({
  id: `00000000-0000-7000-8000-${String(++made).padStart(12, "0")}`,
  kind: "ticket_ready",
  title,
  body: null,
  href: "/floor/bills/bill-1",
  createdAt,
  ...rest,
});

/** The inbox's routes for component tests, with the server's rules. */
export function createInboxHandlers(initial: readonly NotificationView[]) {
  configureApiClient("http://localhost/api/v1");
  let inbox = [...initial];
  const dismissals: string[] = [];
  const drop = (id: string) => {
    inbox = inbox.filter((one) => one.id !== id);
  };
  return {
    /** The ids "Dismiss" was sent for, in order. */
    dismissals,
    /** What happens without this screen: written, or dismissed on another device. */
    elsewhere: {
      add: (notification: NotificationView) => {
        inbox = [notification, ...inbox];
      },
      dismiss: drop,
    },
    handlers: [
      http.get("*/api/v1/notifications", () => HttpResponse.json({ data: inbox })),
      http.post("*/api/v1/notifications/:id/dismiss", ({ params }) => {
        const id = String(params["id"]);
        dismissals.push(id);
        const found = inbox.find((one) => one.id === id);
        if (!found) return changed();
        drop(id);
        return HttpResponse.json({ data: found });
      }),
    ],
  };
}
