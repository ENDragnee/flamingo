import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Sends a visit to a staff screen with no session cookie to `/sign-in`, so a
 * signed-out browser does not see the empty staff frame first. It only looks
 * for the cookie and is never the real check: every screen and API call
 * reads the session from the database (EPIC-01/D3).
 */
export function proxy(request: NextRequest) {
  if (getSessionCookie(request)) return NextResponse.next();
  return NextResponse.redirect(new URL("/sign-in", request.url));
}

/** The staff screens. A test fails when a screen in the navigation is missing here. */
export const config = {
  matcher: [
    "/start",
    "/change-password",
    "/admin/:path*",
    "/floor/:path*",
    "/cashier/:path*",
    "/station/:path*",
    "/stock/:path*",
    "/rooms/:path*",
    "/bookings/:path*",
    "/reservations/:path*",
    "/requests/:path*",
    "/housekeeping/:path*",
    "/my-day/:path*",
  ],
};
